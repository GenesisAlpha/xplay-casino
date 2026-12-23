'use strict';

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const config = require('./src/config');
const { openDb, getDb, closeDb, withTransaction, getBalance, getAllBalances, recordTransaction, getVipTier, generateReferralCode, getUserRealDepositedCents } = require('./src/db');
const { hashPassword, verifyPassword, signJwt, setSessionCookie, clearSessionCookie, authenticate, createRateLimiter } = require('./src/auth');
const { getSlotMeta } = require('./src/slots/catalog');
const { sendWelcomeEmail, sendPasswordResetEmail } = require('./src/email/resend');
const { maskCpf } = require('./src/payments/providers/pixgo');

const gamesRouter = require('./src/routes/games');
const slotEngineRouter = require('./src/routes/slotEngine');
const paymentsRouter = require('./src/routes/payments');
const bonusesRouter = require('./src/routes/bonuses');
const growthRouter = require('./src/routes/growth');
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
  const db = getDb();
  const rawBalances = getAllBalances(user.id, db);
  const balances = Object.fromEntries(
    Object.entries(rawBalances).map(([k, v]) => [k, config.centsToUnits(v)])
  );
  const realDepBRL = getUserRealDepositedCents(user.id, 'BRL', db);
  const realDepEUR = getUserRealDepositedCents(user.id, 'EUR', db);
  const wageringRemCents = Number(user.bonus_wagering_remaining_cents || 0);
  const minWdBRL = config.CURRENCY_CONFIG.BRL.minWithdrawCents;
  const minWdEUR = config.CURRENCY_CONFIG.EUR.minWithdrawCents;
  const canWithdraw =
    wageringRemCents === 0 &&
    ((realDepBRL >= config.CURRENCY_CONFIG.BRL.minRealDepositForWithdrawCents && rawBalances.BRL >= minWdBRL) ||
      (realDepEUR >= config.CURRENCY_CONFIG.EUR.minRealDepositForWithdrawCents && rawBalances.EUR >= minWdEUR));

  return {
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.full_name || null,
      address: user.address || null,
      whatsapp: user.whatsapp || null,
      hasCpf: Boolean(user.cpf),
      cpfMasked: user.cpf ? maskCpf(user.cpf) : null,
      referralCode: user.referral_code || null,
      role: user.role,
      isGuest: Boolean(user.is_guest),
      preferredCurrency: config.normalizeCurrency(user.preferred_currency, 'BRL'),
      vipXp: Number(user.vip_xp || 0),
      welcomeBonusClaimed: Boolean(user.welcome_bonus_claimed),
      bonusWageringRemaining: config.centsToUnits(wageringRemCents),
      realDepositedBRL: config.centsToUnits(realDepBRL),
      realDepositedEUR: config.centsToUnits(realDepEUR),
      minWithdrawBRL: config.centsToUnits(minWdBRL),
      minWithdrawEUR: config.centsToUnits(minWdEUR),
      canWithdraw,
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

function generateUsernameFromEmail(db, email) {
  const local = String(email.split('@')[0] || 'jogador')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 20);
  const base = local.length >= 3 ? local : `player${local}`;
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = attempt === 0 ? base : `${base.slice(0, 24)}${Math.floor(100 + Math.random() * 8999)}`;
    const exists = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?)').get(candidate);
    if (!exists) return candidate;
  }
  return `orbia${Date.now().toString(36).slice(-6)}`;
}

const QUICK_USERNAME_PREFIXES = ['Tigre', 'Fortuna', 'Orbia', 'Estrela', 'Ouro', 'Raio', 'Fenix', 'Lux', 'Sol', 'Vegas'];

function generateQuickUsername(db) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const prefix = QUICK_USERNAME_PREFIXES[Math.floor(Math.random() * QUICK_USERNAME_PREFIXES.length)];
    const suffix = Math.floor(1000 + Math.random() * 9000);
    const candidate = `${prefix}${suffix}`;
    const exists = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?)').get(candidate);
    if (!exists) return candidate;
  }
  return `Orbia${Date.now().toString(36).slice(-5)}`;
}

function createUserWithWelcomeBonus({
  db,
  username,
  email,
  pwHash,
  preferredCurrency,
  welcomeReward,
  rawRef,
  signupIpHash,
  isGuest = false,
}) {
  // Resolve optional referrer (block same-IP self-referral farming)
  let referredById = null;
  if (rawRef && /^XP[A-Z0-9]{4,10}$/.test(rawRef)) {
    const refUser = db.prepare('SELECT id, signup_ip_hash FROM users WHERE upper(referral_code) = ?').get(rawRef);
    if (refUser && (!refUser.signup_ip_hash || refUser.signup_ip_hash !== signupIpHash)) {
      referredById = refUser.id;
    }
  }

  let welcomeBonusUnits = 0;
  let bonusBlockedByIp = false;

  const created = withTransaction((txDb) => {
    const now = config.nowISO();
    const myRefCode = generateReferralCode(txDb);

    let grantBonus = false;
    if (welcomeReward) {
      const ipClaim = txDb
        .prepare(
          `SELECT bc.id FROM bonus_claims bc
           JOIN users u ON u.id = bc.user_id
           WHERE u.signup_ip_hash = ? AND bc.bonus_code IN ('FIRST_VISIT_20','WELCOME20')
           LIMIT 1`
        )
        .get(signupIpHash);
      if (ipClaim) {
        bonusBlockedByIp = true;
      } else {
        grantBonus = true;
      }
    }

    const insert = txDb
      .prepare(
        `INSERT INTO users (username, email, password_hash, role, preferred_currency, vip_xp, welcome_bonus_claimed, referral_code, referred_by, signup_ip_hash, is_guest, status, created_at)
         VALUES (?, ?, ?, 'user', ?, 0, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        username,
        email,
        pwHash,
        preferredCurrency,
        grantBonus ? 1 : 0,
        myRefCode,
        referredById,
        signupIpHash,
        isGuest ? 1 : 0,
        now
      );
    const userId = Number(insert.lastInsertRowid);

    if (grantBonus) {
      const limits = config.CURRENCY_CONFIG[preferredCurrency];
      const bonusCents = limits.welcomeBonusCents; // R$ 20,00 BRL / € 5,00 EUR
      const rolloverMult = limits.welcomeRolloverMultiplier || 25;
      welcomeBonusUnits = config.centsToUnits(bonusCents);
      txDb
        .prepare(
          'INSERT INTO bonus_claims (user_id, bonus_code, currency, amount_cents, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(userId, 'FIRST_VISIT_20', preferredCurrency, bonusCents, now);
      recordTransaction(
        userId,
        {
          currency: preferredCurrency,
          type: 'bonus',
          amountCents: bonusCents,
          balanceAfterCents: bonusCents,
          reference: `first-visit-20-${userId}`,
          description: `Bônus de Boas-Vindas (${limits.symbol} ${welcomeBonusUnits.toFixed(2).replace('.', ',')})`,
        },
        txDb
      );
      txDb
        .prepare('UPDATE users SET bonus_wagering_remaining_cents = bonus_wagering_remaining_cents + ? WHERE id = ?')
        .run(bonusCents * rolloverMult, userId);
    }

    return txDb.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  }, db);

  return { created, welcomeBonusUnits, bonusBlockedByIp };
}

app.post('/api/auth/register', authLimiter, async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const preferredCurrency = config.normalizeCurrency(req.body?.preferredCurrency, 'BRL');
    const welcomeReward = Boolean(req.body?.welcomeReward);
    const rawRef = String(req.body?.referralCode || '').trim().toUpperCase();
    const signupIpHash = crypto.createHash('sha256').update(String(req.ip || '')).digest('hex');

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'email_invalido', message: 'Informe um e-mail válido.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'senha_fraca', message: 'A senha deve ter pelo menos 6 caracteres.' });
    }
    if (rawUsername && !USERNAME_RE.test(rawUsername)) {
      return res.status(400).json({
        error: 'usuario_invalido',
        message: 'Usuário deve ter entre 3 e 32 caracteres (letras, números, ponto, hífen ou _).',
      });
    }

    const db = getDb();
    const existingEmail = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email);
    if (existingEmail) {
      return res.status(409).json({ error: 'usuario_existente', message: 'Este e-mail já está cadastrado.' });
    }
    if (rawUsername) {
      const existingUser = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?)').get(rawUsername);
      if (existingUser) {
        return res.status(409).json({ error: 'usuario_existente', message: 'Este nome de usuário já está em uso.' });
      }
    }

    const username = rawUsername || generateUsernameFromEmail(db, email);
    const pwHash = await hashPassword(password);
    const { created, welcomeBonusUnits, bonusBlockedByIp } = createUserWithWelcomeBonus({
      db,
      username,
      email,
      pwHash,
      preferredCurrency,
      welcomeReward,
      rawRef,
      signupIpHash,
      isGuest: false,
    });

    const token = signJwt({ sub: created.id, username: created.username, role: created.role });
    setSessionCookie(res, token);

    const sym = config.CURRENCY_CONFIG[preferredCurrency].symbol;
    sendWelcomeEmail({
      to: created.email,
      username: created.username,
      bonusAmountLabel: welcomeBonusUnits > 0 ? `+${sym} ${welcomeBonusUnits.toFixed(2).replace('.', ',')}` : null,
    }).catch(() => {});

    res.status(201).json({ token, welcomeBonusCredited: welcomeBonusUnits, bonusBlockedByIp, ...serializeUserResponse(created) });
  } catch (err) {
    if (err.message && /UNIQUE/i.test(err.message)) {
      return res.status(409).json({ error: 'usuario_existente', message: 'Usuário ou e-mail já cadastrado.' });
    }
    console.error('[auth/register]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro ao criar conta.' });
  }
});

app.post('/api/auth/quick-start', authLimiter, async (req, res) => {
  try {
    const preferredCurrency = config.normalizeCurrency(req.body?.preferredCurrency, 'BRL');
    const welcomeReward = req.body?.welcomeReward === undefined ? true : Boolean(req.body.welcomeReward);
    const rawRef = String(req.body?.referralCode || '').trim().toUpperCase();
    const signupIpHash = crypto.createHash('sha256').update(String(req.ip || '')).digest('hex');

    const db = getDb();
    const username = generateQuickUsername(db);
    const email = `quick.${crypto.randomBytes(6).toString('hex')}@guest.orbia.local`;
    const pwHash = await hashPassword(crypto.randomBytes(24).toString('hex'));

    const { created, welcomeBonusUnits, bonusBlockedByIp } = createUserWithWelcomeBonus({
      db,
      username,
      email,
      pwHash,
      preferredCurrency,
      welcomeReward,
      rawRef,
      signupIpHash,
      isGuest: true,
    });

    const token = signJwt({ sub: created.id, username: created.username, role: created.role });
    setSessionCookie(res, token);

    res.status(201).json({
      token,
      welcomeBonusCredited: welcomeBonusUnits,
      bonusBlockedByIp,
      ...serializeUserResponse(created),
    });
  } catch (err) {
    console.error('[auth/quick-start]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro ao iniciar conta rápida.' });
  }
});

app.post('/api/auth/link-account', authenticate, async (req, res) => {
  try {
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'usuario_nao_encontrado', message: 'Usuário não encontrado.' });
    }
    if (!user.is_guest) {
      return res.status(400).json({ error: 'conta_ja_vinculada', message: 'Esta conta já possui e-mail e senha vinculados.' });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const rawUsername = req.body?.username !== undefined ? String(req.body.username).trim() : '';

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'email_invalido', message: 'Informe um e-mail válido.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'senha_fraca', message: 'A senha deve ter pelo menos 6 caracteres.' });
    }
    if (rawUsername && !USERNAME_RE.test(rawUsername)) {
      return res.status(400).json({
        error: 'usuario_invalido',
        message: 'Usuário deve ter entre 3 e 32 caracteres (letras, números, ponto, hífen ou _).',
      });
    }

    const existingEmail = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND id != ?').get(email, req.user.id);
    if (existingEmail) {
      return res.status(409).json({ error: 'usuario_existente', message: 'Este e-mail já está cadastrado.' });
    }
    if (rawUsername) {
      const existingUser = db
        .prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?')
        .get(rawUsername, req.user.id);
      if (existingUser) {
        return res.status(409).json({ error: 'usuario_existente', message: 'Este nome de usuário já está em uso.' });
      }
    }

    const pwHash = await hashPassword(password);
    const nextUsername = rawUsername || user.username;
    db.prepare('UPDATE users SET email = ?, password_hash = ?, username = ?, is_guest = 0 WHERE id = ?').run(
      email,
      pwHash,
      nextUsername,
      req.user.id
    );

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const token = signJwt({ sub: updated.id, username: updated.username, role: updated.role });
    setSessionCookie(res, token);

    const curr = config.normalizeCurrency(updated.preferred_currency, 'BRL');
    const sym = config.CURRENCY_CONFIG[curr].symbol;
    const bonusUnits = updated.welcome_bonus_claimed
      ? config.centsToUnits(config.CURRENCY_CONFIG[curr].welcomeBonusCents)
      : 0;
    sendWelcomeEmail({
      to: updated.email,
      username: updated.username,
      bonusAmountLabel: bonusUnits > 0 ? `+${sym} ${bonusUnits.toFixed(2).replace('.', ',')}` : null,
    }).catch(() => {});

    res.json({ ok: true, token, ...serializeUserResponse(updated) });
  } catch (err) {
    if (err.message && /UNIQUE/i.test(err.message)) {
      return res.status(409).json({ error: 'usuario_existente', message: 'Usuário ou e-mail já cadastrado.' });
    }
    console.error('[auth/link-account]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro ao vincular conta.' });
  }
});

app.post('/api/auth/forgot-password', authLimiter, (req, res) => {
  const generic = { ok: true, message: 'Se o e-mail estiver cadastrado, enviaremos um código de 6 dígitos.' };
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return res.json(generic);

    const db = getDb();
    const user = db.prepare('SELECT id, username, email, status FROM users WHERE lower(email) = lower(?)').get(email);
    if (!user || user.status !== 'active') return res.json(generic);

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0').run(user.id);
    db.prepare(
      'INSERT INTO password_resets (user_id, code_hash, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)'
    ).run(user.id, codeHash, expiresAt, config.nowISO());

    sendPasswordResetEmail({ to: user.email, username: user.username, code }).catch(() => {});
    return res.json(generic);
  } catch (err) {
    console.error('[auth/forgot-password]', err);
    return res.json(generic);
  }
});

app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'codigo_invalido', message: 'Informe o e-mail e o código de 6 dígitos.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ error: 'senha_fraca', message: 'A nova senha deve ter pelo menos 6 caracteres.' });
    }

    const db = getDb();
    const user = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email);
    if (!user) {
      return res.status(400).json({ error: 'codigo_invalido', message: 'Código inválido ou expirado.' });
    }
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const row = db
      .prepare(
        `SELECT * FROM password_resets
         WHERE user_id = ? AND code_hash = ? AND used = 0
         ORDER BY id DESC LIMIT 1`
      )
      .get(user.id, codeHash);

    if (!row || new Date(row.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'codigo_invalido', message: 'Código inválido ou expirado.' });
    }

    const pwHash = await hashPassword(newPassword);
    withTransaction((txDb) => {
      txDb.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(pwHash, user.id);
      txDb.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ?').run(user.id);
    });

    res.json({ ok: true, message: 'Senha atualizada com sucesso! Já pode entrar.' });
  } catch (err) {
    console.error('[auth/reset-password]', err);
    res.status(500).json({ error: 'erro_interno', message: 'Erro ao redefinir senha.' });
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
    if (req.body?.fullName !== undefined) {
      updates.push('full_name = ?');
      params.push(String(req.body.fullName).trim().slice(0, 120) || null);
    }
    if (req.body?.address !== undefined) {
      updates.push('address = ?');
      params.push(String(req.body.address).trim().slice(0, 240) || null);
    }
    if (req.body?.whatsapp !== undefined) {
      updates.push('whatsapp = ?');
      params.push(String(req.body.whatsapp).trim().slice(0, 40) || null);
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
      message: 'Use a Carteira para adicionar saldo.',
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
app.use('/api', growthRouter);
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

app.get(['/play/:slug', '/play/:slug/index.html'], (req, res) => {
  const meta = getSlotMeta(req.params.slug);
  if (!meta) return res.status(404).send('Slot not found');
  if (req.path === `/play/${meta.slug}`) {
    return res.redirect(301, `/play/${meta.slug}/`);
  }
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
      } else if (filePath.includes(`${path.sep}icons${path.sep}`) || filePath.includes(`${path.sep}img${path.sep}`)) {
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
