'use strict';

const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const { getDb, withTransaction, getBalance, getAllBalances, recordTransaction, addVipXp, decrementBonusWagering } = require('../db');
const { authenticate } = require('../auth');
const fairness = require('../fairness');
const engine = require('../games/engine');

const router = express.Router();

function validateStakeAndCurrency(body, fallbackCurrency) {
  const currency = config.normalizeCurrency(body?.currency, fallbackCurrency || 'BRL');
  const limits = config.CURRENCY_CONFIG[currency];
  const stakeCents = config.parsePositiveAmountToCents(body?.stake);
  if (!stakeCents) {
    return { error: 'valor_invalido', message: 'Informe um valor de aposta valido.' };
  }
  if (stakeCents < limits.minBetCents) {
    return {
      error: 'aposta_abaixo_minimo',
      message: `Aposta minima em ${currency}: ${limits.symbol} ${config.centsToUnits(limits.minBetCents).toFixed(2)}.`,
    };
  }
  if (stakeCents > limits.maxBetCents) {
    return {
      error: 'aposta_acima_maximo',
      message: `Aposta maxima em ${currency}: ${limits.symbol} ${config.centsToUnits(limits.maxBetCents).toFixed(2)}.`,
    };
  }
  return { currency, stakeCents, limits };
}

function maskUsername(name) {
  const s = String(name || 'player');
  if (s.length <= 3) return `${s[0]}***`;
  return `${s.slice(0, 3)}***`;
}

function recordBetRow(db, { userId, gameType, currency, stakeCents, payoutCents, multiplier, result, seedHash, clientSeed, nonce, details }) {
  return db
    .prepare(
      `INSERT INTO bets
         (user_id, game_type, currency, stake_cents, payout_cents, multiplier, result, server_seed_hash, client_seed, nonce, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      gameType,
      currency,
      stakeCents,
      payoutCents,
      multiplier,
      result,
      seedHash,
      clientSeed,
      nonce,
      details ? JSON.stringify(details) : null,
      config.nowISO()
    );
}

// ---------------------------------------------------------------------------
// Catalog & Public Live Feed
// ---------------------------------------------------------------------------
router.get('/games', (_req, res) => {
  res.json({
    games: engine.GAME_CATALOG,
    currencies: Object.values(config.CURRENCY_CONFIG).map((c) => ({
      code: c.code,
      symbol: c.symbol,
      label: c.label,
      minBet: config.centsToUnits(c.minBetCents),
      maxBet: config.centsToUnits(c.maxBetCents),
      minDeposit: config.centsToUnits(c.minDepositCents),
    })),
    plinkoTables: engine.PLINKO_MULTIPLIERS,
    slotSymbols: engine.SLOT_SYMBOLS.map(({ id, label, mult }) => ({ id, label, mult })),
  });
});

router.get('/games/feed', (req, res) => {
  try {
    const db = getDb();
    const { limit } = config.parsePagination(req.query, 16, 40);
    const rows = db
      .prepare(
        `SELECT b.id, u.username, b.game_type, b.currency, b.stake_cents, b.payout_cents, b.multiplier, b.result, b.created_at
         FROM bets b
         JOIN users u ON u.id = b.user_id
         ORDER BY b.id DESC
         LIMIT ?`
      )
      .all(limit);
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
// 1. ORBIA CRASH
// ---------------------------------------------------------------------------
function settleCrashLost(db, session, crashPoint) {
  const now = config.nowISO();
  const state = JSON.parse(session.state_json);
  const res = db
    .prepare(
      `UPDATE game_sessions
       SET status = 'lost', payout_cents = 0, multiplier = 0, updated_at = ?
       WHERE id = ? AND status = 'active'`
    )
    .run(now, session.id);
  if (res.changes === 0) return null;
  recordBetRow(db, {
    userId: session.user_id,
    gameType: 'crash',
    currency: session.currency,
    stakeCents: session.stake_cents,
    payoutCents: 0,
    multiplier: 0,
    result: 'lost',
    seedHash: session.server_seed_hash,
    clientSeed: session.client_seed,
    nonce: session.nonce,
    details: { crashPoint, autoCashout: state.autoCashout || null },
  });
  return { status: 'lost', crashPoint, payout: 0, multiplier: 0 };
}

router.post('/games/crash/start', authenticate, (req, res) => {
  const check = validateStakeAndCurrency(req.body, req.user.preferred_currency);
  if (check.error) return res.status(400).json(check);

  const rawAuto = req.body?.autoCashout;
  let autoCashout = null;
  if (rawAuto !== undefined && rawAuto !== null && rawAuto !== '') {
    const val = Number(rawAuto);
    if (!Number.isFinite(val) || val < 1.05 || val > 1000) {
      return res.status(400).json({ error: 'auto_cashout_invalido', message: 'Auto cashout deve estar entre 1.05x e 1000x.' });
    }
    autoCashout = Number(val.toFixed(2));
  }

  try {
    const out = withTransaction((db) => {
      // Auto-close any stale active crash session for this user
      const stale = db
        .prepare("SELECT * FROM game_sessions WHERE user_id = ? AND game_type = 'crash' AND status = 'active'")
        .all(req.user.id);
      for (const s of stale) {
        const st = JSON.parse(s.state_json);
        settleCrashLost(db, s, st.crashPoint);
      }

      const bal = getBalance(req.user.id, check.currency, db);
      if (bal < check.stakeCents) {
        throw Object.assign(new Error('saldo_insuficiente'), { status: 400 });
      }

      const seed = fairness.nextSeedNonce(db, req.user.id);
      const crashPoint = engine.computeCrashPoint(seed.serverSeed, seed.clientSeed, seed.nonce);
      const sessionId = crypto.randomUUID();
      const startedAtMs = Date.now();
      const now = config.nowISO();
      const newBalance = bal - check.stakeCents;

      recordTransaction(
        req.user.id,
        {
          currency: check.currency,
          type: 'bet',
          amountCents: -check.stakeCents,
          balanceAfterCents: newBalance,
          reference: `crash-${sessionId}`,
          description: 'Aposta Orbia Crash',
        },
        db
      );
      addVipXp(req.user.id, check.stakeCents, check.currency, db);
      decrementBonusWagering(req.user.id, check.stakeCents, db);

      db.prepare(
        `INSERT INTO game_sessions
           (id, user_id, game_type, currency, stake_cents, status, state_json, server_seed, server_seed_hash, client_seed, nonce, payout_cents, multiplier, created_at, updated_at)
         VALUES (?, ?, 'crash', ?, ?, 'active', ?, ?, ?, ?, ?, 0, 0, ?, ?)`
      ).run(
        sessionId,
        req.user.id,
        check.currency,
        check.stakeCents,
        JSON.stringify({ crashPoint, startedAtMs, autoCashout }),
        seed.serverSeed,
        seed.serverSeedHash,
        seed.clientSeed,
        seed.nonce,
        now,
        now
      );

      return {
        sessionId,
        currency: check.currency,
        stake: config.centsToUnits(check.stakeCents),
        startedAtMs,
        growthRate: engine.CRASH_GROWTH_RATE,
        autoCashout,
        balance: config.centsToUnits(newBalance),
        balances: Object.fromEntries(Object.entries(getAllBalances(req.user.id, db)).map(([k, v]) => [k, config.centsToUnits(v)])),
        fairness: { serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce },
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, message: 'Saldo insuficiente nesta moeda.' });
    console.error('[games/crash/start]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro ao iniciar rodada Crash.' });
  }
});

router.post('/games/crash/cashout', authenticate, (req, res) => {
  const sessionId = String(req.body?.sessionId || '');
  if (!sessionId) return res.status(400).json({ error: 'session_obrigatoria' });

  try {
    const out = withTransaction((db) => {
      const session = db
        .prepare("SELECT * FROM game_sessions WHERE id = ? AND user_id = ? AND game_type = 'crash'")
        .get(sessionId, req.user.id);
      if (!session) throw Object.assign(new Error('sessao_nao_encontrada'), { status: 404 });

      const state = JSON.parse(session.state_json);
      if (session.status !== 'active') {
        return {
          status: session.status,
          crashPoint: state.crashPoint,
          multiplier: session.multiplier,
          payout: config.centsToUnits(session.payout_cents),
          balance: config.centsToUnits(getBalance(req.user.id, session.currency, db)),
        };
      }

      const elapsedSec = Math.max(0, (Date.now() - state.startedAtMs) / 1000);
      let currentMult = engine.crashMultiplierAt(elapsedSec);

      // If client requested cashout after crash point (or instant 1.00x bust), settle loss
      if (state.crashPoint <= 1.0 || currentMult >= state.crashPoint) {
        // Check if autoCashout triggered before crashPoint and currentMult passed it
        if (state.autoCashout && state.autoCashout < state.crashPoint && currentMult >= state.autoCashout) {
          currentMult = state.autoCashout;
        } else {
          const lost = settleCrashLost(db, session, state.crashPoint);
          return {
            ...lost,
            balance: config.centsToUnits(getBalance(req.user.id, session.currency, db)),
          };
        }
      } else if (state.autoCashout && currentMult > state.autoCashout) {
        currentMult = state.autoCashout;
      }

      const payoutCents = Math.round(session.stake_cents * currentMult);
      const now = config.nowISO();
      db.prepare(
        `UPDATE game_sessions
         SET status = 'cashed_out', payout_cents = ?, multiplier = ?, updated_at = ?
         WHERE id = ? AND status = 'active'`
      ).run(payoutCents, currentMult, now, session.id);

      const newBalance = getBalance(req.user.id, session.currency, db) + payoutCents;
      recordTransaction(
        req.user.id,
        {
          currency: session.currency,
          type: 'win',
          amountCents: payoutCents,
          balanceAfterCents: newBalance,
          reference: `crash-win-${session.id}`,
          description: `Ganho Orbia Crash (${currentMult.toFixed(2)}×)`,
        },
        db
      );

      recordBetRow(db, {
        userId: session.user_id,
        gameType: 'crash',
        currency: session.currency,
        stakeCents: session.stake_cents,
        payoutCents,
        multiplier: currentMult,
        result: 'won',
        seedHash: session.server_seed_hash,
        clientSeed: session.client_seed,
        nonce: session.nonce,
        details: { crashPoint: state.crashPoint, cashoutAt: currentMult },
      });

      return {
        status: 'cashed_out',
        multiplier: currentMult,
        crashPoint: state.crashPoint,
        payout: config.centsToUnits(payoutCents),
        balance: config.centsToUnits(newBalance),
        currency: session.currency,
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: err.message, message: 'Rodada nao encontrada.' });
    console.error('[games/crash/cashout]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro no cashout.' });
  }
});

router.post('/games/crash/status', authenticate, (req, res) => {
  const sessionId = String(req.body?.sessionId || '');
  if (!sessionId) return res.status(400).json({ error: 'session_obrigatoria' });

  try {
    const out = withTransaction((db) => {
      const session = db
        .prepare("SELECT * FROM game_sessions WHERE id = ? AND user_id = ? AND game_type = 'crash'")
        .get(sessionId, req.user.id);
      if (!session) throw Object.assign(new Error('sessao_nao_encontrada'), { status: 404 });
      const state = JSON.parse(session.state_json);

      if (session.status !== 'active') {
        return {
          status: session.status,
          crashPoint: state.crashPoint,
          multiplier: session.multiplier,
          payout: config.centsToUnits(session.payout_cents),
          balance: config.centsToUnits(getBalance(req.user.id, session.currency, db)),
        };
      }

      const elapsedSec = Math.max(0, (Date.now() - state.startedAtMs) / 1000);
      const currentMult = engine.crashMultiplierAt(elapsedSec);

      // Auto-cashout reached before crash point
      if (state.autoCashout && state.autoCashout < state.crashPoint && currentMult >= state.autoCashout) {
        const cashMult = state.autoCashout;
        const payoutCents = Math.round(session.stake_cents * cashMult);
        db.prepare(
          `UPDATE game_sessions SET status = 'cashed_out', payout_cents = ?, multiplier = ?, updated_at = ? WHERE id = ? AND status = 'active'`
        ).run(payoutCents, cashMult, config.nowISO(), session.id);
        const newBalance = getBalance(req.user.id, session.currency, db) + payoutCents;
        recordTransaction(
          req.user.id,
          {
            currency: session.currency,
            type: 'win',
            amountCents: payoutCents,
            balanceAfterCents: newBalance,
            reference: `crash-auto-${session.id}`,
            description: `Auto-cashout Orbia Crash (${cashMult.toFixed(2)}×)`,
          },
          db
        );
        recordBetRow(db, {
          userId: session.user_id,
          gameType: 'crash',
          currency: session.currency,
          stakeCents: session.stake_cents,
          payoutCents,
          multiplier: cashMult,
          result: 'won',
          seedHash: session.server_seed_hash,
          clientSeed: session.client_seed,
          nonce: session.nonce,
          details: { crashPoint: state.crashPoint, cashoutAt: cashMult, auto: true },
        });
        return {
          status: 'cashed_out',
          multiplier: cashMult,
          crashPoint: state.crashPoint,
          payout: config.centsToUnits(payoutCents),
          balance: config.centsToUnits(newBalance),
        };
      }

      if (state.crashPoint <= 1.0 || currentMult >= state.crashPoint) {
        const lost = settleCrashLost(db, session, state.crashPoint);
        return {
          ...lost,
          balance: config.centsToUnits(getBalance(req.user.id, session.currency, db)),
        };
      }

      return { status: 'active', currentMultiplier: currentMult, elapsedSec };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: err.message });
    console.error('[games/crash/status]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// 2. ORBIA TIGER 3x3 (Slots)
// ---------------------------------------------------------------------------
router.post('/games/slots/spin', authenticate, (req, res) => {
  const check = validateStakeAndCurrency(req.body, req.user.preferred_currency);
  if (check.error) return res.status(400).json(check);

  try {
    const out = withTransaction((db) => {
      const bal = getBalance(req.user.id, check.currency, db);
      if (bal < check.stakeCents) {
        throw Object.assign(new Error('saldo_insuficiente'), { status: 400 });
      }
      const seed = fairness.nextSeedNonce(db, req.user.id);
      const spin = engine.computeSlotSpin(seed.serverSeed, seed.clientSeed, seed.nonce);
      const payoutCents = Math.round(check.stakeCents * spin.multiplier);
      const won = payoutCents > 0;
      const afterBet = bal - check.stakeCents;

      recordTransaction(
        req.user.id,
        {
          currency: check.currency,
          type: 'bet',
          amountCents: -check.stakeCents,
          balanceAfterCents: afterBet,
          reference: `slots-${seed.nonce}-${Date.now()}`,
          description: 'Giro Orbia Tiger 3×3',
        },
        db
      );
      addVipXp(req.user.id, check.stakeCents, check.currency, db);
      decrementBonusWagering(req.user.id, check.stakeCents, db);

      let finalBalance = afterBet;
      if (won) {
        finalBalance = afterBet + payoutCents;
        recordTransaction(
          req.user.id,
          {
            currency: check.currency,
            type: 'win',
            amountCents: payoutCents,
            balanceAfterCents: finalBalance,
            reference: `slots-win-${seed.nonce}-${Date.now()}`,
            description: `Ganho Orbia Tiger (${spin.multiplier.toFixed(2)}×${spin.fullBoardBonus ? ' + BÔNUS 10×' : ''})`,
          },
          db
        );
      }

      const betRes = recordBetRow(db, {
        userId: req.user.id,
        gameType: 'slots',
        currency: check.currency,
        stakeCents: check.stakeCents,
        payoutCents,
        multiplier: spin.multiplier,
        result: won ? 'won' : 'lost',
        seedHash: seed.serverSeedHash,
        clientSeed: seed.clientSeed,
        nonce: seed.nonce,
        details: { grid: spin.grid, winningLines: spin.winningLines, fullBoardBonus: spin.fullBoardBonus },
      });

      return {
        betId: Number(betRes.lastInsertRowid),
        currency: check.currency,
        stake: config.centsToUnits(check.stakeCents),
        payout: config.centsToUnits(payoutCents),
        result: won ? 'won' : 'lost',
        ...spin,
        balance: config.centsToUnits(finalBalance),
        fairness: { serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce },
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, message: 'Saldo insuficiente nesta moeda.' });
    console.error('[games/slots/spin]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro ao girar o slot.' });
  }
});

// ---------------------------------------------------------------------------
// 3. ORBIA MINES 5x5
// ---------------------------------------------------------------------------
router.get('/games/mines/active', authenticate, (req, res) => {
  const db = getDb();
  const session = db
    .prepare("SELECT * FROM game_sessions WHERE user_id = ? AND game_type = 'mines' AND status = 'active' ORDER BY created_at DESC LIMIT 1")
    .get(req.user.id);
  if (!session) return res.json({ active: null });
  const state = JSON.parse(session.state_json);
  const currentMult = engine.minesMultiplier(state.minesCount, state.revealed.length);
  const nextMult = engine.minesMultiplier(state.minesCount, state.revealed.length + 1);
  res.json({
    active: {
      sessionId: session.id,
      currency: session.currency,
      stake: config.centsToUnits(session.stake_cents),
      minesCount: state.minesCount,
      revealed: state.revealed,
      multiplier: currentMult,
      nextMultiplier: nextMult,
      potentialPayout: config.centsToUnits(Math.round(session.stake_cents * currentMult)),
      fairness: { serverSeedHash: session.server_seed_hash, clientSeed: session.client_seed, nonce: session.nonce },
    },
  });
});

router.post('/games/mines/start', authenticate, (req, res) => {
  const check = validateStakeAndCurrency(req.body, req.user.preferred_currency);
  if (check.error) return res.status(400).json(check);

  const minesCount = Number.parseInt(req.body?.minesCount, 10);
  if (!Number.isInteger(minesCount) || minesCount < 1 || minesCount > 24) {
    return res.status(400).json({ error: 'minas_invalidas', message: 'Escolha entre 1 e 24 minas.' });
  }

  try {
    const out = withTransaction((db) => {
      const existing = db
        .prepare("SELECT id FROM game_sessions WHERE user_id = ? AND game_type = 'mines' AND status = 'active'")
        .get(req.user.id);
      if (existing) {
        throw Object.assign(new Error('sessao_ativa'), { status: 409 });
      }

      const bal = getBalance(req.user.id, check.currency, db);
      if (bal < check.stakeCents) {
        throw Object.assign(new Error('saldo_insuficiente'), { status: 400 });
      }

      const seed = fairness.nextSeedNonce(db, req.user.id);
      const minePositions = engine.computeMinePositions(seed.serverSeed, seed.clientSeed, seed.nonce, minesCount);
      const sessionId = crypto.randomUUID();
      const now = config.nowISO();
      const newBalance = bal - check.stakeCents;

      recordTransaction(
        req.user.id,
        {
          currency: check.currency,
          type: 'bet',
          amountCents: -check.stakeCents,
          balanceAfterCents: newBalance,
          reference: `mines-${sessionId}`,
          description: `Aposta Orbia Mines (${minesCount} minas)`,
        },
        db
      );
      addVipXp(req.user.id, check.stakeCents, check.currency, db);
      decrementBonusWagering(req.user.id, check.stakeCents, db);

      db.prepare(
        `INSERT INTO game_sessions
           (id, user_id, game_type, currency, stake_cents, status, state_json, server_seed, server_seed_hash, client_seed, nonce, payout_cents, multiplier, created_at, updated_at)
         VALUES (?, ?, 'mines', ?, ?, 'active', ?, ?, ?, ?, ?, 0, 1.0, ?, ?)`
      ).run(
        sessionId,
        req.user.id,
        check.currency,
        check.stakeCents,
        JSON.stringify({ minesCount, mines: minePositions, revealed: [] }),
        seed.serverSeed,
        seed.serverSeedHash,
        seed.clientSeed,
        seed.nonce,
        now,
        now
      );

      return {
        sessionId,
        currency: check.currency,
        stake: config.centsToUnits(check.stakeCents),
        minesCount,
        revealed: [],
        multiplier: 1.0,
        nextMultiplier: engine.minesMultiplier(minesCount, 1),
        balance: config.centsToUnits(newBalance),
        fairness: { serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce },
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, message: 'Saldo insuficiente nesta moeda.' });
    if (err.status === 409) return res.status(409).json({ error: err.message, message: 'Voce ja tem uma partida de Mines em andamento.' });
    console.error('[games/mines/start]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

function cashoutMinesSession(db, session, state) {
  const mult = engine.minesMultiplier(state.minesCount, state.revealed.length);
  const payoutCents = Math.round(session.stake_cents * mult);
  db.prepare(
    `UPDATE game_sessions SET status = 'cashed_out', payout_cents = ?, multiplier = ?, state_json = ?, updated_at = ? WHERE id = ?`
  ).run(payoutCents, mult, JSON.stringify(state), config.nowISO(), session.id);

  const newBalance = getBalance(session.user_id, session.currency, db) + payoutCents;
  recordTransaction(
    session.user_id,
    {
      currency: session.currency,
      type: 'win',
      amountCents: payoutCents,
      balanceAfterCents: newBalance,
      reference: `mines-win-${session.id}`,
      description: `Ganho Orbia Mines (${mult.toFixed(2)}×)`,
    },
    db
  );
  recordBetRow(db, {
    userId: session.user_id,
    gameType: 'mines',
    currency: session.currency,
    stakeCents: session.stake_cents,
    payoutCents,
    multiplier: mult,
    result: 'won',
    seedHash: session.server_seed_hash,
    clientSeed: session.client_seed,
    nonce: session.nonce,
    details: { minesCount: state.minesCount, revealed: state.revealed, mines: state.mines },
  });
  return {
    status: 'cashed_out',
    multiplier: mult,
    payout: config.centsToUnits(payoutCents),
    balance: config.centsToUnits(newBalance),
    mines: state.mines,
    revealed: state.revealed,
    currency: session.currency,
  };
}

router.post('/games/mines/reveal', authenticate, (req, res) => {
  const sessionId = String(req.body?.sessionId || '');
  const tile = Number.parseInt(req.body?.tile, 10);
  if (!sessionId || !Number.isInteger(tile) || tile < 0 || tile > 24) {
    return res.status(400).json({ error: 'tile_invalida', message: 'Posicao invalida (0-24).' });
  }

  try {
    const out = withTransaction((db) => {
      const session = db
        .prepare("SELECT * FROM game_sessions WHERE id = ? AND user_id = ? AND game_type = 'mines'")
        .get(sessionId, req.user.id);
      if (!session || session.status !== 'active') {
        throw Object.assign(new Error('sessao_nao_ativa'), { status: 404 });
      }
      const state = JSON.parse(session.state_json);
      if (state.revealed.includes(tile)) {
        return {
          status: 'active',
          hitMine: false,
          revealed: state.revealed,
          multiplier: engine.minesMultiplier(state.minesCount, state.revealed.length),
          nextMultiplier: engine.minesMultiplier(state.minesCount, state.revealed.length + 1),
        };
      }

      if (state.mines.includes(tile)) {
        state.explodedTile = tile;
        db.prepare(
          `UPDATE game_sessions SET status = 'lost', payout_cents = 0, multiplier = 0, state_json = ?, updated_at = ? WHERE id = ?`
        ).run(JSON.stringify(state), config.nowISO(), session.id);

        recordBetRow(db, {
          userId: req.user.id,
          gameType: 'mines',
          currency: session.currency,
          stakeCents: session.stake_cents,
          payoutCents: 0,
          multiplier: 0,
          result: 'lost',
          seedHash: session.server_seed_hash,
          clientSeed: session.client_seed,
          nonce: session.nonce,
          details: { minesCount: state.minesCount, revealed: state.revealed, explodedTile: tile, mines: state.mines },
        });
        return {
          status: 'lost',
          hitMine: true,
          explodedTile: tile,
          mines: state.mines,
          revealed: state.revealed,
          payout: 0,
          multiplier: 0,
          balance: config.centsToUnits(getBalance(req.user.id, session.currency, db)),
        };
      }

      state.revealed.push(tile);
      const safeTotal = 25 - state.minesCount;
      if (state.revealed.length >= safeTotal) {
        return { hitMine: false, ...cashoutMinesSession(db, session, state) };
      }

      const mult = engine.minesMultiplier(state.minesCount, state.revealed.length);
      const nextMult = engine.minesMultiplier(state.minesCount, state.revealed.length + 1);
      db.prepare('UPDATE game_sessions SET state_json = ?, multiplier = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(state),
        mult,
        config.nowISO(),
        session.id
      );

      return {
        status: 'active',
        hitMine: false,
        tile,
        revealed: state.revealed,
        multiplier: mult,
        nextMultiplier: nextMult,
        potentialPayout: config.centsToUnits(Math.round(session.stake_cents * mult)),
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: err.message, message: 'Partida nao encontrada ou finalizada.' });
    console.error('[games/mines/reveal]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.post('/games/mines/cashout', authenticate, (req, res) => {
  const sessionId = String(req.body?.sessionId || '');
  if (!sessionId) return res.status(400).json({ error: 'session_obrigatoria' });

  try {
    const out = withTransaction((db) => {
      const session = db
        .prepare("SELECT * FROM game_sessions WHERE id = ? AND user_id = ? AND game_type = 'mines'")
        .get(sessionId, req.user.id);
      if (!session || session.status !== 'active') {
        throw Object.assign(new Error('sessao_nao_ativa'), { status: 404 });
      }
      const state = JSON.parse(session.state_json);
      if (state.revealed.length === 0) {
        throw Object.assign(new Error('revele_ao_menos_uma'), { status: 400 });
      }
      return cashoutMinesSession(db, session, state);
    });
    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: err.message, message: 'Partida nao encontrada.' });
    if (err.status === 400) return res.status(400).json({ error: err.message, message: 'Revele pelo menos uma esmeralda antes de sacar.' });
    console.error('[games/mines/cashout]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// 4. ORBIA DICE
// ---------------------------------------------------------------------------
router.post('/games/dice/roll', authenticate, (req, res) => {
  const check = validateStakeAndCurrency(req.body, req.user.preferred_currency);
  if (check.error) return res.status(400).json(check);

  const target = Number(req.body?.target ?? 50);
  const condition = req.body?.condition === 'over' ? 'over' : 'under';
  if (!Number.isFinite(target) || target < 2 || target > 98) {
    return res.status(400).json({ error: 'target_invalido', message: 'O alvo deve estar entre 2 e 98.' });
  }

  try {
    const out = withTransaction((db) => {
      const bal = getBalance(req.user.id, check.currency, db);
      if (bal < check.stakeCents) {
        throw Object.assign(new Error('saldo_insuficiente'), { status: 400 });
      }
      const seed = fairness.nextSeedNonce(db, req.user.id);
      const outcome = engine.computeDiceRoll(seed.serverSeed, seed.clientSeed, seed.nonce, target, condition);
      const payoutCents = outcome.won ? Math.round(check.stakeCents * outcome.multiplier) : 0;
      const afterBet = bal - check.stakeCents;

      recordTransaction(
        req.user.id,
        {
          currency: check.currency,
          type: 'bet',
          amountCents: -check.stakeCents,
          balanceAfterCents: afterBet,
          reference: `dice-${seed.nonce}-${Date.now()}`,
          description: `Aposta Orbia Dice (${condition === 'under' ? '<' : '>'} ${target})`,
        },
        db
      );
      addVipXp(req.user.id, check.stakeCents, check.currency, db);
      decrementBonusWagering(req.user.id, check.stakeCents, db);

      let finalBalance = afterBet;
      if (outcome.won) {
        finalBalance = afterBet + payoutCents;
        recordTransaction(
          req.user.id,
          {
            currency: check.currency,
            type: 'win',
            amountCents: payoutCents,
            balanceAfterCents: finalBalance,
            reference: `dice-win-${seed.nonce}-${Date.now()}`,
            description: `Ganho Orbia Dice (${outcome.multiplier.toFixed(2)}×)`,
          },
          db
        );
      }

      const betRes = recordBetRow(db, {
        userId: req.user.id,
        gameType: 'dice',
        currency: check.currency,
        stakeCents: check.stakeCents,
        payoutCents,
        multiplier: outcome.multiplier,
        result: outcome.won ? 'won' : 'lost',
        seedHash: seed.serverSeedHash,
        clientSeed: seed.clientSeed,
        nonce: seed.nonce,
        details: outcome,
      });

      return {
        betId: Number(betRes.lastInsertRowid),
        currency: check.currency,
        stake: config.centsToUnits(check.stakeCents),
        payout: config.centsToUnits(payoutCents),
        result: outcome.won ? 'won' : 'lost',
        ...outcome,
        balance: config.centsToUnits(finalBalance),
        fairness: { serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce },
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, message: 'Saldo insuficiente nesta moeda.' });
    console.error('[games/dice/roll]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// 5. ORBIA PLINKO
// ---------------------------------------------------------------------------
router.post('/games/plinko/drop', authenticate, (req, res) => {
  const check = validateStakeAndCurrency(req.body, req.user.preferred_currency);
  if (check.error) return res.status(400).json(check);

  const rows = Number.parseInt(req.body?.rows || '12', 10);
  const risk = String(req.body?.risk || 'medium');

  try {
    const out = withTransaction((db) => {
      const bal = getBalance(req.user.id, check.currency, db);
      if (bal < check.stakeCents) {
        throw Object.assign(new Error('saldo_insuficiente'), { status: 400 });
      }
      const seed = fairness.nextSeedNonce(db, req.user.id);
      const outcome = engine.computePlinkoDrop(seed.serverSeed, seed.clientSeed, seed.nonce, rows, risk);
      const payoutCents = Math.round(check.stakeCents * outcome.multiplier);
      const won = payoutCents >= check.stakeCents;
      const afterBet = bal - check.stakeCents;

      recordTransaction(
        req.user.id,
        {
          currency: check.currency,
          type: 'bet',
          amountCents: -check.stakeCents,
          balanceAfterCents: afterBet,
          reference: `plinko-${seed.nonce}-${Date.now()}`,
          description: `Aposta Orbia Plinko (${outcome.rows} linhas · ${outcome.risk})`,
        },
        db
      );
      addVipXp(req.user.id, check.stakeCents, check.currency, db);
      decrementBonusWagering(req.user.id, check.stakeCents, db);

      let finalBalance = afterBet;
      if (payoutCents > 0) {
        finalBalance = afterBet + payoutCents;
        recordTransaction(
          req.user.id,
          {
            currency: check.currency,
            type: 'win',
            amountCents: payoutCents,
            balanceAfterCents: finalBalance,
            reference: `plinko-win-${seed.nonce}-${Date.now()}`,
            description: `Retorno Orbia Plinko (${outcome.multiplier}×)`,
          },
          db
        );
      }

      const betRes = recordBetRow(db, {
        userId: req.user.id,
        gameType: 'plinko',
        currency: check.currency,
        stakeCents: check.stakeCents,
        payoutCents,
        multiplier: outcome.multiplier,
        result: won ? 'won' : 'lost',
        seedHash: seed.serverSeedHash,
        clientSeed: seed.clientSeed,
        nonce: seed.nonce,
        details: { rows: outcome.rows, risk: outcome.risk, bucketIndex: outcome.bucketIndex, path: outcome.path },
      });

      return {
        betId: Number(betRes.lastInsertRowid),
        currency: check.currency,
        stake: config.centsToUnits(check.stakeCents),
        payout: config.centsToUnits(payoutCents),
        result: won ? 'won' : 'lost',
        ...outcome,
        balance: config.centsToUnits(finalBalance),
        fairness: { serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce },
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, message: 'Saldo insuficiente nesta moeda.' });
    console.error('[games/plinko/drop]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// 6. ROULETTE (European)
// ---------------------------------------------------------------------------
router.post('/games/roulette/spin', authenticate, (req, res) => {
  const check = validateStakeAndCurrency(req.body, req.user.preferred_currency);
  if (check.error) return res.status(400).json(check);

  const betType = String(req.body?.betType || 'red');
  const betValue = req.body?.betValue;

  try {
    const out = withTransaction((db) => {
      const bal = getBalance(req.user.id, check.currency, db);
      if (bal < check.stakeCents) {
        throw Object.assign(new Error('saldo_insuficiente'), { status: 400 });
      }
      const seed = fairness.nextSeedNonce(db, req.user.id);
      const outcome = engine.computeRouletteSpin(seed.serverSeed, seed.clientSeed, seed.nonce, betType, betValue);
      const payoutCents = outcome.won ? Math.round(check.stakeCents * outcome.multiplier) : 0;
      const afterBet = bal - check.stakeCents;

      recordTransaction(
        req.user.id,
        {
          currency: check.currency,
          type: 'bet',
          amountCents: -check.stakeCents,
          balanceAfterCents: afterBet,
          reference: `roulette-${seed.nonce}-${Date.now()}`,
          description: `Aposta Roleta (${betType}${outcome.betValue !== null ? ' #' + outcome.betValue : ''})`,
        },
        db
      );
      addVipXp(req.user.id, check.stakeCents, check.currency, db);
      decrementBonusWagering(req.user.id, check.stakeCents, db);

      let finalBalance = afterBet;
      if (outcome.won) {
        finalBalance = afterBet + payoutCents;
        recordTransaction(
          req.user.id,
          {
            currency: check.currency,
            type: 'win',
            amountCents: payoutCents,
            balanceAfterCents: finalBalance,
            reference: `roulette-win-${seed.nonce}-${Date.now()}`,
            description: `Ganho Roleta (#${outcome.number} · ${outcome.multiplier}×)`,
          },
          db
        );
      }

      const betRes = recordBetRow(db, {
        userId: req.user.id,
        gameType: 'roulette',
        currency: check.currency,
        stakeCents: check.stakeCents,
        payoutCents,
        multiplier: outcome.multiplier,
        result: outcome.won ? 'won' : 'lost',
        seedHash: seed.serverSeedHash,
        clientSeed: seed.clientSeed,
        nonce: seed.nonce,
        details: outcome,
      });

      return {
        betId: Number(betRes.lastInsertRowid),
        currency: check.currency,
        stake: config.centsToUnits(check.stakeCents),
        payout: config.centsToUnits(payoutCents),
        result: outcome.won ? 'won' : 'lost',
        ...outcome,
        balance: config.centsToUnits(finalBalance),
        fairness: { serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce },
      };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, message: 'Saldo insuficiente nesta moeda.' });
    if (err.message === 'numero_roleta_invalido' || err.message === 'tipo_aposta_roleta_invalido') {
      return res.status(400).json({ error: err.message, message: 'Aposta de roleta invalida.' });
    }
    console.error('[games/roulette/spin]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// Bet History (user)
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
// Provably Fair Endpoints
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
    const out = withTransaction((db) => fairness.rotateSeed(db, req.user.id, req.body?.nextClientSeed));
    res.json({ ok: true, ...out });
  } catch (err) {
    console.error('[fairness/rotate]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

router.post('/fairness/verify', (req, res) => {
  try {
    const { gameType, serverSeed, clientSeed, nonce, params } = req.body || {};
    if (!gameType || !serverSeed || !clientSeed || nonce === undefined) {
      return res.status(400).json({ error: 'campos_obrigatorios', message: 'Informe gameType, serverSeed, clientSeed e nonce.' });
    }
    const result = engine.verifyOutcome({ gameType, serverSeed, clientSeed, nonce, params });
    res.json({
      ok: true,
      serverSeedHash: fairness.sha256(serverSeed),
      result,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'verificacao_invalida', message: 'Parametros invalidos para verificacao.' });
  }
});

module.exports = router;
