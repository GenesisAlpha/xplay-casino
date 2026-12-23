'use strict';

const express = require('express');
const config = require('../config');
const { getDb, getAllBalances } = require('../db');
const { authenticate, createRateLimiter } = require('../auth');
const payments = require('../payments');
const { listPackages } = require('../payments/packages');

const router = express.Router();
const payLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'payments' });

router.get('/payments/packages', (req, res) => {
  const currency = config.normalizeCurrency(req.query.currency, 'BRL');
  res.json({
    currency,
    packages: listPackages(currency),
  });
});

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
    const packageId = req.body?.packageId ? String(req.body.packageId).trim() : undefined;
    const amountCents = packageId ? null : config.parsePositiveAmountToCents(req.body?.amount);
    if (!packageId && !amountCents) {
      return res.status(400).json({ error: 'valor_invalido', message: 'Informe um valor de depósito válido.' });
    }
    const preferredProvider = req.body?.provider ? String(req.body.provider).trim() : undefined;
    const out = await payments.initiateDeposit({
      user: req.user,
      currency,
      amountCents,
      preferredProvider,
      packageId,
      cpf: req.body?.cpf,
      fullName: req.body?.fullName,
    });
    res.status(201).json({ ok: true, ...out });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message, message: err.message });
    }
    console.error('[payments/deposit]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Falha ao iniciar depósito.' });
  }
});

router.get('/payments/:id/status', authenticate, async (req, res) => {
  const paymentId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: 'id_invalido', message: 'ID de pagamento inválido.' });
  }
  try {
    const out = await payments.checkAndSyncPaymentStatus(paymentId, req.user);
    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, message: err.message });
    console.error('[payments/status]', err);
    res.status(500).json({ error: 'erro_interno' });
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
      kyc: {
        fullName: req.body?.fullName || req.body?.kyc?.fullName,
        cpf: req.body?.cpf || req.body?.kyc?.cpf,
        email: req.body?.email || req.body?.kyc?.email,
        address: req.body?.address || req.body?.kyc?.address,
        whatsapp: req.body?.whatsapp || req.body?.kyc?.whatsapp,
      },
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
// Provider Webhooks (real HMAC verification + MisticPay server re-check)
// ---------------------------------------------------------------------------
router.post('/webhooks/misticpay', async (req, res) => {
  const event = req.body || {};
  const tid = String(
    event.transactionId || event.id || event.data?.transactionId || event.data?.id || ''
  ).trim();
  if (!tid) {
    return res.status(400).json({ error: 'transactionId_ausente' });
  }
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT * FROM payments WHERE provider = 'misticpay' AND external_reference = ?")
      .get(tid);
    if (!row) {
      return res.status(200).json({ received: true, ignored: 'referencia_nao_encontrada' });
    }

    // MisticPay has no documented webhook signature: ALWAYS re-confirm via /transactions/check
    const check = await payments.PROVIDERS.misticpay.checkPaymentStatus(tid);
    if (check.status === 'completed') {
      if (check.valueCents && Math.abs(check.valueCents - row.amount_cents) > 1) {
        console.warn(`[webhooks/misticpay] valor divergente tx=${tid} esperado=${row.amount_cents} recebido=${check.valueCents}`);
        return res.status(200).json({ received: true, ignored: 'valor_divergente' });
      }
      const out = payments.confirmPaymentById({
        paymentId: row.id,
        eventId: `misticpay-paid-${tid}`,
        rawPayload: { webhook: event, verified: check.raw || null },
      });
      return res.json({ received: true, verifiedStatus: 'completed', alreadyProcessed: out.alreadyProcessed });
    }

    if (check.status === 'rejected' || check.status === 'refunded') {
      payments.markPaymentStatusByReference({
        provider: 'misticpay',
        externalReference: tid,
        targetStatus: check.status,
        eventId: `misticpay-${check.status}-${tid}`,
        rawPayload: { webhook: event, verified: check.raw || null },
      });
      return res.json({ received: true, verifiedStatus: check.status });
    }

    return res.json({ received: true, verifiedStatus: check.status || 'pending' });
  } catch (err) {
    console.error('[webhooks/misticpay]', err);
    return res.status(502).json({ error: 'reconfirmacao_falhou' });
  }
});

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
  const sig = req.headers['x-webhook-signature'] || req.headers['x-pixgo-signature'];
  const ts = req.headers['x-webhook-timestamp'];
  const check = payments.PROVIDERS.pixgo.verifyWebhookSignature(req.rawBody, sig, ts);
  if (!check.ok) {
    return res.status(401).json({ error: 'webhook_invalido', reason: check.reason });
  }
  const event = req.body || {};
  const evtName = String(req.headers['x-webhook-event'] || event.event || event.status || '').toLowerCase();
  const ref =
    event.payment_id ||
    event.charge_id ||
    event.id ||
    event.txid ||
    event.data?.payment_id ||
    event.data?.id;
  const eventId = event.event_id || (ts && ref ? `pixgo-${evtName}-${ref}-${ts}` : `pixgo-${evtName}-${ref}`);

  if (['payment.completed', 'paid', 'completed', 'confirmed', 'charge.paid'].includes(evtName)) {
    if (!ref) return res.status(400).json({ error: 'referencia_ausente' });
    try {
      const out = payments.confirmPaymentByReference({
        provider: 'pixgo',
        externalReference: String(ref),
        eventId,
        rawPayload: event,
      });
      return res.json({ received: true, alreadyProcessed: out.alreadyProcessed });
    } catch (err) {
      if (err.status === 404) return res.status(200).json({ received: true, ignored: 'referencia_nao_encontrada' });
      console.error('[webhooks/pixgo]', err);
      return res.status(500).json({ error: 'erro_interno' });
    }
  }

  if (['payment.expired', 'expired', 'payment.cancelled', 'cancelled'].includes(evtName)) {
    if (!ref) return res.status(400).json({ error: 'referencia_ausente' });
    const out = payments.markPaymentStatusByReference({
      provider: 'pixgo',
      externalReference: String(ref),
      targetStatus: 'rejected',
      eventId,
      rawPayload: event,
    });
    return res.json({ received: true, status: 'rejected', ...out });
  }

  if (['payment.refunded', 'refunded'].includes(evtName)) {
    if (!ref) return res.status(400).json({ error: 'referencia_ausente' });
    const out = payments.markPaymentStatusByReference({
      provider: 'pixgo',
      externalReference: String(ref),
      targetStatus: 'refunded',
      eventId,
      rawPayload: event,
    });
    return res.json({ received: true, status: 'refunded', ...out });
  }

  res.json({ received: true, ignored: evtName });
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
