'use strict';

const express = require('express');
const config = require('../config');
const { getDb, withTransaction, getBalance, getAllBalances, recordTransaction, getVipTier } = require('../db');
const { authenticate } = require('../auth');

const router = express.Router();

const BONUS_DEFINITIONS = [
  {
    code: 'WELCOME100',
    title: 'Bônus de Boas-Vindas Orbia',
    badge: 'NOVOS MEMBROS',
    description: 'Receba crédito imediato para testar todos os 6 jogos Provably Fair sem compromisso.',
    amounts: {
      BRL: config.CURRENCY_CONFIG.BRL.welcomeBonusCents,
      EUR: config.CURRENCY_CONFIG.EUR.welcomeBonusCents,
    },
    oneTime: true,
  },
  {
    code: 'WEEKLY_CASHBACK',
    title: 'Cashback VIP Semanal',
    badge: 'VIP',
    description: 'Cashback automático conforme seu nível VIP (até 12% sobre apostas perdidas na semana).',
    oneTime: false,
  },
];

router.get('/bonuses', authenticate, (req, res) => {
  const db = getDb();
  const claims = db
    .prepare('SELECT bonus_code, currency, amount_cents, created_at FROM bonus_claims WHERE user_id = ?')
    .all(req.user.id);
  const claimMap = new Map(claims.map((c) => [c.bonus_code, c]));
  const vip = getVipTier(req.user.vip_xp);

  const list = BONUS_DEFINITIONS.map((b) => {
    const claimed = claimMap.get(b.code);
    const curr = config.normalizeCurrency(req.query.currency, req.user.preferred_currency);
    return {
      code: b.code,
      title: b.title,
      badge: b.badge,
      description: b.description,
      amount: b.amounts ? config.centsToUnits(b.amounts[curr]) : null,
      currency: curr,
      claimed: Boolean(claimed),
      claimedAt: claimed ? claimed.created_at : null,
      oneTime: b.oneTime,
    };
  });

  res.json({ bonuses: list, vip });
});

router.post('/bonuses/claim', authenticate, (req, res) => {
  const code = String(req.body?.code || 'WELCOME100').toUpperCase().trim();
  const currency = config.normalizeCurrency(req.body?.currency, req.user.preferred_currency);

  if (code !== 'WELCOME100') {
    return res.status(400).json({ error: 'bonus_indisponivel', message: 'Este codigo de bonus nao esta ativo para resgate manual.' });
  }

  try {
    const out = withTransaction((db) => {
      const exists = db
        .prepare('SELECT id FROM bonus_claims WHERE user_id = ? AND bonus_code = ?')
        .get(req.user.id, code);
      if (exists) {
        throw Object.assign(new Error('bonus_ja_resgatado'), { status: 409 });
      }
      const amountCents = config.CURRENCY_CONFIG[currency].welcomeBonusCents;
      const now = config.nowISO();
      db.prepare(
        'INSERT INTO bonus_claims (user_id, bonus_code, currency, amount_cents, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(req.user.id, code, currency, amountCents, now);
      db.prepare('UPDATE users SET welcome_bonus_claimed = 1 WHERE id = ?').run(req.user.id);

      const newBalanceCents = getBalance(req.user.id, currency, db) + amountCents;
      recordTransaction(
        req.user.id,
        {
          currency,
          type: 'bonus',
          amountCents,
          balanceAfterCents: newBalanceCents,
          reference: `bonus-${code}-${req.user.id}`,
          description: `Bônus Boas-Vindas ${code}`,
        },
        db
      );

      const balances = getAllBalances(req.user.id, db);
      return {
        code,
        currency,
        amount: config.centsToUnits(amountCents),
        balance: config.centsToUnits(newBalanceCents),
        balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 409) {
      return res.status(409).json({ error: err.message, message: 'Voce ja resgatou o bonus de boas-vindas.' });
    }
    console.error('[bonuses/claim]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

module.exports = router;
