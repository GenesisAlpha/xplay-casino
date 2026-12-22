'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbia-test-'));
const dbFile = path.join(tmpDir, 'test.db');

process.env.NODE_ENV = 'test';
process.env.DB_PATH = dbFile;
process.env.JWT_SECRET = 'test-secret-with-more-than-24-characters-ok';
process.env.ALLOW_DEMO_PAYMENTS = 'true';
process.env.PIXGO_WEBHOOK_SECRET = 'test-pixgo-webhook-secret-2026';
process.env.APP_URL = 'http://localhost:0';
process.env.CORS_ORIGINS = 'https://jogos.orbia.live';

const { start } = require('../server');
const { closeDb, getDb } = require('../src/db');
const { registerMockEngine } = require('../src/slots/catalog');

let baseUrl = '';
let server = null;

async function req(p, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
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

test('health & catalog endpoints respond ok', async () => {
  const h = await req('/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.data.status, 'ok');
  assert.equal(h.data.service, 'orbia-casino');

  const g = await req('/api/games');
  assert.equal(g.status, 200);
  assert.equal(g.data.games.length, 5);

  const sl = await req('/api/slots');
  assert.equal(sl.status, 200);
  assert.equal(sl.data.slots.length, 12);

  // Regression: player-facing shell/manifest must NOT expose payment gateway names
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const manifestJson = fs.readFileSync(path.join(__dirname, '..', 'public', 'manifest.json'), 'utf8');
  for (const forbidden of [/pixgo/i, /stripe/i, /fallback/i]) {
    assert.doesNotMatch(indexHtml, forbidden);
    assert.doesNotMatch(manifestJson, forbidden);
  }

  const html = await fetch(`${baseUrl}/`);
  assert.equal(html.status, 200);
  const text = await html.text();
  assert.match(text, /Orbia Casino/);

  // /play/:slug/ must NOT trigger a 301 self-redirect loop
  const playRes = await fetch(`${baseUrl}/play/house-of-ra/`, { redirect: 'manual' });
  assert.notEqual(playRes.status, 301);
  const playNoSlash = await fetch(`${baseUrl}/play/house-of-ra`, { redirect: 'manual' });
  assert.equal(playNoSlash.status, 301);
  assert.equal(playNoSlash.headers.get('location'), '/play/house-of-ra/');
});

test('cookie auth and RGS slot protocol (session, spin, idempotency, held bonus & deliver)', async () => {
  // Login and capture orbia_session cookie
  const loginResp = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'demo', password: 'demo123' }),
  });
  assert.equal(loginResp.status, 200);
  const setCookie = loginResp.headers.get('set-cookie') || '';
  assert.match(setCookie, /orbia_session=/);
  const cookieHeader = setCookie.split(';')[0];

  // Register deterministic mock engines for test isolation
  registerMockEngine('house-of-ra', {
    playRound() {
      return { baseSpin: { grid: [], totalWin: 2 }, totalWin: 2 };
    },
  });
  registerMockEngine('golden-papyrus', {
    playRound() {
      return { baseSpin: { grid: [], totalWin: 1 }, bonus: { spins: [], totalWin: 10 }, totalWin: 11 };
    },
  });

  try {
    // 1) Session works strictly with Cookie (no Authorization header)
    const sResp = await fetch(`${baseUrl}/api/game/session?game=house-of-ra`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(sResp.status, 200);
    const sData = await sResp.json();
    const startBal = sData.balanceCents;
    assert.equal(sData.pending, null);

    // 2) Normal spin + idempotent replay
    const key1 = 'idem-test-key-001';
    const sp1 = await fetch(`${baseUrl}/api/game/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'house-of-ra', key: key1, betCents: 100, play: { type: 'base' } }),
    });
    const d1 = await sp1.json();
    assert.equal(sp1.status, 200);
    assert.equal(d1.ok, true);
    assert.equal(d1.held, false);
    assert.equal(d1.winCents, 200);
    assert.equal(d1.balanceCents, startBal + 100);

    const sp1Replay = await fetch(`${baseUrl}/api/game/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'house-of-ra', key: key1, betCents: 100, play: { type: 'base' } }),
    });
    const d1r = await sp1Replay.json();
    assert.equal(sp1Replay.status, 200);
    assert.equal(d1r.replay, true);
    assert.equal(d1r.balanceCents, startBal + 100);

    // 3) Bonus spin holds win until /api/game/deliver
    const preBonusBal = d1.balanceCents;
    const spBonus = await fetch(`${baseUrl}/api/game/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'golden-papyrus', key: 'idem-bonus-001', betCents: 100, play: { type: 'base' } }),
    });
    const dbData = await spBonus.json();
    assert.equal(spBonus.status, 200);
    assert.equal(dbData.held, true);
    assert.equal(dbData.winCents, 1100);
    assert.equal(dbData.balanceCents, preBonusBal - 100);

    // New spin is blocked while bonus is held
    const spBlocked = await fetch(`${baseUrl}/api/game/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'golden-papyrus', key: 'idem-bonus-002', betCents: 100, play: { type: 'base' } }),
    });
    assert.equal(spBlocked.status, 409);

    // Deliver credits win exactly once (idempotent)
    const del1 = await fetch(`${baseUrl}/api/game/deliver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'golden-papyrus', roundId: dbData.roundId }),
    });
    const del1Data = await del1.json();
    assert.equal(del1.status, 200);
    assert.equal(del1Data.balanceCents, preBonusBal - 100 + 1100);

    const del2 = await fetch(`${baseUrl}/api/game/deliver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ game: 'golden-papyrus', roundId: dbData.roundId }),
    });
    const del2Data = await del2.json();
    assert.equal(del2Data.alreadyDelivered, true);
    assert.equal(del2Data.balanceCents, preBonusBal - 100 + 1100);
  } finally {
    registerMockEngine('house-of-ra', null);
    registerMockEngine('golden-papyrus', null);
  }
});

test('auth, bonus, multi-currency wallet, PIXGO/Stripe sandbox & idempotency', async () => {
  const reg = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'tester1', email: 'tester1@orbia.test', password: 'password123', preferredCurrency: 'BRL' },
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.token);
  const token = reg.data.token;

  // Reject tampered token
  const bad = await req('/api/profile', { token: token.slice(0, -2) + 'xx' });
  assert.equal(bad.status, 401);

  // Claim welcome bonus once (idempotent protection)
  const b1 = await req('/api/bonuses/claim', { method: 'POST', token, body: { code: 'WELCOME100', currency: 'BRL' } });
  assert.equal(b1.status, 200);
  assert.equal(b1.data.balance, 100);
  const b2 = await req('/api/bonuses/claim', { method: 'POST', token, body: { code: 'WELCOME100', currency: 'BRL' } });
  assert.equal(b2.status, 409);

  // Payment methods per currency
  const brlMethods = await req('/api/payments/methods?currency=BRL');
  assert.equal(brlMethods.data.methods[0].id, 'pixgo');
  const eurMethods = await req('/api/payments/methods?currency=EUR');
  assert.equal(eurMethods.data.methods[0].id, 'stripe');

  // PIXGO sandbox deposit + double confirmation must NOT double-credit
  const dep = await req('/api/payments/deposit', {
    method: 'POST',
    token,
    body: { currency: 'BRL', amount: 50, provider: 'pixgo' },
  });
  assert.equal(dep.status, 201);
  assert.equal(dep.data.payment.status, 'pending');
  assert.ok(dep.data.payment.pixCode);
  assert.ok(dep.data.providerPayload.qrSvg);

  const c1 = await req(`/api/payments/sandbox/complete/${dep.data.payment.id}`, { method: 'POST', token });
  assert.equal(c1.status, 200);
  assert.equal(c1.data.balance, 150);
  const c2 = await req(`/api/payments/sandbox/complete/${dep.data.payment.id}`, { method: 'POST', token });
  assert.equal(c2.status, 200);
  assert.equal(c2.data.alreadyProcessed, true);
  assert.equal(c2.data.balance, 150);

  // Stripe sandbox deposit in EUR
  const eDep = await req('/api/payments/deposit', {
    method: 'POST',
    token,
    body: { currency: 'EUR', amount: 25, provider: 'stripe' },
  });
  assert.equal(eDep.status, 201);
  const eConf = await req(`/api/payments/sandbox/complete/${eDep.data.payment.id}`, { method: 'POST', token });
  assert.equal(eConf.data.balances.EUR, 25);

  // Non-admin cannot access admin endpoints
  const admBlocked = await req('/api/admin/overview', { token });
  assert.equal(admBlocked.status, 403);
});

test('all 6 provably fair games run and verify deterministically', async () => {
  const login = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'demo', password: 'demo123' },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  // Slots
  const slot = await req('/api/games/slots/spin', { method: 'POST', token, body: { stake: 5, currency: 'BRL' } });
  assert.equal(slot.status, 200);
  assert.equal(slot.data.grid.length, 9);

  // Dice
  const dice = await req('/api/games/dice/roll', { method: 'POST', token, body: { stake: 2, currency: 'BRL', target: 50, condition: 'under' } });
  assert.equal(dice.status, 200);
  assert.ok(dice.data.roll >= 0 && dice.data.roll < 100);

  // Plinko
  const plinko = await req('/api/games/plinko/drop', { method: 'POST', token, body: { stake: 2, currency: 'BRL', rows: 12, risk: 'medium' } });
  assert.equal(plinko.status, 200);
  assert.equal(plinko.data.path.length, 12);

  // Roulette
  const roul = await req('/api/games/roulette/spin', { method: 'POST', token, body: { stake: 2, currency: 'BRL', betType: 'red' } });
  assert.equal(roul.status, 200);
  assert.ok(roul.data.number >= 0 && roul.data.number <= 36);

  // Mines start -> reveal or bust
  const ms = await req('/api/games/mines/start', { method: 'POST', token, body: { stake: 2, currency: 'BRL', minesCount: 3 } });
  assert.equal(ms.status, 200);
  const mr = await req('/api/games/mines/reveal', { method: 'POST', token, body: { sessionId: ms.data.sessionId, tile: 0 } });
  assert.equal(mr.status, 200);
  if (mr.data.status === 'active') {
    const mc = await req('/api/games/mines/cashout', { method: 'POST', token, body: { sessionId: ms.data.sessionId } });
    assert.equal(mc.status, 200);
    assert.equal(mc.data.status, 'cashed_out');
  }

  // Crash start -> cashout/status
  const cs = await req('/api/games/crash/start', { method: 'POST', token, body: { stake: 2, currency: 'BRL', autoCashout: 2.0 } });
  assert.equal(cs.status, 200);
  const co = await req('/api/games/crash/cashout', { method: 'POST', token, body: { sessionId: cs.data.sessionId } });
  assert.equal(co.status, 200);
  assert.ok(['cashed_out', 'lost'].includes(co.data.status));

  // Rotate fairness seed and verify deterministic dice roll
  const rot = await req('/api/fairness/rotate', { method: 'POST', token, body: {} });
  assert.equal(rot.status, 200);
  assert.ok(rot.data.revealed.serverSeed);
  const vf = await req('/api/fairness/verify', {
    method: 'POST',
    body: {
      gameType: 'dice',
      serverSeed: rot.data.revealed.serverSeed,
      clientSeed: rot.data.revealed.clientSeed,
      nonce: dice.data.fairness.nonce,
      params: { target: 50, condition: 'under' },
    },
  });
  assert.equal(vf.status, 200);
  assert.equal(vf.data.result.roll, dice.data.roll);
});

test('withdraw and admin reject refunds balance', async () => {
  const adminLogin = await req('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  const userLogin = await req('/api/auth/login', { method: 'POST', body: { username: 'demo', password: 'demo123' } });
  const userToken = userLogin.data.token;
  const before = (await req('/api/wallet/balance?currency=BRL', { token: userToken })).data.balance;

  const wd = await req('/api/payments/withdraw', {
    method: 'POST',
    token: userToken,
    body: { currency: 'BRL', amount: 25, method: 'pixgo', destination: 'demo@orbia.live' },
  });
  assert.equal(wd.status, 201);
  assert.equal(Number((before - 25).toFixed(2)), wd.data.balance);

  const rej = await req(`/api/admin/payments/${wd.data.payment.id}/reject`, {
    method: 'POST',
    token: adminToken,
    body: { reason: 'teste_estorno' },
  });
  assert.equal(rej.status, 200);
  assert.equal(rej.data.payment.status, 'refunded');

  const after = (await req('/api/wallet/balance?currency=BRL', { token: userToken })).data.balance;
  assert.equal(after, before);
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

test('v4: simplified register, welcomeReward, pkg_50 bonus + rollover, official PixGo webhook & password reset', async () => {
  const crypto = require('node:crypto');

  // 1) Official packages endpoint
  const pkgs = await req('/api/payments/packages?currency=BRL');
  assert.equal(pkgs.status, 200);
  assert.equal(pkgs.data.packages.length, 4);
  const pkg50 = pkgs.data.packages.find((p) => p.id === 'pkg_50');
  assert.equal(pkg50.paid, 50);
  assert.equal(pkg50.bonus, 100);
  assert.equal(pkg50.total, 150);

  // 2) Simplified registration (email + password only, auto username + welcomeReward)
  const reg = await req('/api/auth/register', {
    method: 'POST',
    body: { email: 'vip.v4@orbia.test', password: 'password123', welcomeReward: true, preferredCurrency: 'BRL' },
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.user.username.length >= 3);
  assert.equal(reg.data.welcomeBonusCredited, 10);
  assert.equal(reg.data.balances.BRL, 10);
  assert.equal(reg.data.user.bonusWageringRemaining, 50); // 10 * 5x
  const token = reg.data.token;

  // 3) Buy pkg_50 with valid CPF (generated valid check digits for 52998224725)
  const dep = await req('/api/payments/deposit', {
    method: 'POST',
    token,
    body: { currency: 'BRL', packageId: 'pkg_50', cpf: '529.982.247-25' },
  });
  assert.equal(dep.status, 201);
  assert.equal(dep.data.payment.amount, 50);
  assert.equal(dep.data.payment.bonusAmount, 100);
  const extRef = dep.data.payment.externalReference;
  const payId = dep.data.payment.id;

  // Profile exposes masked CPF only
  const prof = await req('/api/profile', { token });
  assert.equal(prof.data.user.hasCpf, true);
  assert.equal(prof.data.user.cpfMasked, '***.***.***-25');

  // 4) Official PixGo webhook HMAC-SHA256("${timestamp}.${rawBody}")
  const whBody = JSON.stringify({ event: 'payment.completed', payment_id: extRef });
  const ts = String(Math.floor(Date.now() / 1000));
  const goodSig = crypto
    .createHmac('sha256', process.env.PIXGO_WEBHOOK_SECRET)
    .update(`${ts}.${whBody}`)
    .digest('hex');

  const badWh = await fetch(`${baseUrl}/api/webhooks/pixgo`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Timestamp': ts,
      'X-Webhook-Signature': 'deadbeef',
    },
    body: whBody,
  });
  assert.equal(badWh.status, 401);

  const okWh = await fetch(`${baseUrl}/api/webhooks/pixgo`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Event': 'payment.completed',
      'X-Webhook-Timestamp': ts,
      'X-Webhook-Signature': goodSig,
    },
    body: whBody,
  });
  assert.equal(okWh.status, 200);
  const okData = await okWh.json();
  assert.equal(okData.received, true);

  // Replay webhook must NOT double-credit
  const replayWh = await fetch(`${baseUrl}/api/webhooks/pixgo`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Event': 'payment.completed',
      'X-Webhook-Timestamp': ts,
      'X-Webhook-Signature': goodSig,
    },
    body: whBody,
  });
  const replayData = await replayWh.json();
  assert.equal(replayData.alreadyProcessed, true);

  // Balance: 10 (welcome) + 50 (paid) + 100 (bonus) = 160
  const st = await req(`/api/payments/${payId}/status`, { token });
  assert.equal(st.status, 200);
  assert.equal(st.data.status, 'completed');
  assert.equal(st.data.balances.BRL, 160);

  // Rollover incremented by 100 * 5 = 500 -> total 550; placing a 5 BRL bet decrements to 545
  const preBetProf = await req('/api/profile', { token });
  assert.equal(preBetProf.data.user.bonusWageringRemaining, 550);
  const dice = await req('/api/games/dice/roll', {
    method: 'POST',
    token,
    body: { stake: 5, currency: 'BRL', target: 50, condition: 'under' },
  });
  assert.equal(dice.status, 200);
  const postBetProf = await req('/api/profile', { token });
  assert.equal(postBetProf.data.user.bonusWageringRemaining, 545);

  // 5) Password reset flow (Resend dry-run)
  const forgot = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'vip.v4@orbia.test' },
  });
  assert.equal(forgot.status, 200);
  // Seed known reset code hash in DB to test reset verification
  const db = getDb();
  const knownCode = '654321';
  const codeHash = crypto.createHash('sha256').update(knownCode).digest('hex');
  db.prepare('UPDATE password_resets SET code_hash = ? WHERE user_id = ? AND used = 0').run(
    codeHash,
    reg.data.user.id
  );
  const reset = await req('/api/auth/reset-password', {
    method: 'POST',
    body: { email: 'vip.v4@orbia.test', code: knownCode, newPassword: 'newPassword!2026' },
  });
  assert.equal(reset.status, 200);
  const relogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'vip.v4@orbia.test', password: 'newPassword!2026' },
  });
  assert.equal(relogin.status, 200);
  assert.ok(relogin.data.token);
});
