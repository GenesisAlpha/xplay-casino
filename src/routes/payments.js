'use strict';

const express = require('express');
const config = require('../config');
const { getDb, getAllBalances } = require('../db');
const { authenticate, createRateLimiter } = require('../auth');
const payments = require('../payments');

const router = express.Router();
const payLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'payments' });

router.get('/payments/methods', (req, res) => {
  const currency = config.normalizeCurrency(req.query.currency, 'BRL');
  const limits = config.CURRENCY_CONFIG[currency];
  res.json({
    currency,
    symbol: limits.symbol,
    minDeposit: config.centsToUnits(limits.minDepositCents),
    maxDeposit: config.centsToUnits(limits.maxDepositCents),
    minWithdraw: config.centsToUnits(limits.minWithdrawCents),
    maxWithdraw: config.centsToUnits(limits.maxWithdrawCents),
    allowDemoPayments: config.ALLOW_DEMO_PAYMENTS,
    methods: payments.getMethodsForCurrency(currency),
  });
});

router.post('/payments/deposit', authenticate, payLimiter, async (req, res) => {
  try {
    const currency = config.normalizeCurrency(req.body?.currency, req.user.preferred_currency);
    const amountCents = config.parsePositiveAmountToCents(req.body?.amount);
    if (!amountCents) {
      return res.status(400).json({ error: 'valor_invalido', message: 'Informe um valor de deposito valido.' });
    }
    const preferredProvider = req.body?.provider ? String(req.body.provider).trim() : undefined;
    const out = await payments.initiateDeposit({
      user: req.user,
      currency,
      amountCents,
      preferredProvider,
    });
    res.status(201).json({ ok: true, ...out });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message, message: err.message });
    }
    console.error('[payments/deposit]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Falha ao iniciar deposito.' });
  }
});

router.post('/payments/sandbox/complete/:id', authenticate, (req, res) => {
  if (!config.ALLOW_DEMO_PAYMENTS) {
    return res.status(403).json({ error: 'sandbox_desativado', message: 'Simulacao de pagamento desativada em producao.' });
  }
  const paymentId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: 'id_invalido' });
  }
  try {
    const db = getDb();
    const row = db.prepare('SELECT user_id, provider, status FROM payments WHERE id = ?').get(paymentId);
    if (!row) return res.status(404).json({ error: 'pagamento_nao_encontrado', message: 'Pagamento nao encontrado.' });
    if (row.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'acesso_negado', message: 'Pagamento pertence a outro usuario.' });
    }
    const out = payments.confirmPaymentById({
      paymentId,
      eventId: `sbx-confirm-${paymentId}`,
      rawPayload: { sandbox: true, confirmedBy: req.user.id },
    });
    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, message: err.message });
    console.error('[payments/sandbox/complete]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.post('/payments/withdraw', authenticate, payLimiter, (req, res) => {
  try {
    const currency = config.normalizeCurrency(req.body?.currency, req.user.preferred_currency);
    const amountCents = config.parsePositiveAmountToCents(req.body?.amount);
    if (!amountCents) {
      return res.status(400).json({ error: 'valor_invalido', message: 'Informe um valor de saque valido.' });
    }
    const out = payments.requestWithdraw({
      user: req.user,
      currency,
      amountCents,
      method: req.body?.method ? String(req.body.method) : undefined,
      destination: req.body?.destination,
    });
    res.status(201).json({ ok: true, ...out });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, message: err.message });
    console.error('[payments/withdraw]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Falha ao solicitar saque.' });
  }
});

router.get('/payments', authenticate, (req, res) => {
  try {
    const db = getDb();
    const { limit, offset } = config.parsePagination(req.query, 25, 100);
    const rows = db
      .prepare(
        `SELECT * FROM payments
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT ? OFFSET ?`
      )
      .all(req.user.id, limit, offset);
    res.json({
      payments: rows.map(payments.serializePayment),
      limit,
      offset,
    });
  } catch (err) {
    console.error('[payments/list]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// Provider Webhooks (real HMAC verification)
// ---------------------------------------------------------------------------
router.post('/webhooks/stripe', (req, res) => {
  const sig = req.headers['stripe-signature'];
  const check = payments.PROVIDERS.stripe.verifyWebhookSignature(req.rawBody, sig);
  if (!check.ok) {
    return res.status(400).json({ error: 'webhook_invalido', reason: check.reason });
  }
  const event = req.body || {};
  if (event.type === 'checkout.session.completed' || event.type === 'payment_intent.succeeded') {
    const ref = event.data?.object?.id;
    if (!ref) return res.status(400).json({ error: 'referencia_ausente' });
    try {
      const out = payments.confirmPaymentByReference({
        provider: 'stripe',
        externalReference: ref,
        eventId: event.id || `stripe-${ref}`,
        rawPayload: event,
      });
      return res.json({ received: true, alreadyProcessed: out.alreadyProcessed });
    } catch (err) {
      if (err.status === 404) return res.status(200).json({ received: true, ignored: 'referencia_nao_encontrada' });
      console.error('[webhooks/stripe]', err);
      return res.status(500).json({ error: 'erro_interno' });
    }
  }
  res.json({ received: true, ignored: event.type });
});

router.post('/webhooks/pixgo', (req, res) => {
  const sig = req.headers['x-pixgo-signature'] || req.headers['x-webhook-signature'];
  const check = payments.PROVIDERS.pixgo.verifyWebhookSignature(req.rawBody, sig);
  if (!check.ok) {
    return res.status(400).json({ error: 'webhook_invalido', reason: check.reason });
  }
  const event = req.body || {};
  const status = String(event.status || event.event || '').toLowerCase();
  if (['paid', 'completed', 'confirmed', 'charge.paid'].includes(status)) {
    const ref = event.charge_id || event.id || event.txid || event.data?.id;
    if (!ref) return res.status(400).json({ error: 'referencia_ausente' });
    try {
      const out = payments.confirmPaymentByReference({
        provider: 'pixgo',
        externalReference: String(ref),
        eventId: event.event_id || `pixgo-${ref}`,
        rawPayload: event,
      });
      return res.json({ received: true, alreadyProcessed: out.alreadyProcessed });
    } catch (err) {
      if (err.status === 404) return res.status(200).json({ received: true, ignored: 'referencia_nao_encontrada' });
      console.error('[webhooks/pixgo]', err);
      return res.status(500).json({ error: 'erro_interno' });
    }
  }
  res.json({ received: true, ignored: status });
});

router.post('/webhooks/crypto', (req, res) => {
  const sig = req.headers['x-crypto-signature'] || req.headers['x-webhook-signature'];
  const check = payments.PROVIDERS.crypto_usdt.verifyWebhookSignature(req.rawBody, sig);
  if (!check.ok) {
    return res.status(400).json({ error: 'webhook_invalido', reason: check.reason });
  }
  const event = req.body || {};
  const ref = event.reference || event.external_reference;
  if (!ref) return res.status(400).json({ error: 'referencia_ausente' });
  try {
    const out = payments.confirmPaymentByReference({
      provider: 'crypto_usdt',
      externalReference: String(ref),
      eventId: event.event_id || `crypto-${ref}`,
      rawPayload: event,
    });
    res.json({ received: true, alreadyProcessed: out.alreadyProcessed });
  } catch (err) {
    if (err.status === 404) return res.status(200).json({ received: true, ignored: 'referencia_nao_encontrada' });
    console.error('[webhooks/crypto]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// Helper route: balances snapshot
router.get('/wallet/balance', authenticate, (req, res) => {
  const curr = config.normalizeCurrency(req.query.currency, req.user.preferred_currency);
  const rawBalances = getAllBalances(req.user.id);
  const balances = Object.fromEntries(
    Object.entries(rawBalances).map(([k, v]) => [k, config.centsToUnits(v)])
  );
  res.json({
    balance: balances[curr] || 0,
    currency: curr,
    balances,
  });
});

module.exports = router;
