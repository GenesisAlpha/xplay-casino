'use strict';

const crypto = require('crypto');
const config = require('../../config');
const pixgo = require('./pixgo');

const PROVIDER_ID = 'misticpay';

const MISTIC_STATUS_MAP = {
  COMPLETO: 'completed',
  PAID: 'completed',
  COMPLETED: 'completed',
  PENDENTE: 'pending',
  PENDING: 'pending',
  FALHA: 'rejected',
  FAILED: 'rejected',
  CANCELADO: 'rejected',
  CANCELLED: 'rejected',
  DEVOLVIDO: 'refunded',
  REFUNDED: 'refunded',
};

function getStatus() {
  if (config.PAYMENTS.misticpayClientId && config.PAYMENTS.misticpayClientSecret) return 'live';
  if (config.ALLOW_DEMO_PAYMENTS) return 'sandbox';
  return 'unavailable';
}

function getMetadata() {
  return {
    id: PROVIDER_ID,
    name: 'PIX Instantâneo',
    shortName: 'PIX',
    currencies: ['BRL'],
    priority: { BRL: 1 },
    status: getStatus(),
    badge: 'Instantâneo',
    eta: 'Segundos',
    feeLabel: '0% taxa',
    role: 'primary',
    description: 'QR Code e Copia-e-Cola com crédito automático na sua carteira.',
  };
}

function pickField(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  const sources = [obj, obj.data, obj.transaction, obj.payment].filter(
    (s) => s && typeof s === 'object'
  );
  for (const src of sources) {
    for (const k of keys) {
      if (src[k] !== undefined && src[k] !== null && String(src[k]).trim() !== '') {
        return src[k];
      }
    }
  }
  return null;
}

function parseToCents(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(String(raw).replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100);
}

function buildAuthHeader() {
  const pair = `${config.PAYMENTS.misticpayClientId}:${config.PAYMENTS.misticpayClientSecret}`;
  return `Basic ${Buffer.from(pair, 'utf8').toString('base64')}`;
}

function normalizeQrBase64(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (s.startsWith('data:image/')) return s;
  return `data:image/png;base64,${s}`;
}

/**
 * Creates a real PIX Cash-In charge via MisticPay API (https://api.misticpay.com/api).
 * Note: MisticPay has NO sandbox; webhook URL is passed per transaction via projectWebhook
 * so XPlay Orbia remains 100% isolated from tv.orbia.live / api.orbia.live.
 */
async function createDeposit({ user, amountCents, paymentId, cpf, fullName, packageTitle }) {
  const mode = getStatus();
  if (mode === 'unavailable') {
    throw Object.assign(new Error('pix_indisponivel'), { retryable: true });
  }

  const cpfCheck = pixgo.validateCpfCnpj(cpf || user.cpf || '');
  const payerName = String(fullName || user.full_name || '').trim().slice(0, 120);

  if (mode === 'live') {
    if (!cpfCheck.ok) {
      throw Object.assign(
        new Error('Informe um CPF ou CNPJ válido do titular para gerar o QR Code PIX.'),
        { status: 400, retryable: false }
      );
    }
    if (payerName.length < 2) {
      throw Object.assign(
        new Error('Informe seu nome completo para gerar o QR Code PIX.'),
        { status: 400, retryable: false }
      );
    }

    const txId = `xplay-pay-${paymentId}`;
    const webhookUrl =
      config.PAYMENTS.misticpayWebhookUrl || `${config.APP_URL}/api/webhooks/misticpay`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const resp = await fetch(`${config.PAYMENTS.misticpayBaseUrl}/transactions/create`, {
        method: 'POST',
        headers: {
          Authorization: buildAuthHeader(),
          'Content-Type': 'application/json',
          'User-Agent': 'XPlay-Orbia/1.0',
        },
        body: JSON.stringify({
          amount: Number((amountCents / 100).toFixed(2)),
          payerName,
          payerDocument: cpfCheck.digits,
          transactionId: txId,
          description: packageTitle
            ? `XPlay Orbia - Pacote ${packageTitle} #${paymentId}`
            : `XPlay Orbia - Créditos #${paymentId}`,
          projectWebhook: webhookUrl,
        }),
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => ({}));
      const extId = pickField(data, ['transactionId', 'id']) || txId;
      const pixCode = pickField(data, ['qrCode', 'qrcode', 'pixCode', 'copyPaste', 'emv', 'qr_code', 'code']);
      const rawQrB64 = pickField(data, ['qrCodeBase64', 'qr_code_base64', 'qrcodeBase64']);
      const qrImageUrl = pickField(data, ['qrCodeUrl', 'qr_image_url', 'qrcodeUrl']);

      if (!resp.ok || (!pixCode && !rawQrB64 && !qrImageUrl)) {
        const msg = pickField(data, ['message', 'error', 'erro']) || `http_${resp.status}`;
        throw Object.assign(new Error(String(msg)), {
          retryable: resp.status >= 500 || resp.status === 429,
        });
      }

      return {
        mode: 'live',
        externalReference: String(extId),
        checkoutUrl: null,
        pixCode: pixCode ? String(pixCode) : null,
        qrBase64: normalizeQrBase64(rawQrB64),
        qrImageUrl: qrImageUrl ? String(qrImageUrl) : null,
        qrSvg: !rawQrB64 && !qrImageUrl && pixCode ? pixgo.generateSandboxQrSvg(pixCode) : null,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        instructions:
          'Escaneie o QR Code ou copie o código PIX no app do seu banco. Liberação automática em segundos após confirmação.',
      };
    } catch (err) {
      if (err.name === 'AbortError') {
        throw Object.assign(new Error('pix_timeout'), { retryable: true });
      }
      throw Object.assign(err, { retryable: err.retryable !== false });
    } finally {
      clearTimeout(timer);
    }
  }

  // Sandbox mode (never mentions gateway names in visible text)
  const ref = `PIX_TEST_${paymentId}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const pixCode = pixgo.buildSandboxEmvPix(ref, amountCents);
  return {
    mode: 'sandbox',
    externalReference: ref,
    checkoutUrl: null,
    pixCode,
    qrBase64: null,
    qrImageUrl: null,
    qrSvg: pixgo.generateSandboxQrSvg(pixCode),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    instructions:
      'Escaneie o QR Code ou copie o código PIX no app do seu banco para confirmar seus créditos.',
  };
}

/**
 * Mandatory server-side verification for MisticPay (webhook has no documented signature).
 */
async function checkPaymentStatus(transactionId) {
  if (getStatus() !== 'live') {
    return { status: 'pending', rawStatus: 'PENDING', valueCents: null, skipped: true };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const resp = await fetch(`${config.PAYMENTS.misticpayBaseUrl}/transactions/check`, {
      method: 'POST',
      headers: {
        Authorization: buildAuthHeader(),
        'Content-Type': 'application/json',
        'User-Agent': 'XPlay-Orbia/1.0',
      },
      body: JSON.stringify({ transactionId: String(transactionId) }),
      signal: controller.signal,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        status: 'pending',
        rawStatus: 'ERROR',
        valueCents: null,
        error: String(pickField(data, ['message', 'error', 'erro']) || `http_${resp.status}`),
        raw: data,
      };
    }
    const rawStatus = String(pickField(data, ['status', 'transactionState']) || '').toUpperCase();
    const mapped = MISTIC_STATUS_MAP[rawStatus] || 'pending';
    const valueCents = parseToCents(pickField(data, ['value', 'amount', 'valor']));
    return { status: mapped, rawStatus, valueCents, raw: data };
  } catch (err) {
    return { status: 'pending', rawStatus: 'ERROR', valueCents: null, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  PROVIDER_ID,
  getStatus,
  getMetadata,
  createDeposit,
  checkPaymentStatus,
};
