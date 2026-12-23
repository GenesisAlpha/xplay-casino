'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

let dbInstance = null;

function hashPasswordSync(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function openDb(dbPath = config.DB_PATH) {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');
  dbInstance = db;
  initSchema(db);
  return db;
}

function getDb() {
  if (!dbInstance) return openDb();
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch (_) {
      /* ignore */
    }
    dbInstance = null;
  }
}

function hasColumn(db, table, column) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  return cols.some((c) => c.name === column);
}

function addColumnIfMissing(db, table, column, definitionSql) {
  if (!hasColumn(db, table, column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definitionSql}`);
  }
}

function withTransaction(fn, db = getDb()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {
      /* ignore */
    }
    throw err;
  }
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      preferred_currency TEXT NOT NULL DEFAULT 'BRL',
      vip_xp INTEGER NOT NULL DEFAULT 0,
      welcome_bonus_claimed INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      currency TEXT NOT NULL DEFAULT 'EUR',
      type TEXT NOT NULL CHECK(type IN ('deposit','withdraw','bet','win','bonus','refund')),
      amount_cents INTEGER NOT NULL,
      balance_after_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      reference TEXT,
      description TEXT,
      metadata TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS bets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_type TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      stake_cents INTEGER NOT NULL,
      payout_cents INTEGER NOT NULL DEFAULT 0,
      multiplier REAL NOT NULL DEFAULT 0,
      result TEXT NOT NULL CHECK(result IN ('won','lost')),
      server_seed_hash TEXT,
      client_seed TEXT,
      nonce INTEGER,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('deposit','withdraw')),
      direction TEXT,
      currency TEXT NOT NULL DEFAULT 'EUR',
      amount_cents INTEGER NOT NULL,
      provider TEXT NOT NULL DEFAULT 'demo',
      fallback_from TEXT,
      external_reference TEXT,
      checkout_url TEXT,
      pix_code TEXT,
      metadata_json TEXT,
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('pending','completed','rejected','refunded')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY
    );

    CREATE TABLE IF NOT EXISTS fairness_seeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_seed TEXT NOT NULL,
      server_seed_hash TEXT NOT NULL,
      client_seed TEXT NOT NULL,
      nonce INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      revealed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_fairness_user_active ON fairness_seeds(user_id, active);

    CREATE TABLE IF NOT EXISTS game_sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_type TEXT NOT NULL,
      currency TEXT NOT NULL,
      stake_cents INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('active','won','lost','cashed_out')),
      state_json TEXT NOT NULL,
      server_seed TEXT NOT NULL,
      server_seed_hash TEXT NOT NULL,
      client_seed TEXT NOT NULL,
      nonce INTEGER NOT NULL,
      payout_cents INTEGER NOT NULL DEFAULT 0,
      multiplier REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_game_status ON game_sessions(user_id, game_type, status);

    CREATE TABLE IF NOT EXISTS bonus_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bonus_code TEXT NOT NULL,
      currency TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, bonus_code)
    );

    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      event_id TEXT NOT NULL UNIQUE,
      payload_json TEXT,
      processed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS slot_rounds (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_slug TEXT NOT NULL,
      currency TEXT NOT NULL,
      bet_cents INTEGER NOT NULL,
      win_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('held','delivered','settled')),
      round_json TEXT NOT NULL,
      server_seed_hash TEXT,
      client_seed TEXT,
      nonce INTEGER,
      created_at TEXT NOT NULL,
      delivered_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_slot_rounds_user_game_status ON slot_rounds(user_id, game_slug, status);

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id, used, created_at DESC);

    CREATE TABLE IF NOT EXISTS affiliate_commissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      referrer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referred_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('cpa','revshare')),
      currency TEXT NOT NULL DEFAULT 'BRL',
      amount_cents INTEGER NOT NULL,
      reference TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','claimed')),
      created_at TEXT NOT NULL,
      claimed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_aff_comm_referrer ON affiliate_commissions(referrer_id, status);

    CREATE TABLE IF NOT EXISTS daily_wheel_spins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      prize_label TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'BRL',
      amount_cents INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_wheel_spins_user ON daily_wheel_spins(user_id, created_at DESC);
  `);

  // Idempotent column migrations for existing v1/v2/v3/v4 databases
  addColumnIfMissing(db, 'users', 'preferred_currency', "TEXT NOT NULL DEFAULT 'BRL'");
  addColumnIfMissing(db, 'users', 'vip_xp', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'welcome_bonus_claimed', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'status', "TEXT NOT NULL DEFAULT 'active'");
  addColumnIfMissing(db, 'users', 'full_name', 'TEXT');
  addColumnIfMissing(db, 'users', 'cpf', 'TEXT');
  addColumnIfMissing(db, 'users', 'bonus_wagering_remaining_cents', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'address', 'TEXT');
  addColumnIfMissing(db, 'users', 'whatsapp', 'TEXT');
  addColumnIfMissing(db, 'users', 'referral_code', 'TEXT');
  addColumnIfMissing(db, 'users', 'referred_by', 'INTEGER');
  addColumnIfMissing(db, 'users', 'signup_ip_hash', 'TEXT');
  addColumnIfMissing(db, 'users', 'last_wheel_spin_at', 'TEXT');
  addColumnIfMissing(db, 'users', 'is_guest', 'INTEGER NOT NULL DEFAULT 0');

  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code) WHERE referral_code IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users(referred_by)');

  addColumnIfMissing(db, 'transactions', 'currency', "TEXT NOT NULL DEFAULT 'EUR'");
  addColumnIfMissing(db, 'transactions', 'metadata', 'TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_user_curr ON transactions(user_id, currency, status)');

  addColumnIfMissing(db, 'bets', 'currency', "TEXT NOT NULL DEFAULT 'EUR'");
  addColumnIfMissing(db, 'bets', 'multiplier', 'REAL NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'bets', 'server_seed_hash', 'TEXT');
  addColumnIfMissing(db, 'bets', 'client_seed', 'TEXT');
  addColumnIfMissing(db, 'bets', 'nonce', 'INTEGER');
  addColumnIfMissing(db, 'bets', 'details_json', 'TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_bets_created ON bets(created_at DESC)');

  addColumnIfMissing(db, 'payments', 'direction', 'TEXT');
  addColumnIfMissing(db, 'payments', 'currency', "TEXT NOT NULL DEFAULT 'EUR'");
  addColumnIfMissing(db, 'payments', 'fallback_from', 'TEXT');
  addColumnIfMissing(db, 'payments', 'checkout_url', 'TEXT');
  addColumnIfMissing(db, 'payments', 'pix_code', 'TEXT');
  addColumnIfMissing(db, 'payments', 'metadata_json', 'TEXT');

  // Backfill direction for legacy rows
  db.exec("UPDATE payments SET direction = type WHERE direction IS NULL");

  // Unique partial index for idempotent provider references
  try {
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_provider_ref ON payments(provider, external_reference) WHERE external_reference IS NOT NULL'
    );
  } catch (err) {
    console.warn('[db] aviso ao criar idx_payments_provider_ref:', err.message);
  }

  // Record migration markers
  db.prepare("INSERT OR IGNORE INTO schema_migrations(name) VALUES ('orbia-v2-multicurrency')").run();
  db.prepare("INSERT OR IGNORE INTO schema_migrations(name) VALUES ('orbia-v3-slot-rgs')").run();
  db.prepare("INSERT OR IGNORE INTO schema_migrations(name) VALUES ('orbia-v4-credits-pixgo-resend')").run();
  db.prepare("INSERT OR IGNORE INTO schema_migrations(name) VALUES ('orbia-v5-xplay-growth-kyc')").run();
  db.prepare("INSERT OR IGNORE INTO schema_migrations(name) VALUES ('orbia-v7-quick-auth')").run();

  // Backfill referral codes for existing users
  const missingRefs = db.prepare('SELECT id FROM users WHERE referral_code IS NULL').all();
  for (const row of missingRefs) {
    const code = generateReferralCode(db);
    db.prepare('UPDATE users SET referral_code = ? WHERE id = ?').run(code, row.id);
  }

  // Seed initial accounts only if the database is completely empty
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (count.n === 0) {
    const adminPass =
      config.ADMIN_INIT_PASSWORD ||
      (config.IS_PROD ? crypto.randomBytes(18).toString('base64url') : 'admin123');
    const demoPass = config.IS_PROD ? crypto.randomBytes(18).toString('base64url') : 'demo123';

    withTransaction((txDb) => {
      const insertUser = txDb.prepare(
        `INSERT INTO users (username, email, password_hash, role, preferred_currency, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const adminRes = insertUser.run(
        'admin',
        'admin@orbia.live',
        hashPasswordSync(adminPass),
        'admin',
        'BRL',
        config.nowISO()
      );
      recordTransaction(
        adminRes.lastInsertRowid,
        {
          currency: 'BRL',
          type: 'deposit',
          amountCents: 500000,
          balanceAfterCents: 500000,
          reference: 'seed-admin-brl',
          description: 'Saldo inicial admin (BRL)',
        },
        txDb
      );
      recordTransaction(
        adminRes.lastInsertRowid,
        {
          currency: 'EUR',
          type: 'deposit',
          amountCents: 100000,
          balanceAfterCents: 100000,
          reference: 'seed-admin-eur',
          description: 'Saldo inicial admin (EUR)',
        },
        txDb
      );

      const demoRes = insertUser.run(
        'demo',
        'demo@orbia.live',
        hashPasswordSync(demoPass),
        'user',
        'BRL',
        config.nowISO()
      );
      recordTransaction(
        demoRes.lastInsertRowid,
        {
          currency: 'BRL',
          type: 'deposit',
          amountCents: 25000,
          balanceAfterCents: 25000,
          reference: 'seed-demo-brl',
          description: 'Saldo inicial demo (BRL)',
        },
        txDb
      );
      recordTransaction(
        demoRes.lastInsertRowid,
        {
          currency: 'EUR',
          type: 'deposit',
          amountCents: 5000,
          balanceAfterCents: 5000,
          reference: 'seed-demo-eur',
          description: 'Saldo inicial demo (EUR)',
        },
        txDb
      );
    }, db);

    if (config.IS_PROD) {
      console.log('[seed] utilizadores iniciais admin/demo criados (configure ADMIN_INIT_PASSWORD para definir senha conhecida).');
    } else {
      console.log('[seed] utilizadores criados: admin (admin123) e demo (demo123)');
    }
  }
}

function getBalance(userId, currency = 'BRL', db = getDb()) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS balance_cents
       FROM transactions
       WHERE user_id = ? AND currency = ? AND status = 'completed'`
    )
    .get(userId, curr);
  return Number(row ? row.balance_cents : 0);
}

function getAllBalances(userId, db = getDb()) {
  const rows = db
    .prepare(
      `SELECT currency, COALESCE(SUM(amount_cents), 0) AS balance_cents
       FROM transactions
       WHERE user_id = ? AND status = 'completed'
       GROUP BY currency`
    )
    .all(userId);
  const map = { BRL: 0, EUR: 0 };
  for (const r of rows) {
    if (config.SUPPORTED_CURRENCIES.includes(r.currency)) {
      map[r.currency] = Number(r.balance_cents);
    }
  }
  return map;
}

function recordTransaction(
  userId,
  {
    currency = 'BRL',
    type,
    amountCents,
    balanceAfterCents,
    reference = null,
    description = null,
    status = 'completed',
    metadata = null,
  },
  db = getDb()
) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const metaJson = metadata ? (typeof metadata === 'string' ? metadata : JSON.stringify(metadata)) : null;
  return db
    .prepare(
      `INSERT INTO transactions
         (user_id, currency, type, amount_cents, balance_after_cents, status, reference, description, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      curr,
      type,
      amountCents,
      balanceAfterCents,
      status,
      reference,
      description,
      metaJson,
      config.nowISO()
    );
}

function generateReferralCode(db = getDb()) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let suffix = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) suffix += alphabet[bytes[i] % alphabet.length];
    const code = `XP${suffix}`;
    const exists = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(code);
    if (!exists) return code;
  }
  return `XP${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

function getUserRealDepositedCents(userId, currency = 'BRL', db = getDb()) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total_cents
       FROM transactions
       WHERE user_id = ? AND currency = ? AND type = 'deposit' AND status = 'completed'`
    )
    .get(userId, curr);
  return Number(row ? row.total_cents : 0);
}

function getUserWeeklyRealNetLossCents(userId, currency = 'BRL', sinceIso, db = getDb()) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const depRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS deps
       FROM transactions
       WHERE user_id = ? AND currency = ? AND type = 'deposit' AND status = 'completed' AND created_at >= ?`
    )
    .get(userId, curr, sinceIso);
  const betRow = db
    .prepare(
      `SELECT COALESCE(SUM(stake_cents), 0) AS wagered, COALESCE(SUM(payout_cents), 0) AS payout
       FROM bets
       WHERE user_id = ? AND currency = ? AND created_at >= ?`
    )
    .get(userId, curr, sinceIso);
  const realDeps = Number(depRow?.deps || 0);
  const netLoss = Number(betRow?.wagered || 0) - Number(betRow?.payout || 0);
  if (realDeps <= 0 || netLoss <= 0) return 0;
  return Math.min(realDeps, netLoss);
}

function addVipXp(userId, stakeCents, currency = 'BRL', db = getDb()) {
  const cfg = config.CURRENCY_CONFIG[config.normalizeCurrency(currency, 'BRL')];
  const eurEquivCents = Math.max(1, Math.round(stakeCents * cfg.eurRate));
  const xpGain = Math.max(1, Math.floor(eurEquivCents / 10)); // 10 XP per €1 wagered
  db.prepare('UPDATE users SET vip_xp = vip_xp + ? WHERE id = ?').run(xpGain, userId);
  return xpGain;
}

function decrementBonusWagering(userId, stakeCents, db = getDb()) {
  if (!Number.isFinite(stakeCents) || stakeCents <= 0) return;
  db.prepare(
    'UPDATE users SET bonus_wagering_remaining_cents = MAX(0, bonus_wagering_remaining_cents - ?) WHERE id = ?'
  ).run(Math.round(stakeCents), userId);
}

function getVipTier(xp = 0) {
  const tiers = [
    { name: 'Bronze', minXp: 0, cashbackPct: 2, color: '#cd7f32' },
    { name: 'Prata', minXp: 500, cashbackPct: 4, color: '#cbd5e1' },
    { name: 'Ouro', minXp: 2500, cashbackPct: 6, color: '#fbbf24' },
    { name: 'Platina', minXp: 10000, cashbackPct: 8, color: '#38bdf8' },
    { name: 'Diamante', minXp: 40000, cashbackPct: 12, color: '#a78bfa' },
  ];
  let current = tiers[0];
  let next = tiers[1];
  for (let i = 0; i < tiers.length; i++) {
    if (xp >= tiers[i].minXp) {
      current = tiers[i];
      next = tiers[i + 1] || null;
    }
  }
  const progressPct = next
    ? Math.min(100, Math.round(((xp - current.minXp) / (next.minXp - current.minXp)) * 100))
    : 100;
  return { ...current, xp, nextTier: next ? next.name : null, nextXp: next ? next.minXp : null, progressPct };
}

module.exports = {
  openDb,
  getDb,
  closeDb,
  withTransaction,
  getBalance,
  getAllBalances,
  recordTransaction,
  addVipXp,
  decrementBonusWagering,
  generateReferralCode,
  getUserRealDepositedCents,
  getUserWeeklyRealNetLossCents,
  getVipTier,
  hasColumn,
};
