'use strict';

const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const { getDb, withTransaction, getBalance, getAllBalances, recordTransaction, generateReferralCode } = require('../db');
const { authenticate, createRateLimiter } = require('../auth');

const router = express.Router();
const wheelLimiter = createRateLimiter({ windowMs: 60_000, max: 12, keyPrefix: 'wheel' });

const WHEEL_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MIN_AFFILIATE_CLAIM_CENTS = 2000; // R$ 20,00
const WHEEL_ROLLOVER_MULTIPLIER = 25;

// Weighted prizes (total weight = 1000) — house-safe expected bonus ~R$ 2.50/day * 25x rollover
const WHEEL_SEGMENTS = [
  { id: 0, label: 'Tente Amanhã', amountCents: 0, weight: 220, color: '#1e293b' },
  { id: 1, label: '+1 Crédito', amountCents: 100, weight: 300, color: '#065f46' },
  { id: 2, label: '+2 Créditos', amountCents: 200, weight: 240, color: '#0f766e' },
  { id: 3, label: '+5 Créditos', amountCents: 500, weight: 140, color: '#b45309' },
  { id: 4, label: '+10 Créditos', amountCents: 1000, weight: 70, color: '#cf8a05' },
  { id: 5, label: '+25 Créditos', amountCents: 2500, weight: 25, color: '#b91c1c' },
  { id: 6, label: '+50 Créditos', amountCents: 5000, weight: 5, color: '#7e22ce' },
];

const REMOVED_LEGACY_GAMES = ['crash', 'mines', 'dice', 'plinko', 'roulette', 'slots'];

function maskUsername(name) {
  const s = String(name || 'player');
  if (s.length <= 3) return `${s[0]}***`;
  return `${s.slice(0, 3)}***`;
}

function pickWheelSegment() {
  const roll = crypto.randomInt(0, 1000);
  let acc = 0;
  for (const seg of WHEEL_SEGMENTS) {
    acc += seg.weight;
    if (roll < acc) return seg;
  }
  return WHEEL_SEGMENTS[0];
}

// ---------------------------------------------------------------------------
// Affiliates / Indique e Ganhe (?ref=CODE)
// ---------------------------------------------------------------------------
router.get('/affiliates/me', authenticate, (req, res) => {
  const db = getDb();
  let user = db.prepare('SELECT id, username, referral_code FROM users WHERE id = ?').get(req.user.id);
  if (!user.referral_code) {
    const code = generateReferralCode(db);
    db.prepare('UPDATE users SET referral_code = ? WHERE id = ?').run(code, user.id);
    user.referral_code = code;
  }

  const invitedRows = db
    .prepare(
      `SELECT u.id, u.username, u.created_at,
              (SELECT COUNT(*) FROM affiliate_commissions ac WHERE ac.referrer_id = ? AND ac.referred_user_id = u.id AND ac.kind = 'cpa') AS qualified,
              (SELECT COALESCE(SUM(ac.amount_cents), 0) FROM affiliate_commissions ac WHERE ac.referrer_id = ? AND ac.referred_user_id = u.id) AS total_comm_cents
       FROM users u
       WHERE u.referred_by = ?
       ORDER BY u.id DESC LIMIT 30`
    )
    .all(user.id, user.id, user.id);

  const totalInvitedRow = db.prepare('SELECT COUNT(*) AS n FROM users WHERE referred_by = ?').get(user.id);
  const qualRow = db
    .prepare("SELECT COUNT(DISTINCT referred_user_id) AS n FROM affiliate_commissions WHERE referrer_id = ? AND kind = 'cpa'")
    .get(user.id);
  const availRow = db
    .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM affiliate_commissions WHERE referrer_id = ? AND status = 'available' AND currency = 'BRL'")
    .get(user.id);
  const claimedRow = db
    .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM affiliate_commissions WHERE referrer_id = ? AND status = 'claimed' AND currency = 'BRL'")
    .get(user.id);

  res.json({
    referralCode: user.referral_code,
    shareUrl: `${config.APP_URL}/?ref=${user.referral_code}`,
    stats: {
      totalInvited: Number(totalInvitedRow?.n || 0),
      qualifiedDepositors: Number(qualRow?.n || 0),
      availableCommission: config.centsToUnits(Number(availRow?.n || 0)),
      claimedCommission: config.centsToUnits(Number(claimedRow?.n || 0)),
      minClaim: config.centsToUnits(MIN_AFFILIATE_CLAIM_CENTS),
      cpaAmount: 5,
      revSharePct: 15,
    },
    referrals: invitedRows.map((r) => ({
      id: r.id,
      player: maskUsername(r.username),
      qualified: Number(r.qualified || 0) > 0,
      commissionEarned: config.centsToUnits(Number(r.total_comm_cents || 0)),
      created_at: r.created_at,
    })),
  });
});

router.post('/affiliates/claim', authenticate, (req, res) => {
  try {
    const out = withTransaction((db) => {
      const availRow = db
        .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS total_cents FROM affiliate_commissions WHERE referrer_id = ? AND status = 'available' AND currency = 'BRL'")
        .get(req.user.id);
      const totalCents = Number(availRow?.total_cents || 0);
      if (totalCents < MIN_AFFILIATE_CLAIM_CENTS) {
        throw Object.assign(
          new Error(`Mínimo para resgatar comissões: R$ ${config.centsToUnits(MIN_AFFILIATE_CLAIM_CENTS).toFixed(2).replace('.', ',')}.`),
          { status: 400 }
        );
      }

      const now = config.nowISO();
      db.prepare(
        "UPDATE affiliate_commissions SET status = 'claimed', claimed_at = ? WHERE referrer_id = ? AND status = 'available' AND currency = 'BRL'"
      ).run(now, req.user.id);

      const newBalanceCents = getBalance(req.user.id, 'BRL', db) + totalCents;
      recordTransaction(
        req.user.id,
        {
          currency: 'BRL',
          type: 'bonus',
          amountCents: totalCents,
          balanceAfterCents: newBalanceCents,
          reference: `aff-claim-${req.user.id}-${Date.now()}`,
          description: 'Resgate de comissões Indique e Ganhe',
        },
        db
      );
      // 1x AML rollover on affiliate payouts
      db.prepare(
        'UPDATE users SET bonus_wagering_remaining_cents = bonus_wagering_remaining_cents + ? WHERE id = ?'
      ).run(totalCents, req.user.id);

      const balances = getAllBalances(req.user.id, db);
      return {
        claimed: config.centsToUnits(totalCents),
        balance: config.centsToUnits(newBalanceCents),
        balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
      };
    });
    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, message: err.message });
    console.error('[affiliates/claim]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// Daily Wheel (Roleta Diária · 24h cooldown · 25× rollover)
// ---------------------------------------------------------------------------
router.get('/growth/wheel/status', authenticate, (req, res) => {
  const db = getDb();
  const user = db.prepare('SELECT last_wheel_spin_at FROM users WHERE id = ?').get(req.user.id);
  const lastMs = user?.last_wheel_spin_at ? new Date(user.last_wheel_spin_at).getTime() : 0;
  const nextMs = lastMs ? lastMs + WHEEL_COOLDOWN_MS : 0;
  const canSpin = !lastMs || Date.now() >= nextMs;

  const recent = db
    .prepare('SELECT prize_label, currency, amount_cents, created_at FROM daily_wheel_spins WHERE user_id = ? ORDER BY id DESC LIMIT 8')
    .all(req.user.id);

  res.json({
    canSpin,
    nextSpinAt: canSpin ? null : new Date(nextMs).toISOString(),
    rolloverMultiplier: WHEEL_ROLLOVER_MULTIPLIER,
    segments: WHEEL_SEGMENTS.map(({ id, label, amountCents, color }) => ({
      id,
      label,
      amount: config.centsToUnits(amountCents),
      color,
    })),
    recent: recent.map((r) => ({
      prizeLabel: r.prize_label,
      currency: r.currency,
      amount: config.centsToUnits(r.amount_cents),
      created_at: r.created_at,
    })),
  });
});

router.post('/growth/wheel/spin', authenticate, wheelLimiter, (req, res) => {
  try {
    const out = withTransaction((db) => {
      const user = db.prepare('SELECT last_wheel_spin_at FROM users WHERE id = ?').get(req.user.id);
      const lastMs = user?.last_wheel_spin_at ? new Date(user.last_wheel_spin_at).getTime() : 0;
      if (lastMs && Date.now() < lastMs + WHEEL_COOLDOWN_MS) {
        const nextIso = new Date(lastMs + WHEEL_COOLDOWN_MS).toISOString();
        throw Object.assign(new Error('Você já girou a Roleta Diária hoje. Volte mais tarde!'), {
          status: 429,
          nextSpinAt: nextIso,
        });
      }

      const seg = pickWheelSegment();
      const now = config.nowISO();
      db.prepare('UPDATE users SET last_wheel_spin_at = ? WHERE id = ?').run(now, req.user.id);
      db.prepare(
        'INSERT INTO daily_wheel_spins (user_id, prize_label, currency, amount_cents, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(req.user.id, seg.label, 'BRL', seg.amountCents, now);

      let newBalanceCents = getBalance(req.user.id, 'BRL', db);
      if (seg.amountCents > 0) {
        newBalanceCents += seg.amountCents;
        recordTransaction(
          req.user.id,
          {
            currency: 'BRL',
            type: 'bonus',
            amountCents: seg.amountCents,
            balanceAfterCents: newBalanceCents,
            reference: `wheel-${req.user.id}-${Date.now()}`,
            description: `Roleta Diária: ${seg.label}`,
          },
          db
        );
        db.prepare(
          'UPDATE users SET bonus_wagering_remaining_cents = bonus_wagering_remaining_cents + ? WHERE id = ?'
        ).run(seg.amountCents * WHEEL_ROLLOVER_MULTIPLIER, req.user.id);
      }

      const balances = getAllBalances(req.user.id, db);
      return {
        segmentId: seg.id,
        prizeLabel: seg.label,
        amount: config.centsToUnits(seg.amountCents),
        rolloverAdded: config.centsToUnits(seg.amountCents * WHEEL_ROLLOVER_MULTIPLIER),
        nextSpinAt: new Date(Date.now() + WHEEL_COOLDOWN_MS).toISOString(),
        balance: config.centsToUnits(newBalanceCents),
        balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
      };
    });
    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message, message: err.message, nextSpinAt: err.nextSpinAt || null });
    }
    console.error('[growth/wheel/spin]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// Weekly Leaderboard (Top 10 multipliers / wins in Studio Slots, last 7 days)
// ---------------------------------------------------------------------------
router.get('/growth/leaderboard', (_req, res) => {
  try {
    const db = getDb();
    const sinceIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const placeholders = REMOVED_LEGACY_GAMES.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT u.username,
                b.currency,
                COUNT(*) AS spins,
                MAX(b.multiplier) AS best_mult,
                SUM(b.payout_cents) AS total_won_cents
         FROM bets b
         JOIN users u ON u.id = b.user_id
         WHERE b.created_at >= ? AND b.game_type NOT IN (${placeholders}) AND b.payout_cents > 0
         GROUP BY b.user_id, u.username, b.currency
         ORDER BY best_mult DESC, total_won_cents DESC
         LIMIT 10`
      )
      .all(sinceIso, ...REMOVED_LEGACY_GAMES);

    res.json({
      period: '7d',
      leaders: rows.map((r, idx) => ({
        rank: idx + 1,
        player: maskUsername(r.username),
        currency: r.currency || 'BRL',
        spins: Number(r.spins || 0),
        bestMultiplier: Number(Number(r.best_mult || 0).toFixed(2)),
        totalWon: config.centsToUnits(Number(r.total_won_cents || 0)),
      })),
    });
  } catch (err) {
    console.error('[growth/leaderboard]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

module.exports = router;
