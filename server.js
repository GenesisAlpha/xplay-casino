/**
 * Portal de apostas - backend Express (single file).
 * Banco: SQLite via node:sqlite (API sincrona DatabaseSync, built-in, sem dependencia nativa).
 * Arquivo do banco: /data/portal.db (montado via volume Docker no caminho /data).
 * Tabelas: users, transactions, bets, payments.
 * Auth: JWT (HS256) assinado com crypto nativo.
 * Wallet: saldo derivado da soma de transacoes (sem tabela wallets separada).
 * Migracao one-time: dados do portal.db legado (ao lado do server.js) sao copiados
 * para /data/portal.db na primeira inicializacao.
 */

const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DB_PATH = process.env.DB_PATH || '/data/portal.db';
const LEGACY_DB_PATH = process.env.LEGACY_DB_PATH || path.join(__dirname, 'portal.db');
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me-em-producao';
const JWT_TTL_SECONDS = 60 * 60 * 24; // 24h

// Garante que o diretorio do banco existe (essencial quando /data e um volume Docker vazio).
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

// ---------------------------------------------------------------------------
// Banco de dados (sincrono) - arquivo persistente em /data/portal.db
// ---------------------------------------------------------------------------
const db = new DatabaseSync(DB_PATH);

function nowISO() {
  return new Date().toISOString();
}

function initDb() {
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('deposit','withdraw','bet','win','bonus','refund')),
      amount_cents INTEGER NOT NULL,
      balance_after_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      reference TEXT,
      description TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS bets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_type TEXT NOT NULL,
      stake_cents INTEGER NOT NULL,
      payout_cents INTEGER NOT NULL DEFAULT 0,
      result TEXT NOT NULL CHECK(result IN ('won','lost')),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('deposit','withdraw')),
      amount_cents INTEGER NOT NULL,
      provider TEXT NOT NULL DEFAULT 'demo',
      external_reference TEXT,
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('pending','completed','rejected','refunded')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY
    );
  `);

  runMigrations();

  // Seed: cria admin e usuario de demonstracao se o banco estiver vazio.
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (count.n === 0) {
    const adminHash = hashPassword('admin123');
    const demoHash = hashPassword('demo123');
    const insertUser = db.prepare(
      'INSERT INTO users (username, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    const adminUser = insertUser.run('admin', 'admin@portal.local', adminHash, 'admin', nowISO());
    recordTransaction(adminUser.lastInsertRowid, 'deposit', 100000, 100000, {
      reference: 'seed-admin', description: 'Saldo inicial de administrador (seed)',
    });
    const demoUser = insertUser.run('demo', 'demo@portal.local', demoHash, 'user', nowISO());
    recordTransaction(demoUser.lastInsertRowid, 'deposit', 5000, 5000, {
      reference: 'seed-demo', description: 'Saldo inicial de demonstracao (seed)',
    });
    console.log('[seed] utilizadores criados: admin/admin123 (admin) e demo/demo123 (user)');
  }
}

// ---------------------------------------------------------------------------
// Migracao one-time do banco legado (portal.db ao lado do server.js)
// ---------------------------------------------------------------------------
function runMigrations() {
  const already = db.prepare("SELECT 1 FROM schema_migrations WHERE name = 'legacy-portal-db'").get();
  if (already) return;

  if (!fs.existsSync(LEGACY_DB_PATH)) {
    db.prepare("INSERT INTO schema_migrations(name) VALUES ('legacy-portal-db')").run();
    console.log(`[migracao] banco legado nao encontrado em ${LEGACY_DB_PATH}; nada a migrar.`);
    return;
  }

  const legacy = new DatabaseSync(LEGACY_DB_PATH);
  let usersN = 0, txsN = 0, betsN = 0;
  try {
    const users = legacy.prepare('SELECT id, username, email, password_hash, role, created_at FROM users').all();
    const insertUser = db.prepare(
      'INSERT OR IGNORE INTO users (id, username, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const u of users) {
      insertUser.run(u.id, u.username, u.email, u.password_hash, u.role, u.created_at);
    }
    usersN = users.length;

    const txs = legacy.prepare('SELECT id, user_id, type, amount_cents, balance_after_cents, status, reference, description, created_at FROM transactions ORDER BY id').all();
    const insertTx = db.prepare(
      'INSERT OR IGNORE INTO transactions (id, user_id, type, amount_cents, balance_after_cents, status, reference, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const t of txs) {
      insertTx.run(t.id, t.user_id, t.type, t.amount_cents, t.balance_after_cents, t.status, t.reference || null, t.description || null, t.created_at);
    }
    txsN = txs.length;

    const bets = legacy.prepare('SELECT id, user_id, game_type, stake_cents, payout_cents, result, created_at FROM bets ORDER BY id').all();
    const insertBet = db.prepare(
      'INSERT OR IGNORE INTO bets (id, user_id, game_type, stake_cents, payout_cents, result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const b of bets) {
      insertBet.run(b.id, b.user_id, b.game_type, b.stake_cents, b.payout_cents, b.result, b.created_at);
    }
    betsN = bets.length;

    // Reconciliacao da antiga tabela wallets: o saldo verdadeiro eh o da carteira.
    // Como as transacoes antigas podem nao incluir o saldo de abertura (seed),
    // insere-se um deposito de abertura igual a (saldo carteira - soma transacoes)
    // para que SUM(transacoes) reproduza exatamente o saldo legado.
    let walletsReconciled = 0;
    try {
      const wallets = legacy.prepare('SELECT user_id, balance_cents FROM wallets').all();
      const netTx = (userId) => db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS s FROM transactions WHERE user_id = ?').get(userId).s;
      const insertMigTx = db.prepare(
        `INSERT INTO transactions (user_id, type, amount_cents, balance_after_cents, status, reference, description, created_at)
         VALUES (?, 'deposit', ?, ?, 'completed', 'migracao-saldo-abertura', 'Saldo de abertura migrado da carteira anterior (wallets)', ?)`
      );
      for (const w of wallets) {
        const opening = w.balance_cents - netTx(w.user_id);
        if (opening !== 0) {
          insertMigTx.run(w.user_id, opening, w.balance_cents, nowISO());
          walletsReconciled++;
        }
      }
    } catch (_) {
      // legado pode nao ter tabela wallets
    }

    db.prepare("INSERT INTO schema_migrations(name) VALUES ('legacy-portal-db')").run();
    console.log(`[migracao] ${usersN} usuarios, ${txsN} transacoes, ${betsN} apostas, ${walletsReconciled} saldos reconciliados de ${LEGACY_DB_PATH}`);
  } finally {
    legacy.close();
  }
}

// ---------------------------------------------------------------------------
// Helpers de carteira (saldo derivado da soma de transacoes concluídas)
// ---------------------------------------------------------------------------
function getWallet(userId) {
  const row = db.prepare(
    'SELECT COALESCE(SUM(amount_cents), 0) AS balance_cents FROM transactions WHERE user_id = ? AND status = ?'
  ).get(userId, 'completed');
  return { balance_cents: row.balance_cents, currency: 'EUR' };
}

function ensureWallet(userId) {
  return getWallet(userId);
}

function recordPayment(userId, type, amountCents, { provider = 'demo', externalReference = null, status = 'completed' } = {}) {
  return db.prepare(
    `INSERT INTO payments (user_id, type, amount_cents, provider, external_reference, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(userId, type, amountCents, provider, externalReference, status, nowISO(), nowISO());
}

function recordTransaction(userId, type, amountCents, balanceAfterCents, { reference, description, status = 'completed' } = {}) {
  return db.prepare(
    `INSERT INTO transactions (user_id, type, amount_cents, balance_after_cents, status, reference, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(userId, type, amountCents, balanceAfterCents, status, reference || null, description || null, nowISO());
}

function adjustBalance(userId, deltaCents, { type, reference, description, provider = 'demo', externalReference = null } = {}) {
  db.exec('BEGIN TRANSACTION');
  try {
    const wallet = getWallet(userId);
    const newBalance = wallet.balance_cents + deltaCents;
    if (newBalance < 0) throw new Error('saldo_insuficiente');
    recordTransaction(userId, type, deltaCents, newBalance, { reference, description });
    recordPayment(userId, type === 'withdraw' ? 'withdraw' : 'deposit', Math.abs(deltaCents), {
      provider, externalReference, status: 'completed',
    });
    db.exec('COMMIT');
    return { balance_cents: newBalance, currency: wallet.currency };
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  }
}

function centsToUnits(cents) {
  return parseFloat((cents / 100).toFixed(2));
}

// ---------------------------------------------------------------------------
// Modelos de LLM locais disponiveis na VPS (preparacao de integracao futura)
// ---------------------------------------------------------------------------
const LOCAL_LLMS = {
  'phi-3.5-mini': { port: 8096, host: 'http://localhost', label: 'Phi-3.5-mini', role: 'sugestao-de-jogo' },
  'qwen2.5-7b':   { port: 8094, host: 'http://localhost', label: 'Qwen2.5-7b',   role: 'detecao-de-fraude' },
  'qwen4-35b':    { port: 8092, host: 'http://localhost', label: 'Qwen4-35b',    role: 'chat-de-suporte' },
};
const LLM_TIMEOUT_MS = 6000;

// ---------------------------------------------------------------------------
// Autenticacao (JWT HS256 com crypto nativo) e senhas (scrypt)
// ---------------------------------------------------------------------------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const check = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(check, 'hex'));
}

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function signJwt(payload) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify({
    ...payload,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + JWT_TTL_SECONDS,
  }));
  const sig = base64url(
    crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token) {
  try {
    const [header, body, sig] = token.split('.');
    if (!header || !body || !sig) return null;
    const expected = base64url(
      crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest()
    );
    if (expected !== sig) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: 'token_necessario', message: 'Informe o token de acesso.' });
  const payload = verifyJwt(match[1]);
  if (!payload) return res.status(401).json({ error: 'token_invalido', message: 'Token invalido ou expirado.' });
  req.user = { id: payload.sub, username: payload.username, role: payload.role };
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'token_necessario' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'acesso_negado', message: 'Apenas administradores.' });
    }
    next();
  };
}

// ---------------------------------------------------------------------------
// Integracao com LLMs locais (preparacao - chama a VPS; fallback se offline)
// ---------------------------------------------------------------------------
const LLM_SYSTEM_PROMPTS = {
  'sugestao-de-jogo': 'Voce e um assistente de um portal de apostas online. Sugira UM jogo adequado ao perfil do usuario com base no saldo e historico informados. Responda em portugues, de forma curta e direta. Nunca garanta ganhos e lembre que apostas envolvem risco.',
  'detecao-de-fraude': 'Voce e um analista de fraude de um portal de apostas. Avalie o evento informado (tipo, valor, usuario, historico rapido) e classifique o risco como baixo/medio/alto, com um motivo curto em portugues. Seja objetivo e evite falsos positivos.',
  'chat-de-suporte': 'Voce e o suporte ao cliente do portal de apostas. Responda em portugues, seja cordial e objetivo. Nao invente saldos nem dados de transacoes; oriente o usuario a consultar sua carteira ou historico no portal.',
};

async function callLocalLLM(model, task, prompt, userContext = {}) {
  const cfg = LOCAL_LLMS[model];
  if (!cfg) {
    return { ok: false, source: 'error', error: `modelo_nao_configurado: ${model}` };
  }

  const systemPrompt = LLM_SYSTEM_PROMPTS[task] || 'Responda em portugues.';
  const url = `${cfg.host}:${cfg.port}/v1/chat/completions`;
  const body = JSON.stringify({
    model: cfg.label,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: prompt },
    ],
    temperature: 0.4,
    max_tokens: 300,
    stream: false,
  });

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!resp.ok) {
      return { ok: false, source: 'local-llm', error: `llm_http_${resp.status}`, model, port: cfg.port };
    }
    const data = await resp.json();
    const text = data.choices?.[0]?.message?.content || '';
    return { ok: true, source: 'local-llm', model, port: cfg.port, text };
  } catch (err) {
    return { ok: false, source: 'fallback', error: err.code || err.message, model, port: cfg.port };
  }
}

// ---------------------------------------------------------------------------
// Rotas publicas (auth)
// ---------------------------------------------------------------------------
app.post('/api/auth/register', (req, res) => {
  try {
    const { username, email, password } = req.body || {};
    if (!username || !email || !password) {
      return res.status(400).json({ error: 'campos_obrigatorios', message: 'username, email e password sao obrigatorios.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'senha_fraca', message: 'A senha deve ter pelo menos 6 caracteres.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
    if (existing) {
      return res.status(409).json({ error: 'usuario_existente', message: 'Usuario ou e-mail ja cadastrado.' });
    }

    const insertUser = db.prepare(
      'INSERT INTO users (username, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    db.exec('BEGIN TRANSACTION');
    try {
      const userResult = insertUser.run(username, email, hashPassword(password), 'user', nowISO());
      const userId = userResult.lastInsertRowid;
      // saldo inicial 0, derivado das transacoes; na ha mais tabela wallets
      db.exec('COMMIT');
      const token = signJwt({ sub: userId, username, role: 'user' });
      res.status(201).json({
        token,
        user: { id: userId, username, email, role: 'user' },
        wallet: { balance: 0, currency: 'EUR' },
      });
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
      throw err;
    }
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { username, email, password } = req.body || {};
    const login = username || email;
    if (!login || !password) {
      return res.status(400).json({ error: 'campos_obrigatorios', message: 'Informe usuario/e-mail e senha.' });
    }

    const user = db.prepare(
      'SELECT id, username, email, password_hash, role FROM users WHERE username = ? OR email = ?'
    ).get(login, login);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'credenciais_invalidas', message: 'Usuario ou senha incorretos.' });
    }

    const token = signJwt({ sub: user.id, username: user.username, role: user.role });
    res.json({
      token,
      user: { id: user.id, username: user.username, email: user.email, role: user.role },
    });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

// ---------------------------------------------------------------------------
// Carteira
// ---------------------------------------------------------------------------
app.get('/api/wallet/balance', authenticate, (req, res) => {
  try {
    const wallet = ensureWallet(req.user.id);
    res.json({ balance: centsToUnits(wallet.balance_cents), currency: wallet.currency });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.post('/api/wallet/deposit', authenticate, (req, res) => {
  try {
    const { amount } = req.body || {};
    const amountCents = Math.round(Number(amount) * 100);
    if (!amount || amountCents <= 0) {
      return res.status(400).json({ error: 'valor_invalido', message: 'Informe um valor de deposito maior que zero.' });
    }
    const wallet = adjustBalance(req.user.id, amountCents, {
      type: 'deposit', reference: 'demo-deposit', description: 'Deposito demo (credito de teste)',
    });
    res.json({ ok: true, type: 'deposit', amount: centsToUnits(amountCents), balance: centsToUnits(wallet.balance_cents), currency: wallet.currency });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.post('/api/wallet/withdraw', authenticate, (req, res) => {
  try {
    const { amount } = req.body || {};
    const amountCents = Math.round(Number(amount) * 100);
    if (!amount || amountCents <= 0) {
      return res.status(400).json({ error: 'valor_invalido', message: 'Informe um valor de saque maior que zero.' });
    }
    try {
      const wallet = adjustBalance(req.user.id, -amountCents, {
        type: 'withdraw', reference: 'demo-withdraw', description: 'Saque demo (credito de teste)',
      });
      res.json({ ok: true, type: 'withdraw', amount: centsToUnits(amountCents), balance: centsToUnits(wallet.balance_cents), currency: wallet.currency });
    } catch (err) {
      if (err.message === 'saldo_insuficiente') {
        return res.status(400).json({ error: 'saldo_insuficiente', message: 'Saldo insuficiente para saque.' });
      }
      throw err;
    }
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.get('/api/wallet/transactions', authenticate, (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 100);
    const offset = parseInt(req.query.offset || '0', 10);
    const rows = db.prepare(
      `SELECT id, type, amount_cents, balance_after_cents, status, reference, description, created_at
       FROM transactions WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`
    ).all(req.user.id, limit, offset);
    res.json({
      transactions: rows.map((r) => ({
        id: r.id, type: r.type, amount: centsToUnits(r.amount_cents),
        balance_after: centsToUnits(r.balance_after_cents), status: r.status,
        reference: r.reference, description: r.description, created_at: r.created_at,
      })),
      limit, offset,
    });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

// ---------------------------------------------------------------------------
// Pagamentos (registros externos de entrada/saida de dinheiro)
// ---------------------------------------------------------------------------
app.post('/api/payments', authenticate, (req, res) => {
  try {
    const { type, amount_cents, provider = 'demo', external_reference, status = 'completed' } = req.body || {};
    if (!type || !['deposit', 'withdraw'].includes(type)) {
      return res.status(400).json({ error: 'campo_obrigatorio', message: 'type (deposit|withdraw) e obrigatorio.' });
    }
    const amountCents = Math.round(Number(amount_cents));
    if (!amount_cents || amountCents <= 0) {
      return res.status(400).json({ error: 'valor_invalido', message: 'Informe um valor maior que zero.' });
    }
    const result = recordPayment(req.user.id, type, amountCents, { provider, external_reference, status });
    res.status(201).json({
      id: result.lastInsertRowid, user_id: req.user.id, type, amount: centsToUnits(amountCents),
      provider, external_reference, status,
    });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.get('/api/payments', authenticate, (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 100);
    const offset = parseInt(req.query.offset || '0', 10);
    const rows = db.prepare(
      `SELECT id, type, amount_cents, provider, external_reference, status, created_at, updated_at
       FROM payments WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`
    ).all(req.user.id, limit, offset);
    res.json({
      payments: rows.map((r) => ({
        id: r.id, type: r.type, amount: centsToUnits(r.amount_cents), provider: r.provider,
        external_reference: r.external_reference, status: r.status, created_at: r.created_at, updated_at: r.updated_at,
      })),
      limit, offset,
    });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.get('/api/admin/payments', authenticate, requireRole('admin'), (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '100', 10), 200);
    const offset = parseInt(req.query.offset || '0', 10);
    const rows = db.prepare(
      `SELECT p.id, p.user_id, u.username, p.type, p.amount_cents, p.provider, p.external_reference, p.status, p.created_at
       FROM payments p JOIN users u ON u.id = p.user_id
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ? OFFSET ?`
    ).all(limit, offset);
    res.json({
      payments: rows.map((r) => ({
        id: r.id, user_id: r.user_id, username: r.username, type: r.type,
        amount: centsToUnits(r.amount_cents), provider: r.provider,
        external_reference: r.external_reference, status: r.status, created_at: r.created_at,
      })),
      limit, offset,
    });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

// ---------------------------------------------------------------------------
// Apostas (play/win com registo em BD e debito na carteira)
// ---------------------------------------------------------------------------
app.post('/api/bets', authenticate, (req, res) => {
  try {
    const { gameType, stake } = req.body || {};
    if (!gameType || typeof gameType !== 'string') {
      return res.status(400).json({ error: 'campo_obrigatorio', message: 'gameType e obrigatorio.' });
    }
    const stakeCents = Math.round(Number(stake) * 100);
    if (!stake || stakeCents <= 0) {
      return res.status(400).json({ error: 'valor_invalido', message: 'A aposta deve ser maior que zero.' });
    }

    const wallet = getWallet(req.user.id);
    if (!wallet || wallet.balance_cents < stakeCents) {
      return res.status(400).json({ error: 'saldo_insuficiente', message: 'Saldo insuficiente para esta aposta.' });
    }

    // Sorteio simples: 40% de chance de ganho, multiplicador entre 1.5x e 2.5x.
    const won = Math.random() < 0.4;
    const multiplier = won ? 1.5 + Math.random() * 1.0 : 0;
    const payoutCents = won ? Math.round(stakeCents * multiplier) : 0;

    const insertBet = db.prepare(
      'INSERT INTO bets (user_id, game_type, stake_cents, payout_cents, result, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );

    // Nota: na ha mais tabela wallets; o saldo eh derivado das transacoes.
    // Registramos o debito da aposta e, se houver ganho, o credito do premio.
    const afterBet = getWallet(req.user.id).balance_cents - stakeCents;

    db.exec('BEGIN TRANSACTION');
    try {
      recordTransaction(req.user.id, 'bet', -stakeCents, afterBet, {
        reference: `bet-${Date.now()}`, description: `Aposta em ${gameType}`,
      });

      let finalBalance = afterBet;
      if (won) {
        finalBalance = afterBet + payoutCents;
        recordTransaction(req.user.id, 'win', payoutCents, finalBalance, {
          reference: `win-${Date.now()}`, description: `Ganho em ${gameType} (x${multiplier.toFixed(2)})`,
        });
      }

      const betResult = insertBet.run(req.user.id, gameType, stakeCents, payoutCents, won ? 'won' : 'lost', nowISO());
      db.exec('COMMIT');

      res.json({
        ok: true,
        bet: {
          id: betResult.lastInsertRowid,
          game_type: gameType,
          stake: centsToUnits(stakeCents),
          payout: centsToUnits(payoutCents),
          result: won ? 'won' : 'lost',
        },
        balance: centsToUnits(finalBalance),
        currency: wallet.currency,
      });
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
      throw err;
    }
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.get('/api/bets/history', authenticate, (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 100);
    const offset = parseInt(req.query.offset || '0', 10);
    const rows = db.prepare(
      `SELECT id, game_type, stake_cents, payout_cents, result, created_at
       FROM bets WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`
    ).all(req.user.id, limit, offset);
    res.json({
      bets: rows.map((r) => ({
        id: r.id, game_type: r.game_type,
        stake: centsToUnits(r.stake_cents), payout: centsToUnits(r.payout_cents),
        result: r.result, created_at: r.created_at,
      })),
      limit, offset,
    });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

// ---------------------------------------------------------------------------
// Perfil do utilizador
// ---------------------------------------------------------------------------
app.get('/api/profile', authenticate, (req, res) => {
  try {
    const user = db.prepare('SELECT id, username, email, role, created_at FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'usuario_nao_encontrado' });
    const wallet = ensureWallet(user.id);
    res.json({ user: { ...user, balance: centsToUnits(wallet.balance_cents), currency: wallet.currency } });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.put('/api/profile', authenticate, (req, res) => {
  try {
    const { email, username } = req.body || {};
    const updates = [];
    const params = [];
    if (email) { updates.push('email = ?'); params.push(email); }
    if (username) { updates.push('username = ?'); params.push(username); }
    if (updates.length === 0) {
      return res.status(400).json({ error: 'sem_alteracoes', message: 'Informe email ou username para atualizar.' });
    }
    params.push(req.user.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    const user = db.prepare('SELECT id, username, email, role, created_at FROM users WHERE id = ?').get(req.user.id);
    res.json({ user });
  } catch (err) {
    if (err.message && /UNIQUE|unique/.test(err.message)) {
      return res.status(409).json({ error: 'conflito', message: 'Username ou e-mail ja em uso.' });
    }
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
app.get('/api/admin/users', authenticate, requireRole('admin'), (req, res) => {
  try {
    const rows = db.prepare(
      `SELECT u.id, u.username, u.email, u.role, u.created_at,
              (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t WHERE t.user_id = u.id AND t.status = 'completed') AS balance_cents,
              'EUR' AS currency
       FROM users u
       ORDER BY u.id`
    ).all();
    res.json({
      users: rows.map((r) => ({
        id: r.id, username: r.username, email: r.email, role: r.role, created_at: r.created_at,
        balance: centsToUnits(r.balance_cents ?? 0), currency: r.currency || 'EUR',
      })),
    });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.get('/api/admin/games', authenticate, requireRole('admin'), (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '100', 10), 200);
    const offset = parseInt(req.query.offset || '0', 10);
    const rows = db.prepare(
      `SELECT b.id, b.user_id, u.username, b.game_type, b.stake_cents, b.payout_cents, b.result, b.created_at
       FROM bets b JOIN users u ON u.id = b.user_id
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT ? OFFSET ?`
    ).all(limit, offset);
    const stats = db.prepare(
      `SELECT COUNT(*) AS total_apostas,
              SUM(stake_cents) AS total_apostado,
              SUM(payout_cents) AS total_pago
       FROM bets`
    ).get();
    res.json({
      games: rows.map((r) => ({
        id: r.id, user_id: r.user_id, username: r.username, game_type: r.game_type,
        stake: centsToUnits(r.stake_cents), payout: centsToUnits(r.payout_cents),
        result: r.result, created_at: r.created_at,
      })),
      stats: {
        total_apostas: stats.total_apostas,
        total_apostado: centsToUnits(stats.total_apostado || 0),
        total_pago: centsToUnits(stats.total_pago || 0),
      },
      limit, offset,
    });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

// ---------------------------------------------------------------------------
// LLMs locais (preparacao de integracao futura)
// ---------------------------------------------------------------------------
app.get('/api/llm/models', (_req, res) => {
  res.json({
    models: Object.entries(LOCAL_LLMS).map(([id, cfg]) => ({
      id, label: cfg.label, port: cfg.port, role: cfg.role,
      url: `${cfg.host}:${cfg.port}/v1/chat/completions`,
    })),
    note: 'Os endpoints chamam o LLM local da VPS quando esta online; caso contrario, usam resposta de fallback.',
  });
});

app.post('/api/llm/suggest-game', authenticate, async (req, res) => {
  try {
    const { model = 'phi-3.5-mini', userContext = {} } = req.body || {};
    const wallet = ensureWallet(req.user.id);
    const recentBets = db.prepare(
      'SELECT game_type, result, stake_cents FROM bets WHERE user_id = ? ORDER BY created_at DESC LIMIT 5'
    ).all(req.user.id);
    const prompt = `Utilizador: ${req.user.username} | saldo: ${centsToUnits(wallet.balance_cents)} ${wallet.currency} | apostas recentes: ${JSON.stringify(recentBets)}. Sugira o proximo jogo.`;
    const result = await callLocalLLM(model, 'sugestao-de-jogo', prompt, { balance: wallet.balance_cents });
    res.json({ ...result, task: 'sugestao-de-jogo', user: req.user.username });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.post('/api/llm/fraud-check', authenticate, requireRole('admin'), async (req, res) => {
  try {
    const { model = 'qwen2.5-7b', event } = req.body || {};
    if (!event) {
      return res.status(400).json({ error: 'campo_obrigatorio', message: 'Informe o evento a ser analisado.' });
    }
    const prompt = `Evento para analise de fraude: ${JSON.stringify(event)}. Utilizador: ${req.user.username} (${req.user.role}).`;
    const result = await callLocalLLM(model, 'detecao-de-fraude', prompt, { event });
    res.json({ ...result, task: 'detecao-de-fraude' });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

app.post('/api/llm/support-chat', authenticate, async (req, res) => {
  try {
    const { model = 'qwen4-35b', message } = req.body || {};
    if (!message) {
      return res.status(400).json({ error: 'campo_obrigatorio', message: 'Informe a mensagem.' });
    }
    const result = await callLocalLLM(model, 'chat-de-suporte', message, { user: req.user.username });
    res.json({ ...result, task: 'chat-de-suporte' });
  } catch (err) {
    res.status(500).json({ error: 'erro_interno', message: err.message });
  }
});

// ---------------------------------------------------------------------------
// Health e 404
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'portal-backend', time: nowISO(), db: DB_PATH });
});

app.use((_req, res) => {
  res.status(404).json({ error: 'rota_nao_encontrada' });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'erro_interno', message: err.message });
});

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
initDb();
app.listen(PORT, () => {
  console.log(`Portal backend rodando em http://localhost:${PORT}`);
  console.log(`Banco: ${DB_PATH}`);
  console.log(`LLMs locais configurados: ${Object.entries(LOCAL_LLMS).map(([id, c]) => `${id}:${c.port}`).join(', ')}`);
});

module.exports = { app, db, signJwt, verifyJwt, authenticate, requireRole, adjustBalance, recordPayment, recordTransaction, getWallet, ensureWallet, callLocalLLM, LOCAL_LLMS };
