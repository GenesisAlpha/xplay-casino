'use strict';

const crypto = require('crypto');
const config = require('../../config');

const PROVIDER_ID = 'stripe';

function getStatus() {
  if (config.PAYMENTS.stripeSecretKey) return 'live';
  if (config.ALLOW_DEMO_PAYMENTS) return 'sandbox';
  return 'unavailable';
}

function getMetadata() {
  return {
    id: PROVIDER_ID,
    name: 'Stripe (Cartão / Apple Pay / SEPA)',
    shortName: 'Stripe',
    currencies: ['EUR'],
    priority: { EUR: 1 },
    status: getStatus(),
    badge: 'Primário EUR',
    eta: 'Instantâneo',
    feeLabel: '0% taxa Orbia',
    role: 'primary',
    description: 'Checkout seguro Stripe com cartão Visa/Mastercard, Apple Pay e Google Pay.',
  };
}

async function createCheckoutSession({ user, currency, amountCents, paymentId }) {
  const mode = getStatus();
  if (mode === 'unavailable') {
    throw Object.assign(new Error('stripe_indisponivel'), { retryable: true });
  }

  if (mode === 'live') {
    const params = new URLSearchParams();
    params.set('mode', 'payment');
    params.set('success_url', `${config.APP_URL}/#/carteira?payment=success&provider=stripe&id=${paymentId}`);
    params.set('cancel_url', `${config.APP_URL}/#/carteira?payment=cancel&provider=stripe&id=${paymentId}`);
    params.set('customer_email', user.email);
    params.set('client_reference_id', String(paymentId));
    params.set('metadata[payment_id]', String(paymentId));
    params.set('metadata[user_id]', String(user.id));
    params.set('metadata[currency]', currency);
    params.set('line_items[0][quantity]', '1');
    params.set('line_items[0][price_data][currency]', currency.toLowerCase());
    params.set('line_items[0][price_data][unit_amount]', String(amountCents));
    params.set('line_items[0][price_data][product_data][name]', `Deposito Orbia Casino (${currency})`);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.PAYMENTS.stripeSecretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `orbia-pay-${paymentId}`,
        },
        body: params.toString(),
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.id || !data.url) {
        throw Object.assign(new Error(data.error?.message || `stripe_http_${resp.status}`), {
          retryable: resp.status >= 500 || resp.status === 429,
        });
      }
      return {
        mode: 'live',
        externalReference: data.id,
        checkoutUrl: data.url,
        pixCode: null,
        qrSvg: null,
        instructions: 'Conclua o pagamento no checkout seguro da Stripe. Seu saldo sera creditado automaticamente.',
      };
    } catch (err) {
      if (err.name === 'AbortError') {
        throw Object.assign(new Error('stripe_timeout'), { retryable: true });
      }
      throw Object.assign(err, { retryable: err.retryable !== false });
    } finally {
      clearTimeout(timer);
    }
  }

  // Sandbox mode (no STRIPE_SECRET_KEY configured yet)
  const fakeSessionId = `cs_test_orbia_${paymentId}_${crypto.randomBytes(6).toString('hex')}`;
  return {
    mode: 'sandbox',
    externalReference: fakeSessionId,
    checkoutUrl: null,
    pixCode: null,
    qrSvg: null,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    instructions:
      'Modo Sandbox ativo (adicione STRIPE_SECRET_KEY no .env para ativar o checkout real da Stripe). Use o botao abaixo para simular a confirmacao do webhook.',
  };
}

function verifyWebhookSignature(rawBody, signatureHeader) {
  const secret = config.PAYMENTS.stripeWebhookSecret;
  if (!secret) return { ok: false, reason: 'webhook_secret_nao_configurado' };
  if (!signatureHeader || !rawBody) return { ok: false, reason: 'assinatura_ausente' };

  const parts = {};
  for (const item of String(signatureHeader).split(',')) {
    const [k, v] = item.split('=');
    if (k && v) {
      if (k.trim() === 'v1') {
        parts.v1 = parts.v1 || [];
        parts.v1.push(v.trim());
      } else {
        parts[k.trim()] = v.trim();
      }
    }
  }
  if (!parts.t || !parts.v1 || parts.v1.length === 0) {
    return { ok: false, reason: 'formato_assinatura_invalido' };
  }
  const timestamp = Number.parseInt(parts.t, 10);
  if (!Number.isFinite(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) {
    return { ok: false, reason: 'timestamp_expirado' };
  }

  const payload = `${parts.t}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');

  for (const candidate of parts.v1) {
    try {
      const candBuf = Buffer.from(candidate, 'hex');
      if (candBuf.length === expectedBuf.length && crypto.timingSafeEqual(expectedBuf, candBuf)) {
        return { ok: true };
      }
    } catch (_) {
      /* continue */
    }
  }
  return { ok: false, reason: 'assinatura_invalida' };
}

module.exports = {
  PROVIDER_ID,
  getStatus,
  getMetadata,
  createDeposit: createCheckoutSession,
  verifyWebhookSignature,
};
