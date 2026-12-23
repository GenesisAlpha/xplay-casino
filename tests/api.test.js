'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xplay-test-'));
const dbFile = path.join(tmpDir, 'test.db');

process.env.NODE_ENV = 'test';
process.env.DB_PATH = dbFile;
process.env.JWT_SECRET = 'test-secret-with-more-than-24-characters-ok';
process.env.ALLOW_DEMO_PAYMENTS = 'true';
process.env.PIXGO_WEBHOOK_SECRET = 'test-pixgo-webhook-secret-2026';
process.env.APP_URL = 'https://xplay.orbia.live';
process.env.CORS_ORIGINS = 'https://xplay.orbia.live,https://jogos.orbia.live';

const { start } = require('../server');
const config = require('../src/config');
const { closeDb, getDb } = require('../src/db');
const { registerMockEngine } = require('../src/slots/catalog');

let baseUrl = '';
let server = null;

async function req(p, { method = 'GET', body, token, headers: extraHeaders } = {}) {
  const headers = { 'Content-Type': 'application/json', ...(extraHeaders || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(`${baseUrl}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  return { status: resp.status, data };
}

test.before(async () => {
  server = await start(0);
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('health, catalog, removed Originals 404 & zero gateway/legacy leaks', async () => {
  const h = await req('/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.data.status, 'ok');
  assert.equal(h.data.service, 'orbia-casino');

  const sl = await req('/api/slots');
  assert.equal(sl.status, 200);
  assert.equal(sl.data.slots.length, 12);

  // Removed legacy Originals endpoints must return 404
  assert.equal((await req('/api/games')).status, 404);
  assert.equal((await req('/api/games/dice/roll', { method: 'POST', body: {} })).status, 404);
  assert.equal((await req('/api/games/crash/start', { method: 'POST', body: {} })).status, 404);

  // Regression: player-facing shell/manifest/welcome-slot must NOT expose gateway names OR removed Originals
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const manifestJson = fs.readFileSync(path.join(__dirname, '..', 'public', 'manifest.json'), 'utf8');
  const welcomeSlotJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'welcome-slot.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  for (const forbidden of [/misticpay/i, /pixgo/i, /stripe/i, /fallback/i]) {
    assert.doesNotMatch(indexHtml, forbidden);
    assert.doesNotMatch(manifestJson, forbidden);
    assert.doesNotMatch(welcomeSlotJs, forbidden);
  }
  for (const removed of [/Originais Orbia/i, /Orbia Crash/i, /Orbia Mines/i, /Orbia Dice/i, /Orbia Plinko/i, /Roleta Europeia/i]) {
    assert.doesNotMatch(indexHtml, removed);
    assert.doesNotMatch(manifestJson, removed);
    assert.doesNotMatch(appJs, removed);
  }

  const html = await fetch(`${baseUrl}/`);
  assert.equal(html.status, 200);
  const text = await html.text();
  assert.match(text, /XPlay Orbia/);

  // /play/:slug/ must NOT trigger a 301 self-redirect loop
  const playRes = await fetch(`${baseUrl}/play/house-of-ra/`, { redirect: 'manual' });
  assert.notEqual(playRes.status, 301);
  const playNoSlash = await fetch(`${baseUrl}/play/house-of-ra`, { redirect: 'manual' });
  assert.equal(playNoSlash.status, 301);
  assert.equal(playNoSlash.headers.get('location'), '/play/house-of-ra/');
});

test('cookie auth and RGS slot protocol (session, spin, idempotency, held bonus & deliver)', async () => {
  const loginResp = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'demo', password: 'demo123' }),
  });
  assert.equal(loginResp.status, 200);
  const setCookie = loginResp.headers.get('set-cookie') || '';
  assert.match(setCookie, /orbia_session=/);
  const cookieHeader = setCookie.split(';')[0];

  registerMockEngine('house-of-ra', {
    playRound() { return { baseSpin: { grid: [], totalWin: 2 }, totalWin: 2 }; },
  });
  registerMockEngine('golden-papyrus', {
    playRound() { return { baseSpin: { grid: [], totalWin: 1 }, bonus: { spins: [], totalWin: 10 }, totalWin: 11 }; },
  });

  try {
    const sResp = await fetch(`${baseUrl}/api/game/session?game=house-of-ra`, { headers: { Cookie: cookieHeader } });
    assert.equal(sResp.status, 200);
    const sData = await sResp.json();
    const startBal = sData.balanceCents;

    const sp1 = await fetch(`${baseUrl}/api/game/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'house-of-ra', key: 'idem-test-key-001', betCents: 100, play: { type: 'base' } }),
    });
    const d1 = await sp1.json();
    assert.equal(d1.balanceCents, startBal + 100);

    const sp1Replay = await fetch(`${baseUrl}/api/game/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'house-of-ra', key: 'idem-test-key-001', betCents: 100, play: { type: 'base' } }),
    });
    const d1r = await sp1Replay.json();
    assert.equal(d1r.replay, true);
    assert.equal(d1r.balanceCents, startBal + 100);

    const preBonusBal = d1.balanceCents;
    const spBonus = await fetch(`${baseUrl}/api/game/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'golden-papyrus', key: 'idem-bonus-001', betCents: 100, play: { type: 'base' } }),
    });
    const dbData = await spBonus.json();
    assert.equal(dbData.held, true);
    assert.equal(dbData.balanceCents, preBonusBal - 100);

    const spBlocked = await fetch(`${baseUrl}/api/game/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'golden-papyrus', key: 'idem-bonus-002', betCents: 100, play: { type: 'base' } }),
    });
    assert.equal(spBlocked.status, 409);

    const del1 = await fetch(`${baseUrl}/api/game/deliver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'golden-papyrus', roundId: dbData.roundId }),
    });
    const del1Data = await del1.json();
    assert.equal(del1Data.balanceCents, preBonusBal - 100 + 1100);

    const del2 = await fetch(`${baseUrl}/api/game/deliver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'golden-papyrus', roundId: dbData.roundId }),
    });
    const del2Data = await del2.json();
    assert.equal(del2Data.alreadyDelivered, true);
  } finally {
    registerMockEngine('house-of-ra', null);
    registerMockEngine('golden-papyrus', null);
  }
});

test('v5: MisticPay live adapter (Basic Auth, projectWebhook, spoofed webhook blocked, verified check credit & idempotency)', async () => {
  const prevId = config.PAYMENTS.misticpayClientId;
  const prevSecret = config.PAYMENTS.misticpayClientSecret;
  const realFetch = global.fetch;

  config.PAYMENTS.misticpayClientId = 'pk_test_123';
  config.PAYMENTS.misticpayClientSecret = 'sk_test_456';

  let misticStatus = 'PENDENTE';
  let capturedCreateBody = null;
  let capturedAuthHeader = null;

  global.fetch = async (url, opts) => {
    const s = String(url);
    if (s.includes('/transactions/create')) {
      capturedAuthHeader = opts.headers.Authorization;
      capturedCreateBody = JSON.parse(opts.body);
      return new Response(
        JSON.stringify({
          transactionId: capturedCreateBody.transactionId,
          qrCode: '000201LIVEQRTEST',
          qrCodeBase64: 'iVBORw0KGgoAAAANSUhEUg==',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (s.includes('/transactions/check')) {
      return new Response(
        JSON.stringify({
          transactionId: capturedCreateBody?.transactionId,
          status: misticStatus,
          value: 5.0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(url, opts);
  };

  try {
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: { email: 'mistic@xplay.test', password: 'password123', preferredCurrency: 'BRL' },
    });
    assert.equal(reg.status, 201);
    const token = reg.data.token;

    // Missing CPF / Name in live mode is rejected (400)
    const missingKyc = await req('/api/payments/deposit', {
      method: 'POST',
      token,
      body: { currency: 'BRL', amount: 5 },
    });
    assert.equal(missingKyc.status, 400);

    // Real R$ 5 test deposit succeeds with Basic Auth + isolated projectWebhook
    const dep = await req('/api/payments/deposit', {
      method: 'POST',
      token,
      body: { currency: 'BRL', amount: 5, fullName: 'João da Silva', cpf: '529.982.247-25' },
    });
    assert.equal(dep.status, 201);
    assert.equal(dep.data.payment.provider, 'misticpay');
    assert.ok(dep.data.providerPayload.qrBase64.startsWith('data:image/png;base64,'));
    assert.equal(capturedAuthHeader, `Basic ${Buffer.from('pk_test_123:sk_test_456').toString('base64')}`);
    assert.equal(capturedCreateBody.projectWebhook, 'https://xplay.orbia.live/api/webhooks/misticpay');
    assert.match(capturedCreateBody.transactionId, /^xplay-pay-/);

    const txId = dep.data.payment.externalReference;

    // Spoofed webhook saying COMPLETO MUST NOT credit while /transactions/check returns PENDENTE
    const spoof = await req('/api/webhooks/misticpay', {
      method: 'POST',
      body: { transactionId: txId, status: 'COMPLETO', value: 5.0 },
    });
    assert.equal(spoof.status, 200);
    assert.equal(spoof.data.verifiedStatus, 'pending');
    assert.equal((await req('/api/wallet/balance?currency=BRL', { token })).data.balance, 0);

    // Once /transactions/check returns COMPLETO, webhook credits balance exactly once
    misticStatus = 'COMPLETO';
    const ok1 = await req('/api/webhooks/misticpay', {
      method: 'POST',
      body: { transactionId: txId, status: 'COMPLETO' },
    });
    assert.equal(ok1.status, 200);
    assert.equal(ok1.data.verifiedStatus, 'completed');
    assert.equal((await req('/api/wallet/balance?currency=BRL', { token })).data.balance, 5);

    const ok2 = await req('/api/webhooks/misticpay', {
      method: 'POST',
      body: { transactionId: txId, status: 'COMPLETO' },
    });
    assert.equal(ok2.data.alreadyProcessed, true);
    assert.equal((await req('/api/wallet/balance?currency=BRL', { token })).data.balance, 5);
  } finally {
    global.fetch = realFetch;
    config.PAYMENTS.misticpayClientId = prevId;
    config.PAYMENTS.misticpayClientSecret = prevSecret;
  }
});

test('v5: house-safe R$ 20 bonus, IP guard, pkg_50 30x rollover, KYC withdraw escrow, affiliates, wheel, cashback & leaderboard', async () => {
  // 1) Admin login
  const adminLogin = await req('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  const adminToken = adminLogin.data.token;

  // 2) Create Referrer account with R$ 20 welcome bonus (25x = R$ 500 rollover)
  const refReg = await req('/api/auth/register', {
    method: 'POST',
    body: { email: 'referrer@xplay.test', password: 'password123', welcomeReward: true, preferredCurrency: 'BRL' },
  });
  assert.equal(refReg.status, 201);
  assert.equal(refReg.data.welcomeBonusCredited, 20);
  assert.equal(refReg.data.balances.BRL, 20);
  assert.equal(refReg.data.user.bonusWageringRemaining, 500);
  assert.match(refReg.data.user.referralCode, /^XP[A-Z0-9]{6}$/);
  const refCode = refReg.data.user.referralCode;
  const refToken = refReg.data.token;

  // 3) Duplicate signup on SAME IP must NOT receive a second free R$ 20 welcome bonus
  const dupReg = await req('/api/auth/register', {
    method: 'POST',
    body: { email: 'dup.ip@xplay.test', password: 'password123', welcomeReward: true, preferredCurrency: 'BRL' },
  });
  assert.equal(dupReg.status, 201);
  assert.equal(dupReg.data.welcomeBonusCredited, 0);
  assert.equal(dupReg.data.bonusBlockedByIp, true);
  assert.equal(dupReg.data.balances.BRL, 0);

  // 4) Clear IP hash of referrer so invited user test simulates distinct IP
  const db = getDb();
  db.prepare('UPDATE users SET signup_ip_hash = ? WHERE id = ?').run('other-ip-hash', refReg.data.user.id);

  // 5) Invited user registers with ?ref=CODE
  const invReg = await req('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'invited@xplay.test',
      password: 'password123',
      referralCode: refCode,
      preferredCurrency: 'BRL',
    },
  });
  assert.equal(invReg.status, 201);
  const invToken = invReg.data.token;

  // 6) Package catalog check (pkg_50: 50 -> 150, 30x rollover = 3000)
  const pkgs = await req('/api/payments/packages?currency=BRL');
  const pkg50 = pkgs.data.packages.find((p) => p.id === 'pkg_50');
  assert.equal(pkg50.paid, 50);
  assert.equal(pkg50.bonus, 100);
  assert.equal(pkg50.rolloverMultiplier, 30);
  assert.equal(pkg50.rolloverTarget, 3000);

  // 7) Invited user buys pkg_50 via sandbox completion -> triggers R$ 5 CPA for referrer
  const dep = await req('/api/payments/deposit', {
    method: 'POST',
    token: invToken,
    body: { currency: 'BRL', packageId: 'pkg_50', fullName: 'Maria Teste', cpf: '529.982.247-25' },
  });
  assert.equal(dep.status, 201);
  const conf = await req(`/api/payments/sandbox/complete/${dep.data.payment.id}`, { method: 'POST', token: invToken });
  assert.equal(conf.status, 200);
  assert.equal(conf.data.balances.BRL, 150);

  // 8) Losing real slot spin decrements rollover AND triggers 15% RevShare commission for referrer
  registerMockEngine('house-of-ra', {
    playRound() { return { baseSpin: { grid: [], totalWin: 0 }, totalWin: 0 }; },
  });
  try {
    const sp = await req('/api/game/spin', {
      method: 'POST',
      token: invToken,
      body: { game: 'house-of-ra', key: 'v5-revshare-spin-001', betCents: 1000, play: { type: 'base' } },
    });
    assert.equal(sp.status, 200);
    // Rollover: 3000 - 10 = 2990
    const profAfter = await req('/api/profile', { token: invToken });
    assert.equal(profAfter.data.user.bonusWageringRemaining, 2990);

    // Referrer should have R$ 5.00 CPA + R$ 1.50 (15% of R$ 10 loss) = R$ 6.50 available (< R$ 20 min claim)
    const aff = await req('/api/affiliates/me', { token: refToken });
    assert.equal(aff.status, 200);
    assert.equal(aff.data.stats.qualifiedDepositors, 1);
    assert.equal(aff.data.stats.availableCommission, 6.5);
    const badClaim = await req('/api/affiliates/claim', { method: 'POST', token: refToken });
    assert.equal(badClaim.status, 400);

    // Seed enough commission to test claim >= R$ 20
    db.prepare(
      `INSERT INTO affiliate_commissions (referrer_id, referred_user_id, kind, currency, amount_cents, reference, status, created_at)
       VALUES (?, ?, 'revshare', 'BRL', 2000, 'seed-aff-20', 'available', ?)`
    ).run(refReg.data.user.id, invReg.data.user.id, config.nowISO());
    const goodClaim = await req('/api/affiliates/claim', { method: 'POST', token: refToken });
    assert.equal(goodClaim.status, 200);
    assert.equal(goodClaim.data.claimed, 26.5);
  } finally {
    registerMockEngine('house-of-ra', null);
  }

  // 9) Manual KYC Withdraw gates:
  const kycValid = {
    currency: 'BRL',
    amount: 100,
    destination: 'maria@xplay.test',
    fullName: 'Maria da Silva',
    cpf: '529.982.247-25',
    email: 'maria@xplay.test',
    address: 'Rua das Flores, 123, Lisboa',
    whatsapp: '+351912345678',
  };
  // Blocked: below R$ 100 minimum
  assert.equal((await req('/api/payments/withdraw', { method: 'POST', token: invToken, body: { ...kycValid, amount: 50 } })).status, 400);
  // Blocked: remaining rollover > 0
  const rollBlocked = await req('/api/payments/withdraw', { method: 'POST', token: invToken, body: kycValid });
  assert.equal(rollBlocked.status, 400);
  assert.match(rollBlocked.data.message, /rollover/i);
  // Blocked: missing real deposit
  const noDepReg = await req('/api/auth/register', { method: 'POST', body: { email: 'nodep@xplay.test', password: 'password123' } });
  const noDepWd = await req('/api/payments/withdraw', { method: 'POST', token: noDepReg.data.token, body: kycValid });
  assert.equal(noDepWd.status, 400);
  assert.match(noDepWd.data.message, /depósito real/i);
  // Blocked: missing KYC address
  const badKyc = await req('/api/payments/withdraw', { method: 'POST', token: invToken, body: { ...kycValid, address: '' } });
  assert.equal(badKyc.status, 400);

  // Clear rollover for invited user -> valid KYC withdraw enters pending escrow; admin reject refunds
  db.prepare('UPDATE users SET bonus_wagering_remaining_cents = 0 WHERE id = ?').run(invReg.data.user.id);
  const beforeWd = (await req('/api/wallet/balance?currency=BRL', { token: invToken })).data.balance;
  const wd = await req('/api/payments/withdraw', { method: 'POST', token: invToken, body: kycValid });
  assert.equal(wd.status, 201);
  assert.equal(wd.data.payment.status, 'pending');
  assert.equal(wd.data.payment.meta.manualApproval, true);
  assert.equal(wd.data.payment.meta.kyc.address, kycValid.address);
  assert.equal(Number((beforeWd - 100).toFixed(2)), wd.data.balance);

  const rej = await req(`/api/admin/payments/${wd.data.payment.id}/reject`, {
    method: 'POST',
    token: adminToken,
    body: { reason: 'kyc_incompleto' },
  });
  assert.equal(rej.status, 200);
  assert.equal(rej.data.payment.status, 'refunded');
  assert.equal((await req('/api/wallet/balance?currency=BRL', { token: invToken })).data.balance, beforeWd);

  // 10) Daily Wheel (1st spin OK, immediate 2nd spin 429)
  const w1 = await req('/api/growth/wheel/spin', { method: 'POST', token: invToken, body: {} });
  assert.equal(w1.status, 200);
  assert.ok(w1.data.prizeLabel);
  const w2 = await req('/api/growth/wheel/spin', { method: 'POST', token: invToken, body: {} });
  assert.equal(w2.status, 429);

  // 11) Weekly Cashback & Leaderboard
  const cbList = await req('/api/bonuses?currency=BRL', { token: invToken });
  assert.equal(cbList.status, 200);
  assert.ok(cbList.data.bonuses.some((b) => b.code === 'WEEKLY_CASHBACK'));

  const lb = await req('/api/growth/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.data.leaders));

  // 12) Password reset flow (Resend dry-run)
  const forgot = await req('/api/auth/forgot-password', { method: 'POST', body: { email: 'invited@xplay.test' } });
  assert.equal(forgot.status, 200);
  const knownCode = '654321';
  const codeHash = crypto.createHash('sha256').update(knownCode).digest('hex');
  db.prepare('UPDATE password_resets SET code_hash = ? WHERE user_id = ? AND used = 0').run(codeHash, invReg.data.user.id);
  const reset = await req('/api/auth/reset-password', {
    method: 'POST',
    body: { email: 'invited@xplay.test', code: knownCode, newPassword: 'newPassword!2026' },
  });
  assert.equal(reset.status, 200);
  const relogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'invited@xplay.test', password: 'newPassword!2026' },
  });
  assert.equal(relogin.status, 200);
});

test('v7: quick-start guest auth, link-account, and clean bonus descriptions', async () => {
  const db = getDb();
  // Clear prior test IP hashes so quick-start simulates a fresh IP for the R$ 20 bonus
  db.prepare("UPDATE users SET signup_ip_hash = 'other-ip-v7' WHERE signup_ip_hash IS NOT NULL").run();

  // 1) Quick-start without email/password -> R$ 20 bonus credited + valid session cookie
  const qsResp = await fetch(`${baseUrl}/api/auth/quick-start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preferredCurrency: 'BRL', welcomeReward: true }),
  });
  assert.equal(qsResp.status, 201);
  const setCookie = qsResp.headers.get('set-cookie') || '';
  assert.match(setCookie, /orbia_session=/);
  const cookiePair = setCookie.split(';')[0];
  const qs = await qsResp.json();
  assert.ok(qs.token);
  assert.equal(qs.welcomeBonusCredited, 20);
  assert.equal(qs.bonusBlockedByIp, false);
  assert.equal(qs.balances.BRL, 20);
  assert.equal(qs.user.isGuest, true);
  assert.match(qs.user.email, /^quick\.[a-f0-9]+@guest\.orbia\.local$/);
  assert.equal(qs.user.bonusWageringRemaining, 500);

  // Verify cookie authenticates /api/profile
  const profCookie = await req('/api/profile', { headers: { Cookie: cookiePair } });
  assert.equal(profCookie.status, 200);
  assert.equal(profCookie.data.user.id, qs.user.id);
  assert.equal(profCookie.data.user.isGuest, true);

  // Verify /api/bonuses descriptions omit explicit rollover and minimum strings
  const bonusesResp = await req('/api/bonuses?currency=BRL', { token: qs.token });
  assert.equal(bonusesResp.status, 200);
  for (const b of bonusesResp.data.bonuses) {
    assert.doesNotMatch(b.description, /rollover/i);
    assert.doesNotMatch(b.description, /mín\./i);
  }

  // 2) Link-account upgrades guest to full user with real email/password
  const linkResp = await req('/api/auth/link-account', {
    method: 'POST',
    token: qs.token,
    body: {
      email: 'linked.v7@xplay.test',
      password: 'linkedPassword123',
      username: 'jogadorv7',
    },
  });
  assert.equal(linkResp.status, 200);
  assert.equal(linkResp.data.ok, true);
  assert.ok(linkResp.data.token);
  assert.equal(linkResp.data.user.isGuest, false);
  assert.equal(linkResp.data.user.email, 'linked.v7@xplay.test');
  assert.equal(linkResp.data.user.username, 'jogadorv7');
  assert.equal(linkResp.data.balances.BRL, 20);

  // Re-linking an already linked account is rejected (400)
  const relink = await req('/api/auth/link-account', {
    method: 'POST',
    token: linkResp.data.token,
    body: { email: 'another@xplay.test', password: 'password123' },
  });
  assert.equal(relink.status, 400);

  // 3) Login with newly linked email & password succeeds
  const login = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'linked.v7@xplay.test', password: 'linkedPassword123' },
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.id, qs.user.id);
  assert.equal(login.data.user.isGuest, false);
  assert.equal(login.data.balances.BRL, 20);
});

test('backup-sqlite.js creates verified snapshot', () => {
  const bkDir = path.join(tmpDir, 'bks');
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'backup-sqlite.js'), dbFile, bkDir], {
    encoding: 'utf8',
  });
  const parsed = JSON.parse(out.trim());
  assert.equal(parsed.status, 'ok');
  assert.ok(fs.existsSync(parsed.backup));
  assert.ok(parsed.size_bytes > 0);
  assert.ok(getDb());
});
