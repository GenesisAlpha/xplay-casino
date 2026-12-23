'use strict';

const express = require('express');
const config = require('../config');
const { getDb } = require('../db');
const { authenticate } = require('../auth');
const fairness = require('../fairness');
const { getSlotMeta, loadSlotEngine } = require('../slots/catalog');

const router = express.Router();

const REMOVED_LEGACY_GAMES = ['crash', 'mines', 'dice', 'plinko', 'roulette', 'slots'];

function maskUsername(name) {
  const s = String(name || 'player');
  if (s.length <= 3) return `${s[0]}***`;
  return `${s.slice(0, 3)}***`;
}

// ---------------------------------------------------------------------------
// Public Live Feed (12 Studio Slots only)
// ---------------------------------------------------------------------------
router.get('/games/feed', (req, res) => {
  try {
    const db = getDb();
    const { limit } = config.parsePagination(req.query, 16, 40);
    const placeholders = REMOVED_LEGACY_GAMES.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT b.id, u.username, b.game_type, b.currency, b.stake_cents, b.payout_cents, b.multiplier, b.result, b.created_at
         FROM bets b
         JOIN users u ON u.id = b.user_id
         WHERE b.game_type NOT IN (${placeholders})
         ORDER BY b.id DESC
         LIMIT ?`
      )
      .all(...REMOVED_LEGACY_GAMES, limit);
    res.json({
      feed: rows.map((r) => ({
        id: r.id,
        player: maskUsername(r.username),
        gameType: r.game_type,
        currency: r.currency || 'EUR',
        stake: config.centsToUnits(r.stake_cents),
        payout: config.centsToUnits(r.payout_cents),
        multiplier: Number(r.multiplier || (r.stake_cents > 0 && r.payout_cents > 0 ? (r.payout_cents / r.stake_cents).toFixed(2) : 0)),
        result: r.result,
        created_at: r.created_at,
      })),
    });
  } catch (err) {
    console.error('[games/feed]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Falha ao carregar feed.' });
  }
});

// ---------------------------------------------------------------------------
// Bet History (user) — retains all historical rounds & KPIs
// ---------------------------------------------------------------------------
router.get('/bets/history', authenticate, (req, res) => {
  try {
    const db = getDb();
    const { limit, offset } = config.parsePagination(req.query, 25, 100);
    const currencyFilter = req.query.currency ? config.normalizeCurrency(req.query.currency) : null;
    const rows = currencyFilter
      ? db
          .prepare(
            `SELECT id, game_type, currency, stake_cents, payout_cents, multiplier, result, server_seed_hash, client_seed, nonce, created_at
             FROM bets WHERE user_id = ? AND currency = ?
             ORDER BY id DESC LIMIT ? OFFSET ?`
          )
          .all(req.user.id, currencyFilter, limit, offset)
      : db
          .prepare(
            `SELECT id, game_type, currency, stake_cents, payout_cents, multiplier, result, server_seed_hash, client_seed, nonce, created_at
             FROM bets WHERE user_id = ?
             ORDER BY id DESC LIMIT ? OFFSET ?`
          )
          .all(req.user.id, limit, offset);

    const todayIso = new Date().toISOString().slice(0, 10);
    const stats = db
      .prepare(
        `SELECT
           COUNT(*) AS total_bets,
           SUM(CASE WHEN result = 'won' THEN 1 ELSE 0 END) AS total_wins,
           SUM(CASE WHEN substr(created_at, 1, 10) = ? THEN 1 ELSE 0 END) AS bets_today
         FROM bets WHERE user_id = ?`
      )
      .get(todayIso, req.user.id);

    res.json({
      bets: rows.map((r) => ({
        id: r.id,
        game_type: r.game_type,
        currency: r.currency || 'EUR',
        stake: config.centsToUnits(r.stake_cents),
        payout: config.centsToUnits(r.payout_cents),
        multiplier: Number(r.multiplier || 0),
        result: r.result,
        fairness: r.server_seed_hash ? { serverSeedHash: r.server_seed_hash, clientSeed: r.client_seed, nonce: r.nonce } : null,
        created_at: r.created_at,
      })),
      stats: {
        totalBets: Number(stats.total_bets || 0),
        totalWins: Number(stats.total_wins || 0),
        betsToday: Number(stats.bets_today || 0),
      },
      limit,
      offset,
    });
  } catch (err) {
    console.error('[bets/history]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// Provably Fair Endpoints (Studio Slots HMAC-SHA256 replay)
// ---------------------------------------------------------------------------
router.get('/fairness/seeds', authenticate, (req, res) => {
  res.json(fairness.getPublicSeedInfo(getDb(), req.user.id));
});

router.post('/fairness/client-seed', authenticate, (req, res) => {
  try {
    const updated = fairness.updateClientSeed(getDb(), req.user.id, req.body?.clientSeed);
    res.json({
      ok: true,
      active: {
        serverSeedHash: updated.server_seed_hash,
        clientSeed: updated.client_seed,
        nonce: updated.nonce,
        createdAt: updated.created_at,
      },
    });
  } catch (err) {
    if (err.message === 'client_seed_invalida') {
      return res.status(400).json({ error: err.message, message: 'Client seed deve ter entre 3 e 64 caracteres.' });
    }
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.post('/fairness/rotate', authenticate, (req, res) => {
  try {
    const out = fairness.rotateSeed(getDb(), req.user.id, req.body?.nextClientSeed);
    res.json({ ok: true, ...out });
  } catch (err) {
    console.error('[fairness/rotate]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.post('/fairness/verify', (req, res) => {
  try {
    const { gameType, serverSeed, clientSeed, nonce } = req.body || {};
    if (!serverSeed || !clientSeed || nonce === undefined || nonce === '') {
      return res.status(400).json({
        error: 'campos_obrigatorios',
        message: 'Informe serverSeed, clientSeed e nonce.',
      });
    }
    const parsedNonce = Number(nonce);
    if (!Number.isInteger(parsedNonce) || parsedNonce < 0) {
      return res.status(400).json({ error: 'nonce_invalido', message: 'Nonce deve ser um inteiro >= 0.' });
    }

    const rngSample = [];
    for (let cursor = 0; cursor < 12; cursor++) {
      rngSample.push(Number(fairness.hmacFloat(serverSeed, clientSeed, parsedNonce, cursor).toFixed(8)));
    }

    const slug = gameType ? String(gameType).trim() : '';
    const meta = slug ? getSlotMeta(slug) : null;
    let result = { rngSample };

    if (meta) {
      let engine = null;
      try {
        engine = loadSlotEngine(meta.slug);
      } catch (_) {
        engine = null;
      }
      if (engine) {
        let cursor = 0;
        const rng = {
          next() {
            const v = fairness.hmacFloat(serverSeed, clientSeed, parsedNonce, cursor);
            cursor += 1;
            return v;
          },
        };
        const round = engine.playRound(rng);
        const totalWin = Number(round?.totalWin || 0);
        const hasBonus = Boolean(
          round?.bonus || (Array.isArray(round?.falls) && round.falls.some((f) => Boolean(f && f.bonus)))
        );
        result = {
          slot: meta.slug,
          name: meta.name,
          totalWin,
          hasBonus,
          rngDraws: cursor,
          rngSample,
        };
      }
    }

    res.json({
      ok: true,
      serverSeedHash: fairness.sha256(serverSeed),
      gameType: meta ? meta.slug : null,
      rngSample,
      result,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'verificacao_invalida', message: 'Parâmetros inválidos para verificação.' });
  }
});

module.exports = router;
