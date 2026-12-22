'use strict';

const crypto = require('crypto');
const config = require('../../config');

const cryptoUsdt = {
  PROVIDER_ID: 'crypto_usdt',
  getStatus() {
    return config.PAYMENTS.cryptoUsdtAddress ? (config.PAYMENTS.cryptoWebhookSecret ? 'live' : 'manual') : 'unavailable';
  },
  getMetadata() {
    return {
      id: 'crypto_usdt',
      name: `USDT (${config.PAYMENTS.cryptoUsdtNetwork})`,
      shortName: 'USDT',
      currencies: ['BRL', 'EUR'],
      priority: { BRL: 2, EUR: 2 },
      status: this.getStatus(),
      badge: 'Cripto',
      eta: '2–10 min',
      feeLabel: 'Rede TRC20',
      role: 'secondary',
      description: 'Depósito em stablecoin USDT com liquidação rápida.',
    };
  },
  async createDeposit({ paymentId, currency, amountCents }) {
    const ref = `USDT_${paymentId}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const eurRate = config.CURRENCY_CONFIG[currency].eurRate;
    const estUsdt = ((amountCents / 100) * eurRate * 1.08).toFixed(2);
    return {
      mode: config.ALLOW_DEMO_PAYMENTS ? 'sandbox' : 'manual',
      externalReference: ref,
      checkoutUrl: null,
      pixCode: config.PAYMENTS.cryptoUsdtAddress,
      qrSvg: null,
      walletAddress: config.PAYMENTS.cryptoUsdtAddress,
      network: config.PAYMENTS.cryptoUsdtNetwork,
      estimatedUsdt: estUsdt,
      instructions: `Envie aproximadamente ${estUsdt} USDT via rede ${config.PAYMENTS.cryptoUsdtNetwork} para o endereco acima e informe a referencia ${ref}.`,
    };
  },
  verifyWebhookSignature(rawBody, signatureHeader) {
    const secret = config.PAYMENTS.cryptoWebhookSecret;
    if (!secret || !signatureHeader || !rawBody) return { ok: false, reason: 'assinatura_invalida' };
    try {
      const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      const a = Buffer.from(expected, 'hex');
      const b = Buffer.from(String(signatureHeader).replace(/^sha256=/i, '').trim(), 'hex');
      if (a.length !== b.length) return { ok: false, reason: 'assinatura_invalida' };
      return crypto.timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'assinatura_invalida' };
    } catch (_) {
      return { ok: false, reason: 'assinatura_invalida' };
    }
  },
};

const pixManual = {
  PROVIDER_ID: 'pix_manual',
  getStatus() {
    return 'manual';
  },
  getMetadata() {
    return {
      id: 'pix_manual',
      name: 'PIX Direto',
      shortName: 'PIX Direto',
      currencies: ['BRL'],
      priority: { BRL: 3 },
      status: 'manual',
      badge: 'Alternativo',
      eta: '5–15 min',
      feeLabel: '0% taxa',
      role: 'secondary',
      description: 'Transferência direta via chave PIX com confirmação rápida.',
    };
  },
  async createDeposit({ paymentId, amountCents }) {
    const ref = `PIXMAN_${paymentId}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    return {
      mode: config.ALLOW_DEMO_PAYMENTS ? 'sandbox' : 'manual',
      externalReference: ref,
      checkoutUrl: null,
      pixCode: config.PAYMENTS.pixgoFallbackKey,
      qrSvg: null,
      instructions: `Faca um PIX de R$ ${(amountCents / 100).toFixed(2)} para a chave ${config.PAYMENTS.pixgoFallbackKey} com descricao ${ref}. A equipe aprova no painel admin.`,
    };
  },
};

const sepaManual = {
  PROVIDER_ID: 'sepa_manual',
  getStatus() {
    return 'manual';
  },
  getMetadata() {
    return {
      id: 'sepa_manual',
      name: 'Transferência SEPA',
      shortName: 'SEPA',
      currencies: ['EUR'],
      priority: { EUR: 3 },
      status: 'manual',
      badge: 'Bancário',
      eta: '1–24h',
      feeLabel: '0% taxa',
      role: 'secondary',
      description: 'Transferência bancária europeia em EUR via IBAN.',
    };
  },
  async createDeposit({ paymentId, amountCents }) {
    const ref = `SEPA_${paymentId}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    return {
      mode: config.ALLOW_DEMO_PAYMENTS ? 'sandbox' : 'manual',
      externalReference: ref,
      checkoutUrl: null,
      pixCode: config.PAYMENTS.sepaIban,
      qrSvg: null,
      beneficiary: config.PAYMENTS.sepaBeneficiary,
      instructions: `Transfira € ${(amountCents / 100).toFixed(2)} para IBAN ${config.PAYMENTS.sepaIban} (${config.PAYMENTS.sepaBeneficiary}) com referencia ${ref}.`,
    };
  },
};

const demoInstant = {
  PROVIDER_ID: 'demo_instant',
  getStatus() {
    return config.ALLOW_DEMO_PAYMENTS ? 'sandbox' : 'unavailable';
  },
  getMetadata() {
    return {
      id: 'demo_instant',
      name: 'Crédito Rápido',
      shortName: 'Crédito',
      currencies: ['BRL', 'EUR'],
      priority: { BRL: 4, EUR: 4 },
      status: this.getStatus(),
      badge: 'Instantâneo',
      eta: 'Instantâneo',
      feeLabel: 'Grátis',
      role: 'sandbox',
      description: 'Crédito imediato na carteira para experimentar os jogos.',
    };
  },
  async createDeposit({ paymentId }) {
    if (!config.ALLOW_DEMO_PAYMENTS) {
      throw Object.assign(new Error('demo_desativado'), { retryable: false });
    }
    return {
      mode: 'instant_sandbox',
      externalReference: `DEMO_${paymentId}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      checkoutUrl: null,
      pixCode: null,
      qrSvg: null,
      autoComplete: true,
      instructions: 'Credito de teste aplicado instantaneamente.',
    };
  },
};

module.exports = {
  cryptoUsdt,
  pixManual,
  sepaManual,
  demoInstant,
};
