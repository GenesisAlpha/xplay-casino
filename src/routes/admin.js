'use strict';

const express = require('express');
const config = require('../config');
const { getDb } = require('../db');
const { authenticate, requireRole } = require('../auth');
const payments = require('../payments');

const router = express.Router();

router.use('/admin', authenticate, requireRole('admin'));

router.get('/admin/overview', (_req, res) => {
  try {
    const db = getDb();
    const totalUsers = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    const betStatsByCurr = db
      .prepare(
        `SELECT currency,
                COUNT(*) AS bets,
                COALESCE(SUM(stake_cents), 0) AS wagered_cents,
                COALESCE(SUM(payout_cents), 0) AS payout_cents
         FROM bets GROUP BY currency`
      )
      .all();
    const pendingPayments = db.prepare("SELECT COUNT(*) AS n FROM payments WHERE status = 'pending'").get().n;

    const metrics = {};
    for (const row of betStatsByCurr) {
      const c = row.currency || 'EUR';
      metrics[c] = {
        bets: Number(row.bets),
        wagered: config.centsToUnits(row.wagered_cents),
        payout: config.centsToUnits(row.payout_cents),
        ggr: config.centsToUnits(row.wagered_cents - row.payout_cents),
      };
    }

    res.json({
      totalUsers: Number(totalUsers),
      pendingPayments: Number(pendingPayments),
      metricsByCurrency: metrics,
      providers: payments.getAllProvidersHealth(),
      llmModels: Object.entries(config.LOCAL_LLMS).map(([id, cfg]) => ({
        id,
        label: cfg.label,
        role: cfg.role,
      })),
    });
  } catch (err) {
    console.error('[admin/overview]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.get('/admin/users', (_req, res) => {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.email, u.role, u.preferred_currency, u.vip_xp, u.status, u.created_at,
                (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.user_id = u.id AND t.currency = 'BRL' AND t.status = 'completed') AS brl_cents,
                (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.user_id = u.id AND t.currency = 'EUR' AND t.status = 'completed') AS eur_cents
         FROM users u ORDER BY u.id ASC`
      )
      .all();
    res.json({
      users: rows.map((r) => ({
        id: r.id,
        username: r.username,
        email: r.email,
        role: r.role,
        preferredCurrency: r.preferred_currency,
        vipXp: Number(r.vip_xp || 0),
        status: r.status,
        balances: {
          BRL: config.centsToUnits(r.brl_cents),
          EUR: config.centsToUnits(r.eur_cents),
        },
        created_at: r.created_at,
      })),
    });
  } catch (err) {
    console.error('[admin/users]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.get('/admin/games', (req, res) => {
  try {
    const db = getDb();
    const { limit, offset } = config.parsePagination(req.query, 50, 200);
    const rows = db
      .prepare(
        `SELECT b.id, b.user_id, u.username, b.game_type, b.currency, b.stake_cents, b.payout_cents, b.multiplier, b.result, b.created_at
         FROM bets b JOIN users u ON u.id = b.user_id
         ORDER BY b.id DESC LIMIT ? OFFSET ?`
      )
      .all(limit, offset);
    res.json({
      games: rows.map((r) => ({
        id: r.id,
        user_id: r.user_id,
        username: r.username,
        game_type: r.game_type,
        currency: r.currency || 'EUR',
        stake: config.centsToUnits(r.stake_cents),
        payout: config.centsToUnits(r.payout_cents),
        multiplier: Number(r.multiplier || 0),
        result: r.result,
        created_at: r.created_at,
      })),
      limit,
      offset,
    });
  } catch (err) {
    console.error('[admin/games]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.get('/admin/payments', (req, res) => {
  try {
    const db = getDb();
    const { limit, offset } = config.parsePagination(req.query, 50, 200);
    const rows = db
      .prepare(
        `SELECT p.*, u.username, u.email AS user_email, u.bonus_wagering_remaining_cents,
                (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.user_id = u.id AND t.currency = 'BRL' AND t.type = 'deposit' AND t.status = 'completed') AS real_dep_brl_cents,
                (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.user_id = u.id AND t.currency = 'EUR' AND t.type = 'deposit' AND t.status = 'completed') AS real_dep_eur_cents
         FROM payments p JOIN users u ON u.id = p.user_id
         ORDER BY CASE WHEN p.status = 'pending' THEN 0 ELSE 1 END, p.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(limit, offset);
    res.json({
      payments: rows.map((r) => ({
        ...payments.serializePayment(r),
        username: r.username,
        userEmail: r.user_email,
        bonusWageringRemaining: config.centsToUnits(Number(r.bonus_wagering_remaining_cents || 0)),
        realDepositedBRL: config.centsToUnits(Number(r.real_dep_brl_cents || 0)),
        realDepositedEUR: config.centsToUnits(Number(r.real_dep_eur_cents || 0)),
      })),
      limit,
      offset,
    });
  } catch (err) {
    console.error('[admin/payments]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.post('/admin/payments/:id/approve', (req, res) => {
  const paymentId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(paymentId) || paymentId <= 0) return res.status(400).json({ error: 'id_invalido' });
  try {
    const out = payments.confirmPaymentById({
      paymentId,
      eventId: `admin-approve-${paymentId}`,
      rawPayload: { approvedBy: req.user.username },
    });
    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, message: err.message });
    console.error('[admin/payments/approve]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.post('/admin/payments/:id/reject', (req, res) => {
  const paymentId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(paymentId) || paymentId <= 0) return res.status(400).json({ error: 'id_invalido' });
  try {
    const reason = String(req.body?.reason || 'recusado_admin').slice(0, 120);
    const updated = payments.rejectPaymentById(paymentId, reason);
    res.json({ ok: true, payment: updated });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, message: err.message });
    console.error('[admin/payments/reject]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

module.exports = router;
