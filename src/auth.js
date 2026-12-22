'use strict';

const crypto = require('crypto');
const { promisify } = require('util');
const config = require('./config');
const { getDb } = require('./db');

const scryptAsync = promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(String(password), salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const derived = await scryptAsync(String(password), salt, expected.length);
    if (expected.length !== derived.length) return false;
    return crypto.timingSafeEqual(expected, derived);
  } catch (_) {
    return false;
  }
}

function base64urlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function signJwt(payload, ttlSeconds = config.JWT_TTL_SECONDS) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64urlEncode(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + ttlSeconds,
    })
  );
  const sig = crypto
    .createHmac('sha256', config.JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token) {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, bodyB64, sigB64] = parts;
    if (!headerB64 || !bodyB64 || !sigB64) return null;

    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    if (!header || header.alg !== 'HS256' || (header.typ && header.typ !== 'JWT')) {
      return null;
    }

    const expectedSig = crypto
      .createHmac('sha256', config.JWT_SECRET)
      .update(`${headerB64}.${bodyB64}`)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8'));
    if (!payload || typeof payload !== 'object') return null;
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && payload.exp < now) return null;
    if (!payload.sub) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'token_necessario', message: 'Faca login para continuar.' });
  }
  const payload = verifyJwt(match[1]);
  if (!payload) {
    return res.status(401).json({ error: 'token_invalido', message: 'Sessao expirada ou invalida.' });
  }

  try {
    const db = getDb();
    const user = db
      .prepare('SELECT id, username, email, role, preferred_currency, vip_xp, status FROM users WHERE id = ?')
      .get(payload.sub);
    if (!user || user.status !== 'active') {
      return res.status(401).json({ error: 'usuario_inativo', message: 'Conta invalida ou desativada.' });
    }
    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      preferred_currency: config.normalizeCurrency(user.preferred_currency, 'BRL'),
      vip_xp: Number(user.vip_xp || 0),
    };
    next();
  } catch (err) {
    next(err);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'token_necessario', message: 'Faca login para continuar.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'acesso_negado', message: 'Acesso restrito a administradores.' });
    }
    next();
  };
}

function createRateLimiter({ windowMs = 60_000, max = 30, keyPrefix = 'global' } = {}) {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded growth
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of hits.entries()) {
      if (now >= entry.resetAt) hits.delete(k);
    }
  }, Math.max(windowMs, 30_000));
  if (cleanup.unref) cleanup.unref();

  return (req, res, next) => {
    const ip =
      (req.headers['cf-connecting-ip'] || '').toString().trim() ||
      (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() ||
      req.socket?.remoteAddress ||
      'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        error: 'muitas_requisicoes',
        message: `Muitas tentativas. Aguarde ${retrySec}s e tente novamente.`,
      });
    }
    next();
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt,
  authenticate,
  requireRole,
  createRateLimiter,
};
