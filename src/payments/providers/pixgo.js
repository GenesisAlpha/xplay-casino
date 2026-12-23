'use strict';

const crypto = require('crypto');
const config = require('../../config');

const PROVIDER_ID = 'pixgo';

function getStatus() {
  if (config.PAYMENTS.pixgoApiKey) return 'live';
  if (config.ALLOW_DEMO_PAYMENTS) return 'sandbox';
  return 'unavailable';
}

function getMetadata() {
  return {
    id: PROVIDER_ID,
    name: 'PIX Instantâneo',
    shortName: 'PIX',
    currencies: ['BRL'],
    priority: { BRL: 2 },
    status: getStatus(),
    badge: 'Instantâneo',
    eta: 'Segundos',
    feeLabel: '0% taxa',
    role: 'primary',
    description: 'QR Code e Copia-e-Cola com crédito automático na sua carteira.',
  };
}

function onlyDigits(input) {
  return String(input || '').replace(/\D+/g, '');
}

function validateCpf(digits) {
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(digits[i]) * (10 - i);
  let r = (sum * 10) % 11;
  if (r === 10) r = 0;
  if (r !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(digits[i]) * (11 - i);
  r = (sum * 10) % 11;
  if (r === 10) r = 0;
  return r === Number(digits[10]);
}

function validateCnpj(digits) {
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
  const calc = (len) => {
    let pos = len - 7;
    let sum = 0;
    for (let i = 0; i < len; i++) {
      sum += Number(digits[i]) * pos--;
      if (pos < 2) pos = 9;
    }
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  return calc(12) === Number(digits[12]) && calc(13) === Number(digits[13]);
}

function validateCpfCnpj(input) {
  const digits = onlyDigits(input);
  if (digits.length === 11) {
    return validateCpf(digits) ? { ok: true, digits, kind: 'cpf' } : { ok: false, digits: '' };
  }
  if (digits.length === 14) {
    return validateCnpj(digits) ? { ok: true, digits, kind: 'cnpj' } : { ok: false, digits: '' };
  }
  return { ok: false, digits: '' };
}

function maskCpf(input) {
  const d = onlyDigits(input);
  if (d.length === 11) return `***.***.***-${d.slice(9)}`;
  if (d.length === 14) return `**.***.***/****-${d.slice(12)}`;
  return '';
}

function generateSandboxQrSvg(seedText) {
  const size = 21;
  const hash = crypto.createHash('sha256').update(String(seedText)).digest();
  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
  const finderBit = (r, c) => {
    const lr = r >= size - 7 ? r - (size - 7) : r;
    const lc = c >= size - 7 ? c - (size - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  };
  let rects = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let dark = false;
      if (isFinder(r, c)) {
        dark = finderBit(r, c);
      } else {
        const idx = (r * size + c) % (hash.length * 8);
        const byte = hash[Math.floor(idx / 8)];
        dark = ((byte >> (idx % 8)) & 1) === 1;
      }
      if (dark) {
        rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1" rx="0.15" fill="#07090f"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 4} ${size + 4}" width="200" height="200" role="img" aria-label="QR Code PIX"><rect width="100%" height="100%" rx="1.5" fill="#ffffff"/>${rects}</svg>`;
}

function buildSandboxEmvPix(ref, amountCents) {
  const amount = (amountCents / 100).toFixed(2);
  const txid = ref.replace(/[^A-Z0-9]/gi, '').slice(0, 20).toUpperCase();
  const payload =
    `00020126580014BR.GOV.BCB.PIX0136orbia-pix-${txid}` +
    `520400005303986540${String(amount.length).padStart(2, '0')}${amount}` +
    `5802BR5912ORBIA CASINO6009SAO PAULO62070503***6304`;
  const crc = crypto.createHash('sha1').update(payload).digest('hex').slice(0, 4).toUpperCase();
  return payload + crc;
}

/**
 * Creates a PIX charge using official PixGo API v1 (https://pixgo.org/api/v1).
 * In live mode, receiver_cpf (valid CPF/CNPJ) is strictly mandatory.
 */
async function createPixCharge({ user, amountCents, paymentId, cpf, fullName, packageTitle }) {
  const mode = getStatus();
  if (mode === 'unavailable') {
    throw Object.assign(new Error('pix_indisponivel'), { retryable: true });
  }

  const cpfInput = cpf || user.cpf || '';
  const cpfCheck = validateCpfCnpj(cpfInput);
  const receiverName = String(fullName || user.full_name || user.username || 'Jogador Orbia').trim().slice(0, 120);

  if (mode === 'live') {
    if (!cpfCheck.ok) {
      throw Object.assign(
        new Error('Informe um CPF ou CNPJ válido do titular para gerar o QR Code PIX.'),
        { status: 400, retryable: false, code: 'cpf_obrigatorio' }
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const resp = await fetch(`${config.PAYMENTS.pixgoApiUrl}/payment/create`, {
        method: 'POST',
        headers: {
          'X-API-Key': config.PAYMENTS.pixgoApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Number((amountCents / 100).toFixed(2)),
          description: packageTitle
            ? `Orbia Casino - Pacote ${packageTitle} #${paymentId}`
            : `Orbia Casino - Créditos #${paymentId}`,
          external_id: `orbia-pay-${paymentId}`,
          receiver_name: receiverName,
          receiver_cpf: cpfCheck.digits,
          receiver_email: user.email,
          webhook_url: `${config.APP_URL}/api/webhooks/pixgo`,
        }),
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => ({}));
      const paymentObj = data.data && typeof data.data === 'object' ? data.data : data;
      const extId = paymentObj.payment_id || paymentObj.id || data.payment_id || data.id;
      if (!resp.ok || !extId) {
        throw Object.assign(new Error(data.message || data.error || `pixgo_http_${resp.status}`), {
          retryable: resp.status >= 500 || resp.status === 429,
        });
      }
      return {
        mode: 'live',
        externalReference: String(extId),
        checkoutUrl: paymentObj.checkout_url || null,
        pixCode: paymentObj.qr_code || paymentObj.copy_paste || paymentObj.pix_code || null,
        qrImageUrl: paymentObj.qr_image_url || null,
        qrBase64: paymentObj.qr_code_base64 || null,
        qrSvg: null,
        expiresAt: paymentObj.expires_at || new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        instructions:
          'Escaneie o QR Code ou copie o código PIX no aplicativo do seu banco. Use a mesma titularidade do CPF informado para liberação automática em segundos.',
      };
    } catch (err) {
      if (err.name === 'AbortError') {
        throw Object.assign(new Error('pixgo_timeout'), { retryable: true });
      }
      throw Object.assign(err, { retryable: err.retryable !== false });
    } finally {
      clearTimeout(timer);
    }
  }

  // Sandbox mode (never exposes internal gateway names in player-facing text)
  const ref = `PIX_TEST_${paymentId}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const pixCode = buildSandboxEmvPix(ref, amountCents);
  return {
    mode: 'sandbox',
    externalReference: ref,
    checkoutUrl: null,
    pixCode,
    qrImageUrl: null,
    qrSvg: generateSandboxQrSvg(pixCode),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    instructions:
      'Escaneie o QR Code ou copie o código PIX no app do seu banco para confirmar seus créditos.',
  };
}

/**
 * Checks payment status directly against official PixGo API v1.
 * Returns { status: 'pending'|'completed'|'expired'|'cancelled'|'refunded', raw }.
 */
async function checkPaymentStatus(paymentId) {
  if (getStatus() !== 'live') {
    return { status: 'pending', skipped: true };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(
      `${config.PAYMENTS.pixgoApiUrl}/payment/${encodeURIComponent(String(paymentId))}/status`,
      {
        method: 'GET',
        headers: {
          'X-API-Key': config.PAYMENTS.pixgoApiKey,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { status: 'pending', error: data.message || `http_${resp.status}` };
    }
    const status = String(data.status || data.data?.status || 'pending').toLowerCase();
    return { status, raw: data };
  } catch (err) {
    return { status: 'pending', error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verifies PixGo API v1 webhook signature:
 * HMAC-SHA256(PIXGO_WEBHOOK_SECRET, "${timestamp}.${rawBody}") using timingSafeEqual.
 */
function verifyWebhookSignature(rawBody, signatureHeader, timestampHeader) {
  const secret = config.PAYMENTS.pixgoWebhookSecret;
  if (!secret) return { ok: false, reason: 'webhook_secret_nao_configurado' };
  if (!signatureHeader || !rawBody) return { ok: false, reason: 'assinatura_ausente' };
  try {
    const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    const cleaned = String(signatureHeader).replace(/^sha256=/i, '').trim();
    const signedPayload = timestampHeader ? `${String(timestampHeader).trim()}.${bodyStr}` : bodyStr;
    const expectedHex = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(cleaned, 'hex');
    if (a.length === 0 || a.length !== b.length) return { ok: false, reason: 'assinatura_invalida' };
    return crypto.timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'assinatura_invalida' };
  } catch (_) {
    return { ok: false, reason: 'assinatura_invalida' };
  }
}

module.exports = {
  PROVIDER_ID,
  getStatus,
  getMetadata,
  onlyDigits,
  validateCpfCnpj,
  maskCpf,
  generateSandboxQrSvg,
  buildSandboxEmvPix,
  createDeposit: createPixCharge,
  checkPaymentStatus,
  verifyWebhookSignature,
};
