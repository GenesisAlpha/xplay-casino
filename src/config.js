'use strict';

const path = require('path');

const INSECURE_SECRETS = new Set([
  'troque-por-um-secreto-forte-em-producao',
  'dev-secret-change-me-em-producao',
  'substitua-por-openssl-rand-hex-32',
  'secret',
  'changeme',
]);

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';

const rawJwtSecret = process.env.JWT_SECRET || '';
if (IS_PROD) {
  if (!rawJwtSecret || rawJwtSecret.length < 24 || INSECURE_SECRETS.has(rawJwtSecret)) {
    throw new Error(
      'JWT_SECRET invalido para producao. Defina uma chave aleatoria com pelo menos 24 caracteres (ex: openssl rand -hex 32).'
    );
  }
}

const JWT_SECRET =
  rawJwtSecret && !INSECURE_SECRETS.has(rawJwtSecret)
    ? rawJwtSecret
    : 'orbia-dev-only-jwt-secret-not-for-production-2026';

const APP_URL = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
const CORS_ORIGINS = (process.env.CORS_ORIGINS || APP_URL)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const SUPPORTED_CURRENCIES = ['BRL', 'EUR'];

const CURRENCY_CONFIG = {
  BRL: {
    code: 'BRL',
    symbol: 'R$',
    label: 'Real Brasileiro',
    minDepositCents: Number.parseInt(process.env.MIN_DEPOSIT_BRL_CENTS || '100', 10),   // R$ 1,00 (permite teste real)
    maxDepositCents: 5000000, // R$ 50.000,00
    minWithdrawCents: Number.parseInt(process.env.MIN_WITHDRAW_BRL_CENTS || '10000', 10), // R$ 100,00
    maxWithdrawCents: 2500000,// R$ 25.000,00
    minBetCents: 50,          // R$ 0,50
    maxBetCents: 1000000,     // R$ 10.000,00
    welcomeBonusCents: 2000,  // R$ 20,00
    welcomeRolloverMultiplier: 25,
    minRealDepositForWithdrawCents: 1000, // R$ 10,00
    eurRate: 0.16,
  },
  EUR: {
    code: 'EUR',
    symbol: '€',
    label: 'Euro',
    minDepositCents: 500,     // € 5,00
    maxDepositCents: 1000000, // € 10.000,00
    minWithdrawCents: Number.parseInt(process.env.MIN_WITHDRAW_EUR_CENTS || '2500', 10), // € 25,00
    maxWithdrawCents: 500000, // € 5.000,00
    minBetCents: 10,          // € 0,10
    maxBetCents: 200000,      // € 2.000,00
    welcomeBonusCents: 500,   // € 5,00
    welcomeRolloverMultiplier: 25,
    minRealDepositForWithdrawCents: 500, // € 5,00
    eurRate: 1.0,
  },
};

const LOCAL_LLMS = {
  'phi-3.5-mini': {
    url: (process.env.LLM_PHI_URL || 'http://atlas-ai-phi-3.5-mini:8096').replace(/\/+$/, ''),
    label: 'Phi-3.5-mini',
    role: 'sugestao-de-jogo',
  },
  'qwen2.5-7b': {
    url: (process.env.LLM_QWEN7B_URL || 'http://atlas-ai-qwen2.5-7b:8094').replace(/\/+$/, ''),
    label: 'Qwen2.5-7b',
    role: 'detecao-de-fraude',
  },
  'qwen4-35b': {
    url: (process.env.LLM_QWEN35B_URL || 'http://atlas-ai-qwen4-35b:8092').replace(/\/+$/, ''),
    label: 'Qwen4-35b',
    role: 'chat-de-suporte',
  },
};

function normalizeCurrency(input, fallback = 'BRL') {
  const code = String(input || fallback).toUpperCase().trim();
  return SUPPORTED_CURRENCIES.includes(code) ? code : fallback;
}

function parsePagination(query = {}, defaultLimit = 25, maxLimit = 100) {
  const rawLimit = Number.parseInt(query.limit, 10);
  const rawOffset = Number.parseInt(query.offset, 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  return { limit, offset };
}

function parsePositiveAmountToCents(amount) {
  const num = typeof amount === 'string' ? Number(amount.replace(',', '.')) : Number(amount);
  if (!Number.isFinite(num) || num <= 0) return null;
  const cents = Math.round(num * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

function centsToUnits(cents) {
  return Number((cents / 100).toFixed(2));
}

function nowISO() {
  return new Date().toISOString();
}

module.exports = {
  NODE_ENV,
  IS_PROD,
  PORT: Number.parseInt(process.env.PORT || '3000', 10),
  APP_URL,
  CORS_ORIGINS,
  DB_PATH: process.env.DB_PATH || '/data/portal.db',
  LEGACY_DB_PATH: process.env.LEGACY_DB_PATH || path.join(__dirname, '..', 'portal.db'),
  SLOTS_DIST_DIR: process.env.SLOTS_DIST_DIR || '/app/slots-dist',
  JWT_SECRET,
  JWT_TTL_SECONDS: Number.parseInt(process.env.JWT_TTL_SECONDS || String(60 * 60 * 24), 10),
  ADMIN_INIT_PASSWORD: process.env.ADMIN_INIT_PASSWORD || '',
  ALLOW_DEMO_PAYMENTS: String(process.env.ALLOW_DEMO_PAYMENTS || (IS_PROD ? 'false' : 'true')).toLowerCase() === 'true',
  SUPPORTED_CURRENCIES,
  CURRENCY_CONFIG,
  LOCAL_LLMS,
  LLM_TIMEOUT_MS: Number.parseInt(process.env.LLM_TIMEOUT_MS || '12000', 10),
  PAYMENTS: {
    stripePublicKey: process.env.STRIPE_PUBLIC_KEY || '',
    stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    misticpayBaseUrl: (process.env.MISTICPAY_BASE_URL || 'https://api.misticpay.com/api').replace(/\/+$/, ''),
    misticpayClientId: process.env.MISTICPAY_CLIENT_ID || '',
    misticpayClientSecret: process.env.MISTICPAY_CLIENT_SECRET || '',
    misticpayWebhookUrl: (process.env.MISTICPAY_WEBHOOK_URL || '').trim(),
    pixgoApiUrl: (process.env.PIXGO_API_URL || 'https://pixgo.org/api/v1').replace(/\/+$/, ''),
    pixgoApiKey: process.env.PIXGO_API_KEY || '',
    pixgoWebhookSecret: process.env.PIXGO_WEBHOOK_SECRET || '',
    pixgoFallbackKey: process.env.PIXGO_FALLBACK_KEY || 'pagamentos@orbia.live',
    cryptoUsdtAddress: process.env.CRYPTO_USDT_ADDRESS || 'TOrbiaCasinoTRC20SandboxAddress000001',
    cryptoUsdtNetwork: process.env.CRYPTO_USDT_NETWORK || 'TRC20',
    cryptoWebhookSecret: process.env.CRYPTO_WEBHOOK_SECRET || '',
    sepaIban: process.env.SEPA_IBAN || 'PT50000201231234567890154',
    sepaBeneficiary: process.env.SEPA_BENEFICIARY || 'Orbia Entertainment Ltd',
  },
  RESEND: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.RESEND_FROM || process.env.EMAIL_FROM || 'XPlay Orbia <noreply@orbia.live>',
  },
  normalizeCurrency,
  parsePagination,
  parsePositiveAmountToCents,
  centsToUnits,
  nowISO,
};
