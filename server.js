'use strict';

const path = require('path');
const express = require('express');
const config = require('./src/config');
const { openDb, getDb, closeDb, withTransaction, getBalance, getAllBalances, recordTransaction, getVipTier } = require('./src/db');
const { hashPassword, verifyPassword, signJwt, setSessionCookie, clearSessionCookie, authenticate, createRateLimiter } = require('./src/auth');
const { getSlotMeta } = require('./src/slots/catalog');

const gamesRouter = require('./src/routes/games');
const slotEngineRouter = require('./src/routes/slotEngine');
const paymentsRouter = require('./src/routes/payments');
const bonusesRouter = require('./src/routes/bonuses');
const adminRouter = require('./src/routes/admin');
const llmRouter = require('./src/routes/llm');

// Initialize database & idempotent migrations
openDb();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Capture rawBody for webhook HMAC signature validation
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

// Security headers & CORS
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  const origin = req.headers.origin;
  if (origin && (config.CORS_ORIGINS.includes(origin) || origin === `${req.protocol}://${req.get('host')}`)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

const authLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'auth' });

function serializeUserResponse(user) {
  const rawBalances = getAllBalances(user.id);
  const balances = Object.fromEntries(
    Object.entries(rawBalances).map(([k, v]) => [k, config.centsToUnits(v)])
  );
  return {
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      preferredCurrency: config.normalizeCurrency(user.preferred_currency, 'BRL'),
      vipXp: Number(user.vip_xp || 0),
      welcomeBonusClaimed: Boolean(user.welcome_bonus_claimed),
    },
    balances,
    vip: getVipTier(Number(user.vip_xp || 0)),
  };
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  try {
    getDb().prepare('SELECT 1 AS ok').get();
    res.json({
      status: 'ok',
      service: 'orbia-casino',
      version: '2.0.0',
      time: config.nowISO(),
      demoPayments: config.ALLOW_DEMO_PAYMENTS,
    });
  } catch (err) {
    console.error('[health]', err);
    res.status(503).json({ status: 'error', service: 'orbia-casino' });
  }
});

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post('/api/auth/register', authLimiter, async (req, res) => {
  try {
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const preferredCurrency = config.normalizeCurrency(req.body?.preferredCurrency, 'BRL');

    if (!USERNAME_RE.test(username)) {
      return res.status(400).json({
        error: 'usuario_invalido',
        message: 'Usuario deve ter entre 3 e 32 caracteres (letras, numeros, ponto, hifen ou _).',
      });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'email_invalido', message: 'Informe um e-mail valido.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'senha_fraca', message: 'A senha deve ter pelo menos 6 caracteres.' });
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?)').get(username, email);
    if (existing) {
      return res.status(409).json({ error: 'usuario_existente', message: 'Usuario ou e-mail ja cadastrado.' });
    }

    const pwHash = await hashPassword(password);
    const created = withTransaction((txDb) => {
      const insert = txDb
        .prepare(
          `INSERT INTO users (username, email, password_hash, role, preferred_currency, vip_xp, welcome_bonus_claimed, status, created_at)
           VALUES (?, ?, ?, 'user', ?, 0, 0, 'active', ?)`
        )
        .run(username, email, pwHash, preferredCurrency, config.nowISO());
      const userId = Number(insert.lastInsertRowid);
      return txDb.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    });

    const token = signJwt({ sub: created.id, username: created.username, role: created.role });
    setSessionCookie(res, token);
    res.status(201).json({ token, ...serializeUserResponse(created) });
  } catch (err) {
    if (err.message && /UNIQUE/i.test(err.message)) {
      return res.status(409).json({ error: 'usuario_existente', message: 'Usuario ou e-mail ja cadastrado.' });
    }
    console.error('[auth/register]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro ao criar conta.' });
  }
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const login = String(req.body?.username || req.body?.email || '').trim();
    const password = String(req.body?.password || '');
    if (!login || !password) {
      return res.status(400).json({ error: 'campos_obrigatorios', message: 'Informe usuario/e-mail e senha.' });
    }

    const db = getDb();
    const user = db
      .prepare('SELECT * FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?)')
      .get(login, login);
    const valid = user ? await verifyPassword(password, user.password_hash) : false;
    if (!user || !valid || user.status !== 'active') {
      return res.status(401).json({ error: 'credenciais_invalidas', message: 'Usuario ou senha incorretos.' });
    }

    const token = signJwt({ sub: user.id, username: user.username, role: user.role });
    setSessionCookie(res, token);
    res.json({ token, ...serializeUserResponse(user) });
  } catch (err) {
    console.error('[auth/login]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro ao entrar.' });
  }
});

app.post('/api/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
app.get('/api/profile', authenticate, (req, res) => {
  const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'usuario_nao_encontrado' });
  if (req.authToken) setSessionCookie(res, req.authToken);
  res.json(serializeUserResponse(user));
});

app.put('/api/profile', authenticate, (req, res) => {
  try {
    const updates = [];
    const params = [];

    if (req.body?.email !== undefined) {
      const email = String(req.body.email).trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'email_invalido', message: 'E-mail invalido.' });
      updates.push('email = ?');
      params.push(email);
    }
    if (req.body?.username !== undefined) {
      const username = String(req.body.username).trim();
      if (!USERNAME_RE.test(username)) {
        return res.status(400).json({ error: 'usuario_invalido', message: 'Usuario invalido (3-32 chars).' });
      }
      updates.push('username = ?');
      params.push(username);
    }
    if (req.body?.preferredCurrency !== undefined) {
      const curr = config.normalizeCurrency(req.body.preferredCurrency, 'BRL');
      updates.push('preferred_currency = ?');
      params.push(curr);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'sem_alteracoes', message: 'Nenhuma alteracao informada.' });
    }

    const db = getDb();
    params.push(req.user.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const token = signJwt({ sub: updated.id, username: updated.username, role: updated.role });
    setSessionCookie(res, token);
    res.json({ ok: true, token, ...serializeUserResponse(updated) });
  } catch (err) {
    if (err.message && /UNIQUE/i.test(err.message)) {
      return res.status(409).json({ error: 'conflito', message: 'Usuario ou e-mail ja em uso.' });
    }
    console.error('[profile/put]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// ---------------------------------------------------------------------------
// Wallet Transactions (legacy compatibility + multi-currency)
// ---------------------------------------------------------------------------
app.get('/api/wallet/transactions', authenticate, (req, res) => {
  try {
    const db = getDb();
    const { limit, offset } = config.parsePagination(req.query, 25, 100);
    const currencyFilter = req.query.currency ? config.normalizeCurrency(req.query.currency) : null;
    const rows = currencyFilter
      ? db
          .prepare(
            `SELECT id, currency, type, amount_cents, balance_after_cents, status, reference, description, created_at
             FROM transactions WHERE user_id = ? AND currency = ?
             ORDER BY id DESC LIMIT ? OFFSET ?`
          )
          .all(req.user.id, currencyFilter, limit, offset)
      : db
          .prepare(
            `SELECT id, currency, type, amount_cents, balance_after_cents, status, reference, description, created_at
             FROM transactions WHERE user_id = ?
             ORDER BY id DESC LIMIT ? OFFSET ?`
          )
          .all(req.user.id, limit, offset);
    res.json({
      transactions: rows.map((r) => ({
        id: r.id,
        currency: r.currency || 'EUR',
        type: r.type,
        amount: config.centsToUnits(r.amount_cents),
        balance_after: config.centsToUnits(r.balance_after_cents),
        status: r.status,
        reference: r.reference,
        description: r.description,
        created_at: r.created_at,
      })),
      limit,
      offset,
    });
  } catch (err) {
    console.error('[wallet/transactions]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

app.post('/api/wallet/deposit', authenticate, (req, res) => {
  if (!config.ALLOW_DEMO_PAYMENTS) {
    return res.status(403).json({
      error: 'use_gateway_pagamentos',
      message: 'Use /api/payments/deposit com PIXGO ou Stripe.',
    });
  }
  const currency = config.normalizeCurrency(req.body?.currency, req.user.preferred_currency);
  const amountCents = config.parsePositiveAmountToCents(req.body?.amount);
  const limits = config.CURRENCY_CONFIG[currency];
  if (!amountCents || amountCents < limits.minDepositCents || amountCents > limits.maxDepositCents) {
    return res.status(400).json({ error: 'valor_invalido', message: 'Valor fora dos limites permitidos.' });
  }
  try {
    const out = withTransaction((db) => {
      const bal = getBalance(req.user.id, currency, db) + amountCents;
      recordTransaction(
        req.user.id,
        {
          currency,
          type: 'deposit',
          amountCents,
          balanceAfterCents: bal,
          reference: `demo-dep-${Date.now()}`,
          description: 'Deposito Sandbox Instantaneo',
        },
        db
      );
      return {
        ok: true,
        currency,
        amount: config.centsToUnits(amountCents),
        balance: config.centsToUnits(bal),
      };
    });
    res.json(out);
  } catch (err) {
    console.error('[wallet/deposit]', err);
    res.status(500).json({ error: 'erro_interno' });
  }
});

// Mount feature routers
app.use('/api', gamesRouter);
app.use('/api', slotEngineRouter);
app.use('/api', paymentsRouter);
app.use('/api', bonusesRouter);
app.use('/api', adminRouter);
app.use('/api', llmRouter);

// API 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'rota_nao_encontrada', message: 'Endpoint da API nao encontrado.' });
});

// Redirect legacy slot login route to SPA login modal
app.get(['/login', '/login/'], (_req, res) => {
  res.redirect(302, '/#/login');
});

// Serve 12 studio slot tiles, demo builds (/slots/<slug>/) and real-money builds (/play/<slug>/)
const slotsDistDir = config.SLOTS_DIST_DIR;
const fs = require('fs');

app.use(
  '/tiles',
  express.static(path.join(slotsDistDir, 'tiles'), {
    maxAge: '7d',
    etag: true,
  })
);

app.use(
  '/slots',
  express.static(path.join(slotsDistDir, 'slots'), {
    etag: true,
    setHeaders: (res, filePath) => {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

app.get('/play/:slug', (req, res) => {
  const meta = getSlotMeta(req.params.slug);
  if (!meta) return res.status(404).send('Slot not found');
  return res.redirect(301, `/play/${meta.slug}/`);
});

app.get(['/play/:slug/', '/play/:slug/index.html'], (req, res) => {
  const meta = getSlotMeta(req.params.slug);
  if (!meta) return res.status(404).send('Slot not found');
  const indexPath = path.join(slotsDistDir, 'slots', meta.slug, 'index.html');
  if (!fs.existsSync(indexPath)) {
    return res.status(503).send('Slot indisponivel no momento.');
  }
  res.setHeader('Cache-Control', 'no-cache');
  return res.sendFile(indexPath);
});

// Serve static SPA assets
const publicDir = path.join(__dirname, 'public');
app.use(
  express.static(publicDir, {
    etag: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.json')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (filePath.includes(`${path.sep}icons${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=604800');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=300');
      }
    },
  })
);

// Express 5 compatible SPA fallback
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    return res.sendFile(path.join(publicDir, 'index.html'));
  }
  next();
});

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('[express-error]', err);
  res.status(err.status || 500).json({
    error: 'erro_interno',
    message: config.IS_PROD ? 'Erro interno do servidor.' : err.message,
  });
});

let server = null;

function start(port = config.PORT) {
  return new Promise((resolve) => {
    server = app.listen(port, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      console.log(`Orbia Casino v2 rodando na porta ${actualPort} (${config.NODE_ENV})`);
      console.log(`Banco: ${config.DB_PATH} | Demo payments: ${config.ALLOW_DEMO_PAYMENTS}`);
      resolve(server);
    });
  });
}

function shutdown(signal) {
  console.log(`[shutdown] recebido ${signal}, encerrando...`);
  if (server) {
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  } else {
    closeDb();
    process.exit(0);
  }
}

if (require.main === module) {
  start();
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { app, start, shutdown };
