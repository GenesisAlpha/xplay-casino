'use strict';

const crypto = require('crypto');
const config = require('./config');

function generateServerSeed() {
  return crypto.randomBytes(32).toString('hex');
}

function generateClientSeed() {
  return `orbia-${crypto.randomBytes(8).toString('hex')}`;
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

/**
 * Deterministic float in [0, 1) using HMAC-SHA256(serverSeed, clientSeed:nonce:cursor)
 * Uses top 52 bits for uniform double precision.
 */
function hmacFloat(serverSeed, clientSeed, nonce, cursor = 0) {
  const digest = crypto
    .createHmac('sha256', String(serverSeed))
    .update(`${clientSeed}:${nonce}:${cursor}`)
    .digest();
  // Read 4 bytes (32 bits) + 2 bytes (16 bits) -> 48 bits safe integer
  const high = digest.readUInt32BE(0);
  const low = digest.readUInt16BE(4);
  const val = high * 65536 + low; // 0 .. 2^48 - 1
  return val / 281474976710656;   // 2^48
}

function getOrCreateActiveSeed(db, userId) {
  let row = db
    .prepare(
      `SELECT id, user_id, server_seed, server_seed_hash, client_seed, nonce, active, created_at, revealed_at
       FROM fairness_seeds
       WHERE user_id = ? AND active = 1
       ORDER BY id DESC LIMIT 1`
    )
    .get(userId);
  if (!row) {
    const serverSeed = generateServerSeed();
    const serverSeedHash = sha256(serverSeed);
    const clientSeed = generateClientSeed();
    const now = config.nowISO();
    const res = db
      .prepare(
        `INSERT INTO fairness_seeds (user_id, server_seed, server_seed_hash, client_seed, nonce, active, created_at)
         VALUES (?, ?, ?, ?, 0, 1, ?)`
      )
      .run(userId, serverSeed, serverSeedHash, clientSeed, now);
    row = {
      id: Number(res.lastInsertRowid),
      user_id: userId,
      server_seed: serverSeed,
      server_seed_hash: serverSeedHash,
      client_seed: clientSeed,
      nonce: 0,
      active: 1,
      created_at: now,
      revealed_at: null,
    };
  }
  return row;
}

function nextSeedNonce(db, userId) {
  const seed = getOrCreateActiveSeed(db, userId);
  const nonce = Number(seed.nonce) + 1;
  db.prepare('UPDATE fairness_seeds SET nonce = ? WHERE id = ?').run(nonce, seed.id);
  return {
    seedId: seed.id,
    serverSeed: seed.server_seed,
    serverSeedHash: seed.server_seed_hash,
    clientSeed: seed.client_seed,
    nonce,
  };
}

function updateClientSeed(db, userId, newClientSeed) {
  const cleaned = String(newClientSeed || '').trim().slice(0, 64);
  if (!cleaned || cleaned.length < 3) {
    throw new Error('client_seed_invalida');
  }
  const seed = getOrCreateActiveSeed(db, userId);
  db.prepare('UPDATE fairness_seeds SET client_seed = ? WHERE id = ?').run(cleaned, seed.id);
  return getOrCreateActiveSeed(db, userId);
}

function rotateSeed(db, userId, nextClientSeed) {
  const oldSeed = getOrCreateActiveSeed(db, userId);
  const now = config.nowISO();
  db.prepare('UPDATE fairness_seeds SET active = 0, revealed_at = ? WHERE id = ?').run(now, oldSeed.id);

  const serverSeed = generateServerSeed();
  const serverSeedHash = sha256(serverSeed);
  const clientSeed =
    nextClientSeed && String(nextClientSeed).trim().length >= 3
      ? String(nextClientSeed).trim().slice(0, 64)
      : oldSeed.client_seed;
  db.prepare(
    `INSERT INTO fairness_seeds (user_id, server_seed, server_seed_hash, client_seed, nonce, active, created_at)
     VALUES (?, ?, ?, ?, 0, 1, ?)`
  ).run(userId, serverSeed, serverSeedHash, clientSeed, now);

  const active = getOrCreateActiveSeed(db, userId);
  return {
    revealed: {
      serverSeed: oldSeed.server_seed,
      serverSeedHash: oldSeed.server_seed_hash,
      clientSeed: oldSeed.client_seed,
      nonceCount: oldSeed.nonce,
      revealedAt: now,
    },
    active: {
      serverSeedHash: active.server_seed_hash,
      clientSeed: active.client_seed,
      nonce: active.nonce,
      createdAt: active.created_at,
    },
  };
}

function getPublicSeedInfo(db, userId) {
  const active = getOrCreateActiveSeed(db, userId);
  const history = db
    .prepare(
      `SELECT server_seed, server_seed_hash, client_seed, nonce, created_at, revealed_at
       FROM fairness_seeds
       WHERE user_id = ? AND active = 0
       ORDER BY id DESC LIMIT 10`
    )
    .all(userId);
  return {
    active: {
      serverSeedHash: active.server_seed_hash,
      clientSeed: active.client_seed,
      nonce: active.nonce,
      createdAt: active.created_at,
    },
    history: history.map((h) => ({
      serverSeed: h.server_seed,
      serverSeedHash: h.server_seed_hash,
      clientSeed: h.client_seed,
      nonceCount: h.nonce,
      createdAt: h.created_at,
      revealedAt: h.revealed_at,
    })),
  };
}

module.exports = {
  generateServerSeed,
  generateClientSeed,
  sha256,
  hmacFloat,
  getOrCreateActiveSeed,
  nextSeedNonce,
  updateClientSeed,
  rotateSeed,
  getPublicSeedInfo,
};
