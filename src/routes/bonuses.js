'use strict';

const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const {
  getDb,
  withTransaction,
  getBalance,
  getAllBalances,
  recordTransaction,
  getVipTier,
  getUserWeeklyRealNetLossCents,
} = require('../db');
const { authenticate } = require('../auth');

const router = express.Router();

const CASHBACK_MIN_CENTS = 200;    // R$ 2,00 / € 2,00
const CASHBACK_MAX_CENTS = 50000;  // R$ 500,00 / € 500,00
const CASHBACK_ROLLOVER_MULT = 10;

function getIsoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `CASHBACK_${d.getUTCFullYear()}_W${String(weekNo).padStart(2, '0')}`;
}

function hashIp(ip) {
  return crypto.createHash('sha256').update(String(ip || '')).digest('hex');
}

function computeClaimableCashback(db, user, currency) {
  const vip = getVipTier(user.vip_xp);
  const sinceIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const realNetLossCents = getUserWeeklyRealNetLossCents(user.id, currency, sinceIso, db);
  const rawCents = Math.floor((realNetLossCents * vip.cashbackPct) / 100);
  const amountCents = rawCents >= CASHBACK_MIN_CENTS ? Math.min(rawCents, CASHBACK_MAX_CENTS) : 0;
  const weekCode = getIsoWeekKey();
  const claimed = db
    .prepare('SELECT created_at FROM bonus_claims WHERE user_id = ? AND bonus_code = ?')
    .get(user.id, weekCode);
  return { vip, weekCode, realNetLossCents, amountCents, claimed: Boolean(claimed), claimedAt: claimed?.created_at || null };
}

router.get('/bonuses', authenticate, (req, res) => {
  const db = getDb();
  const curr = config.normalizeCurrency(req.query.currency, req.user.preferred_currency);
  const claims = db
    .prepare('SELECT bonus_code, currency, amount_cents, created_at FROM bonus_claims WHERE user_id = ?')
    .all(req.user.id);
  const claimMap = new Map(claims.map((c) => [c.bonus_code, c]));
  const vip = getVipTier(req.user.vip_xp);

  const welcomeClaimed = claimMap.get('WELCOME20') || claimMap.get('FIRST_VISIT_20') || claimMap.get('FIRST_VISIT_10') || claimMap.get('WELCOME100');
  const cb = computeClaimableCashback(db, req.user, curr);

  const list = [
    {
      code: 'WELCOME20',
      title: 'Bônus de Boas-Vindas XPlay',
      badge: 'NOVOS MEMBROS',
      description: `Receba crédito imediato para testar todos os 12 slots premium (rollover ${config.CURRENCY_CONFIG[curr].welcomeRolloverMultiplier}×).`,
      amount: config.centsToUnits(config.CURRENCY_CONFIG[curr].welcomeBonusCents),
      currency: curr,
      claimed: Boolean(welcomeClaimed),
      claimedAt: welcomeClaimed ? welcomeClaimed.created_at : null,
      oneTime: true,
    },
    {
      code: 'WEEKLY_CASHBACK',
      title: 'Cashback VIP Semanal',
      badge: `${vip.cashbackPct}% ${vip.name.toUpperCase()}`,
      description: `Calculado sobre perdas líquidas reais nos últimos 7 dias (mín. ${config.CURRENCY_CONFIG[curr].symbol} 2,00 · rollover ${CASHBACK_ROLLOVER_MULT}×).`,
      amount: config.centsToUnits(cb.amountCents),
      netLossBasis: config.centsToUnits(cb.realNetLossCents),
      currency: curr,
      claimed: cb.claimed,
      claimedAt: cb.claimedAt,
      canClaim: !cb.claimed && cb.amountCents >= CASHBACK_MIN_CENTS,
      oneTime: false,
    },
  ];

  res.json({ bonuses: list, vip });
});

router.post('/bonuses/claim', authenticate, (req, res) => {
  const code = String(req.body?.code || 'WELCOME20').toUpperCase().trim();
  const currency = config.normalizeCurrency(req.body?.currency, req.user.preferred_currency);
  const ipHash = hashIp(req.ip);

  if (code === 'WEEKLY_CASHBACK') {
    try {
      const out = withTransaction((db) => {
        const cb = computeClaimableCashback(db, req.user, currency);
        if (cb.claimed) {
          throw Object.assign(new Error('Você já resgatou o cashback desta semana.'), { status: 409 });
        }
        if (cb.amountCents < CASHBACK_MIN_CENTS) {
          throw Object.assign(
            new Error(`Cashback mínimo para resgate: ${config.CURRENCY_CONFIG[currency].symbol} 2,00 sobre perdas reais da semana.`),
            { status: 400 }
          );
        }
        const now = config.nowISO();
        db.prepare(
          'INSERT INTO bonus_claims (user_id, bonus_code, currency, amount_cents, created_at) VALUES (?, ?, ?, ?, ?)'
        ).run(req.user.id, cb.weekCode, currency, cb.amountCents, now);

        const newBalanceCents = getBalance(req.user.id, currency, db) + cb.amountCents;
        recordTransaction(
          req.user.id,
          {
            currency,
            type: 'bonus',
            amountCents: cb.amountCents,
            balanceAfterCents: newBalanceCents,
            reference: `bonus-${cb.weekCode}-${req.user.id}`,
            description: `Cashback VIP Semanal (${cb.vip.name} ${cb.vip.cashbackPct}%)`,
          },
          db
        );
        db.prepare(
          'UPDATE users SET bonus_wagering_remaining_cents = bonus_wagering_remaining_cents + ? WHERE id = ?'
        ).run(cb.amountCents * CASHBACK_ROLLOVER_MULT, req.user.id);

        const balances = getAllBalances(req.user.id, db);
        return {
          code: cb.weekCode,
          currency,
          amount: config.centsToUnits(cb.amountCents),
          balance: config.centsToUnits(newBalanceCents),
          balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
        };
      });
      return res.json({ ok: true, ...out });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message, message: err.message });
      console.error('[bonuses/cashback]', err);
      return res.status(500).json({ error: 'erro_interno' });
    }
  }

  if (code !== 'WELCOME20' && code !== 'WELCOME100') {
    return res.status(400).json({ error: 'bonus_indisponivel', message: 'Este código de bônus não está ativo para resgate manual.' });
  }

  try {
    const out = withTransaction((db) => {
      const exists = db
        .prepare("SELECT id FROM bonus_claims WHERE user_id = ? AND bonus_code IN ('WELCOME20','WELCOME100','FIRST_VISIT_20','FIRST_VISIT_10')")
        .get(req.user.id);
      if (exists) {
        throw Object.assign(new Error('Você já resgatou o bônus de boas-vindas.'), { status: 409 });
      }
      // Anti-multi-account IP guard (only enforce on non-localhost IPs in prod/real tests)
      const sameIpClaim = db
        .prepare(
          `SELECT bc.id FROM bonus_claims bc
           JOIN users u ON u.id = bc.user_id
           WHERE u.signup_ip_hash = ? AND u.id != ? AND bc.bonus_code IN ('WELCOME20','FIRST_VISIT_20')
           LIMIT 1`
        )
        .get(ipHash, req.user.id);
      if (sameIpClaim) {
        throw Object.assign(new Error('Bônus de boas-vindas já utilizado nesta rede.'), { status: 409 });
      }

      const limits = config.CURRENCY_CONFIG[currency];
      const amountCents = limits.welcomeBonusCents;
      const rolloverMult = limits.welcomeRolloverMultiplier || 25;
      const now = config.nowISO();
      db.prepare(
        'INSERT INTO bonus_claims (user_id, bonus_code, currency, amount_cents, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(req.user.id, 'WELCOME20', currency, amountCents, now);
      db.prepare('UPDATE users SET welcome_bonus_claimed = 1 WHERE id = ?').run(req.user.id);

      const newBalanceCents = getBalance(req.user.id, currency, db) + amountCents;
      recordTransaction(
        req.user.id,
        {
          currency,
          type: 'bonus',
          amountCents,
          balanceAfterCents: newBalanceCents,
          reference: `bonus-WELCOME20-${req.user.id}`,
          description: `Bônus Boas-Vindas (${limits.symbol} ${config.centsToUnits(amountCents).toFixed(2).replace('.', ',')})`,
        },
        db
      );
      db.prepare(
        'UPDATE users SET bonus_wagering_remaining_cents = bonus_wagering_remaining_cents + ? WHERE id = ?'
      ).run(amountCents * rolloverMult, req.user.id);

      const balances = getAllBalances(req.user.id, db);
      return {
        code: 'WELCOME20',
        currency,
        amount: config.centsToUnits(amountCents),
        balance: config.centsToUnits(newBalanceCents),
        balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message, message: err.message });
    }
    console.error('[bonuses/claim]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

module.exports = router;
