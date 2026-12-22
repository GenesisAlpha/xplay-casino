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
    name: 'PIX Instantâneo (PIXGO)',
    shortName: 'PIXGO',
    currencies: ['BRL'],
    priority: { BRL: 1 },
    status: getStatus(),
    badge: 'Mais Rápido',
    eta: 'Até 15s',
    feeLabel: '0% taxa',
    role: 'primary',
    description: 'QR Code PIX e Copia-e-Cola com confirmação automática via webhook PIXGO.',
  };
}

/**
 * Deterministic visual QR-like matrix SVG for sandbox display (clearly marked as Sandbox).
 * In live mode, PIXGO returns the real banking QR code / EMV string.
 */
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 4} ${size + 4}" width="200" height="200" role="img" aria-label="QR Code PIX Sandbox"><rect width="100%" height="100%" rx="1.5" fill="#ffffff"/>${rects}</svg>`;
}

function buildSandboxEmvPix(ref, amountCents) {
  const amount = (amountCents / 100).toFixed(2);
  const txid = ref.replace(/[^A-Z0-9]/gi, '').slice(0, 20).toUpperCase();
  const payload =
    `00020126580014BR.GOV.BCB.PIX0136orbia-sandbox-${txid}` +
    `520400005303986540${String(amount.length).padStart(2, '0')}${amount}` +
    `5802BR5912ORBIA CASINO6009SAO PAULO62070503***6304`;
  const crc = crypto.createHash('sha1').update(payload).digest('hex').slice(0, 4).toUpperCase();
  return payload + crc;
}

async function createPixCharge({ user, currency, amountCents, paymentId }) {
  const mode = getStatus();
  if (mode === 'unavailable') {
    throw Object.assign(new Error('pixgo_indisponivel'), { retryable: true });
  }

  if (mode === 'live') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const resp = await fetch(`${config.PAYMENTS.pixgoApiUrl}/charges`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.PAYMENTS.pixgoApiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `orbia-pix-${paymentId}`,
        },
        body: JSON.stringify({
          amount_cents: amountCents,
          amount: Number((amountCents / 100).toFixed(2)),
          currency,
          reference: `orbia-pay-${paymentId}`,
          description: `Deposito Orbia Casino #${paymentId}`,
          customer: {
            name: user.username,
            email: user.email,
          },
          webhook_url: `${config.APP_URL}/api/webhooks/pixgo`,
          expires_in: 900,
        }),
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || (!data.id && !data.charge_id && !data.txid)) {
        throw Object.assign(new Error(data.message || `pixgo_http_${resp.status}`), {
          retryable: resp.status >= 500 || resp.status === 429,
        });
      }
      return {
        mode: 'live',
        externalReference: String(data.id || data.charge_id || data.txid),
        checkoutUrl: data.checkout_url || null,
        pixCode: data.qr_code_text || data.pix_code || data.copy_paste || null,
        qrBase64: data.qr_code_base64 || null,
        qrSvg: null,
        expiresAt: data.expires_at || new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        instructions: 'Escaneie o QR Code ou copie o codigo PIX no app do seu banco. Credito automatico em segundos.',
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

  // Sandbox mode
  const ref = `PIXGO_SBX_${paymentId}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const pixCode = buildSandboxEmvPix(ref, amountCents);
  return {
    mode: 'sandbox',
    externalReference: ref,
    checkoutUrl: null,
    pixCode,
    qrSvg: generateSandboxQrSvg(pixCode),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    instructions:
      'Modo Sandbox PIXGO ativo (adicione PIXGO_API_KEY no .env para cobranças PIX reais). Use o botão "Simular confirmação de pagamento (PIXGO)" abaixo para testar o webhook.',
  };
}

function verifyWebhookSignature(rawBody, signatureHeader) {
  const secret = config.PAYMENTS.pixgoWebhookSecret;
  if (!secret) return { ok: false, reason: 'webhook_secret_nao_configurado' };
  if (!signatureHeader || !rawBody) return { ok: false, reason: 'assinatura_ausente' };
  try {
    const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    const cleaned = String(signatureHeader).replace(/^sha256=/i, '').trim();
    const expectedHex = crypto.createHmac('sha256', secret).update(bodyStr).digest('hex');
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(cleaned, 'hex');
    if (a.length !== b.length) return { ok: false, reason: 'assinatura_invalida' };
    return crypto.timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'assinatura_invalida' };
  } catch (_) {
    return { ok: false, reason: 'assinatura_invalida' };
  }
}

module.exports = {
  PROVIDER_ID,
  getStatus,
  getMetadata,
  createDeposit: createPixCharge,
  verifyWebhookSignature,
};
