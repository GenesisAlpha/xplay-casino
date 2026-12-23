'use strict';

const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const { getDb, withTransaction, getBalance, recordTransaction, addVipXp, decrementBonusWagering, getUserRealDepositedCents } = require('../db');
const { authenticate } = require('../auth');
const fairness = require('../fairness');
const { getSlotMeta, listSlots, loadSlotEngine } = require('../slots/catalog');

const router = express.Router();

function formatPending(row) {
  if (!row) return null;
  return {
    roundId: row.id,
    play: 'base',
    betCents: Number(row.bet_cents),
    costCents: Number(row.bet_cents),
    winCents: Number(row.win_cents),
    round: JSON.parse(row.round_json),
  };
}

function roundHasBonus(round) {
  if (!round || typeof round !== 'object') return false;
  if (round.bonus) return true;
  if (Array.isArray(round.falls) && round.falls.some((f) => Boolean(f && f.bonus))) return true;
  return false;
}

// Public slot catalog (12 studio slots)
router.get('/slots', (_req, res) => {
  res.json({ slots: listSlots() });
});

// ---------------------------------------------------------------------------
// RGS protocol used by Z1000k/open-source-slots under /play/<slug>/
// ---------------------------------------------------------------------------
router.get('/game/session', authenticate, (req, res) => {
  const slug = String(req.query.game || '').trim();
  const meta = getSlotMeta(slug);
  if (!meta) {
    return res.status(404).json({ error: 'Jogo nao encontrado.' });
  }
  const db = getDb();
  const balanceCents = getBalance(req.user.id, req.user.preferred_currency, db);
  const heldRow = db
    .prepare(
      `SELECT * FROM slot_rounds
       WHERE user_id = ? AND game_slug = ? AND status = 'held'
       ORDER BY created_at ASC LIMIT 1`
    )
    .get(req.user.id, slug);
  res.json({
    balanceCents,
    currency: req.user.preferred_currency,
    pending: formatPending(heldRow),
  });
});

router.post('/game/spin', authenticate, (req, res) => {
  const slug = String(req.body?.game || '').trim();
  const key = String(req.body?.key || '').trim();
  const betCents = Number(req.body?.betCents);
  const meta = getSlotMeta(slug);

  if (!meta) return res.status(404).json({ ok: false, error: 'Jogo nao encontrado.' });
  if (!key || key.length < 4 || key.length > 128) {
    return res.status(400).json({ ok: false, error: 'Ticket de rodada invalido.' });
  }
  if (!Number.isInteger(betCents) || betCents < 10 || betCents > 10000) {
    return res.status(400).json({ ok: false, error: 'Valor de aposta fora do limite permitido (0.10 - 100.00).' });
  }

  let engine = null;
  try {
    engine = loadSlotEngine(slug);
  } catch (err) {
    console.error('[slot/load]', slug, err);
    return res.status(503).json({ ok: false, error: 'Engine do jogo indisponivel.' });
  }
  if (!engine) {
    return res.status(503).json({ ok: false, error: 'Jogo em manutencao no momento.' });
  }

  const currency = req.user.preferred_currency;

  try {
    const out = withTransaction((db) => {
      // 1) Idempotency check (retry returns original round without double charge)
      const prev = db.prepare('SELECT * FROM slot_rounds WHERE idempotency_key = ?').get(key);
      if (prev) {
        if (prev.user_id !== req.user.id || prev.game_slug !== slug) {
          throw Object.assign(new Error('ticket_conflito'), { status: 409, clientMsg: 'Ticket ja utilizado.' });
        }
        return {
          status: 200,
          body: {
            ok: true,
            roundId: prev.id,
            round: JSON.parse(prev.round_json),
            winCents: Number(prev.win_cents),
            costCents: Number(prev.bet_cents),
            balanceCents: getBalance(req.user.id, prev.currency, db),
            held: prev.status === 'held',
            replay: true,
          },
        };
      }

      // 2) Block new spins if a bonus round is still unwatched/held
      const heldRow = db
        .prepare(
          `SELECT * FROM slot_rounds
           WHERE user_id = ? AND game_slug = ? AND status = 'held'
           ORDER BY created_at ASC LIMIT 1`
        )
        .get(req.user.id, slug);
      if (heldRow) {
        return {
          status: 409,
          body: {
            ok: false,
            error: 'Conclua sua rodada de bonus pendente primeiro.',
            balanceCents: getBalance(req.user.id, currency, db),
            pending: formatPending(heldRow),
          },
        };
      }

      // 3) Check balance
      const bal = getBalance(req.user.id, currency, db);
      if (bal < betCents) {
        return {
          status: 400,
          body: {
            ok: false,
            error: 'Saldo insuficiente.',
            balanceCents: bal,
          },
        };
      }

      // 4) Run slot engine deterministically with Provably Fair HMAC RNG
      const seed = fairness.nextSeedNonce(db, req.user.id);
      let cursor = 0;
      const rng = {
        next() {
          const v = fairness.hmacFloat(seed.serverSeed, seed.clientSeed, seed.nonce, cursor);
          cursor += 1;
          return v;
        },
      };
      const round = engine.playRound(rng);
      const mult = Number(round?.totalWin || 0);
      const winCents = Number.isFinite(mult) && mult > 0 ? Math.round(betCents * mult) : 0;
      const held = roundHasBonus(round);
      const roundId = crypto.randomUUID();
      const now = config.nowISO();

      // 5) Debit stake atomically
      const afterBet = bal - betCents;
      recordTransaction(
        req.user.id,
        {
          currency,
          type: 'bet',
          amountCents: -betCents,
          balanceAfterCents: afterBet,
          reference: `slot-${slug}-${roundId}`,
          description: `Aposta ${meta.name}`,
        },
        db
      );
      addVipXp(req.user.id, betCents, currency, db);
      decrementBonusWagering(req.user.id, betCents, db);

      let finalBalance = afterBet;
      if (held) {
        db.prepare(
          `INSERT INTO slot_rounds
             (id, idempotency_key, user_id, game_slug, currency, bet_cents, win_cents, status, round_json, server_seed_hash, client_seed, nonce, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'held', ?, ?, ?, ?, ?)`
        ).run(
          roundId,
          key,
          req.user.id,
          slug,
          currency,
          betCents,
          winCents,
          JSON.stringify(round),
          seed.serverSeedHash,
          seed.clientSeed,
          seed.nonce,
          now
        );
      } else {
        if (winCents > 0) {
          finalBalance = afterBet + winCents;
          recordTransaction(
            req.user.id,
            {
              currency,
              type: 'win',
              amountCents: winCents,
              balanceAfterCents: finalBalance,
              reference: `slot-win-${slug}-${roundId}`,
              description: `Ganho ${meta.name} (${mult.toFixed(2)}×)`,
            },
            db
          );
        }
        db.prepare(
          `INSERT INTO slot_rounds
             (id, idempotency_key, user_id, game_slug, currency, bet_cents, win_cents, status, round_json, server_seed_hash, client_seed, nonce, created_at, delivered_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'settled', ?, ?, ?, ?, ?, ?)`
        ).run(
          roundId,
          key,
          req.user.id,
          slug,
          currency,
          betCents,
          winCents,
          JSON.stringify(round),
          seed.serverSeedHash,
          seed.clientSeed,
          seed.nonce,
          now,
          now
        );
        db.prepare(
          `INSERT INTO bets
             (user_id, game_type, currency, stake_cents, payout_cents, multiplier, result, server_seed_hash, client_seed, nonce, details_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          req.user.id,
          slug,
          currency,
          betCents,
          winCents,
          Number(mult.toFixed(2)),
          winCents > 0 ? 'won' : 'lost',
          seed.serverSeedHash,
          seed.clientSeed,
          seed.nonce,
          JSON.stringify({ roundId, held: false }),
          now
        );

        // Affiliate RevShare (15% of net real-money loss on settled spins)
        if (betCents > winCents) {
          const uRow = db.prepare('SELECT referred_by FROM users WHERE id = ?').get(req.user.id);
          if (uRow && uRow.referred_by && uRow.referred_by !== req.user.id) {
            if (getUserRealDepositedCents(req.user.id, currency, db) > 0) {
              const revCents = Math.floor((betCents - winCents) * 0.15);
              if (revCents > 0) {
                db.prepare(
                  `INSERT OR IGNORE INTO affiliate_commissions
                     (referrer_id, referred_user_id, kind, currency, amount_cents, reference, status, created_at)
                   VALUES (?, ?, 'revshare', ?, ?, ?, 'available', ?)`
                ).run(uRow.referred_by, req.user.id, currency, revCents, `rev-${roundId}`, now);
              }
            }
          }
        }
      }

      return {
        status: 200,
        body: {
          ok: true,
          roundId,
          round,
          winCents,
          costCents: betCents,
          balanceCents: finalBalance,
          held,
        },
      };
    });

    res.status(out.status).json(out.body);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ ok: false, error: err.clientMsg || err.message });
    console.error('[game/spin]', slug, err);
    res.status(500).json({ ok: false, error: 'Erro ao processar giro.' });
  }
});

router.post('/game/deliver', authenticate, (req, res) => {
  const slug = String(req.body?.game || '').trim();
  const roundId = String(req.body?.roundId || '').trim();
  if (!roundId || !getSlotMeta(slug)) {
    return res.status(400).json({ ok: false, error: 'Parametros invalidos.' });
  }
  const meta = getSlotMeta(slug);

  try {
    const out = withTransaction((db) => {
      const row = db
        .prepare('SELECT * FROM slot_rounds WHERE id = ? AND user_id = ? AND game_slug = ?')
        .get(roundId, req.user.id, slug);
      if (!row) {
        throw Object.assign(new Error('rodada_nao_encontrada'), { status: 404 });
      }
      if (row.status !== 'held') {
        return {
          ok: true,
          balanceCents: getBalance(req.user.id, row.currency, db),
          alreadyDelivered: true,
        };
      }

      const now = config.nowISO();
      db.prepare("UPDATE slot_rounds SET status = 'delivered', delivered_at = ? WHERE id = ? AND status = 'held'").run(
        now,
        row.id
      );

      let bal = getBalance(req.user.id, row.currency, db);
      const winCents = Number(row.win_cents || 0);
      const mult = row.bet_cents > 0 ? winCents / row.bet_cents : 0;
      if (winCents > 0) {
        bal += winCents;
        recordTransaction(
          req.user.id,
          {
            currency: row.currency,
            type: 'win',
            amountCents: winCents,
            balanceAfterCents: bal,
            reference: `slot-bonus-${slug}-${row.id}`,
            description: `Ganho bônus ${meta.name} (${mult.toFixed(2)}×)`,
          },
          db
        );
      }

      db.prepare(
        `INSERT INTO bets
           (user_id, game_type, currency, stake_cents, payout_cents, multiplier, result, server_seed_hash, client_seed, nonce, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        req.user.id,
        slug,
        row.currency,
        row.bet_cents,
        winCents,
        Number(mult.toFixed(2)),
        winCents > 0 ? 'won' : 'lost',
        row.server_seed_hash,
        row.client_seed,
        row.nonce,
        JSON.stringify({ roundId: row.id, bonus: true }),
        now
      );

      return { ok: true, balanceCents: bal };
    });

    res.json(out);
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ ok: false, error: 'Rodada nao encontrada.' });
    console.error('[game/deliver]', err);
    res.status(500).json({ ok: false, error: 'Erro ao concluir rodada.' });
  }
});

module.exports = router;
