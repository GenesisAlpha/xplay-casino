/* ============================================================================
   Orbia Casino v3 — Studio Slots & Provably Fair Originals SPA
   ============================================================================ */
(function () {
  'use strict';

  const TOKEN_KEY = 'orbia_token';
  const CURR_KEY = 'orbia_currency';

  // Crisp inline SVG covers for the 5 Orbia Originals (no giant emojis!)
  const ORIGINAL_SVGS = {
    crash: `
      <svg viewBox="0 0 320 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="ocbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e1305"/><stop offset="100%" stop-color="#090d16"/></linearGradient>
          <linearGradient id="ocln" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#fde68a"/></linearGradient>
        </defs>
        <rect width="320" height="240" fill="url(#ocbg)"/>
        <g stroke="rgba(255,255,255,0.06)" stroke-width="1">
          <line x1="0" y1="60" x2="320" y2="60"/><line x1="0" y1="120" x2="320" y2="120"/><line x1="0" y1="180" x2="320" y2="180"/>
          <line x1="80" y1="0" x2="80" y2="240"/><line x1="160" y1="0" x2="160" y2="240"/><line x1="240" y1="0" x2="240" y2="240"/>
        </g>
        <path d="M24 202 Q130 190 205 128 T282 42 L282 202 Z" fill="rgba(245,184,46,0.16)"/>
        <path d="M24 202 Q130 190 205 128 T282 42" fill="none" stroke="url(#ocln)" stroke-width="6" stroke-linecap="round"/>
        <circle cx="282" cy="42" r="10" fill="#ffd363"/>
        <circle cx="282" cy="42" r="20" fill="rgba(255,211,99,0.22)"/>
        <text x="28" y="64" fill="#ffd363" font-family="JetBrains Mono,monospace" font-weight="800" font-size="30">14.2×</text>
      </svg>`,
    mines: `
      <svg viewBox="0 0 320 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="ombg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#05261c"/><stop offset="100%" stop-color="#090d16"/></linearGradient>
          <linearGradient id="omgem" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#6ee7b7"/><stop offset="100%" stop-color="#059669"/></linearGradient>
        </defs>
        <rect width="320" height="240" fill="url(#ombg)"/>
        <g transform="translate(82,42)">
          <rect x="0" y="0" width="46" height="46" rx="10" fill="#132232" stroke="rgba(255,255,255,0.12)"/>
          <rect x="55" y="0" width="46" height="46" rx="10" fill="#093326" stroke="#10b981"/>
          <polygon points="78,9 92,23 78,37 64,23" fill="url(#omgem)"/>
          <rect x="110" y="0" width="46" height="46" rx="10" fill="#132232" stroke="rgba(255,255,255,0.12)"/>
          <rect x="0" y="55" width="46" height="46" rx="10" fill="#093326" stroke="#10b981"/>
          <polygon points="23,64 37,78 23,92 9,78" fill="url(#omgem)"/>
          <rect x="55" y="55" width="46" height="46" rx="10" fill="#2d0f16" stroke="#ef4444"/>
          <circle cx="78" cy="78" r="11" fill="#ef4444"/><line x1="78" y1="62" x2="84" y2="57" stroke="#fde68a" stroke-width="3" stroke-linecap="round"/>
          <rect x="110" y="55" width="46" height="46" rx="10" fill="#093326" stroke="#10b981"/>
          <polygon points="133,64 147,78 133,92 119,78" fill="url(#omgem)"/>
          <rect x="0" y="110" width="46" height="46" rx="10" fill="#132232" stroke="rgba(255,255,255,0.12)"/>
          <rect x="55" y="110" width="46" height="46" rx="10" fill="#132232" stroke="rgba(255,255,255,0.12)"/>
          <rect x="110" y="110" width="46" height="46" rx="10" fill="#093326" stroke="#10b981"/>
          <polygon points="133,119 147,133 133,147 119,133" fill="url(#omgem)"/>
        </g>
      </svg>`,
    dice: `
      <svg viewBox="0 0 320 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="odbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#07223a"/><stop offset="100%" stop-color="#090d16"/></linearGradient>
        </defs>
        <rect width="320" height="240" fill="url(#odbg)"/>
        <rect x="34" y="148" width="252" height="18" rx="9" fill="#162235" stroke="rgba(255,255,255,0.12)"/>
        <rect x="34" y="148" width="154" height="18" rx="9" fill="#38bdf8"/>
        <rect x="186" y="136" width="6" height="42" rx="3" fill="#ffd363"/>
        <g transform="translate(118,46) rotate(-12 42 42)">
          <rect width="84" height="84" rx="18" fill="#0f2d48" stroke="#38bdf8" stroke-width="3"/>
          <circle cx="24" cy="24" r="6" fill="#e0f2fe"/><circle cx="60" cy="24" r="6" fill="#e0f2fe"/>
          <circle cx="42" cy="42" r="6" fill="#ffd363"/>
          <circle cx="24" cy="60" r="6" fill="#e0f2fe"/><circle cx="60" cy="60" r="6" fill="#e0f2fe"/>
        </g>
        <text x="208" y="102" fill="#7dd3fc" font-family="JetBrains Mono,monospace" font-weight="800" font-size="22">98%</text>
      </svg>`,
    plinko: `
      <svg viewBox="0 0 320 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="opbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e103c"/><stop offset="100%" stop-color="#090d16"/></linearGradient>
        </defs>
        <rect width="320" height="240" fill="url(#opbg)"/>
        <g fill="rgba(255,255,255,0.72)">
          <circle cx="160" cy="40" r="4"/>
          <circle cx="140" cy="68" r="4"/><circle cx="180" cy="68" r="4"/>
          <circle cx="120" cy="96" r="4"/><circle cx="160" cy="96" r="4"/><circle cx="200" cy="96" r="4"/>
          <circle cx="100" cy="124" r="4"/><circle cx="140" cy="124" r="4"/><circle cx="180" cy="124" r="4"/><circle cx="220" cy="124" r="4"/>
          <circle cx="80" cy="152" r="4"/><circle cx="120" cy="152" r="4"/><circle cx="160" cy="152" r="4"/><circle cx="200" cy="152" r="4"/><circle cx="240" cy="152" r="4"/>
        </g>
        <path d="M160 22 L150 60 L170 88 L190 116 L210 144" fill="none" stroke="rgba(245,184,46,0.45)" stroke-width="2" stroke-dasharray="4 4"/>
        <circle cx="192" cy="112" r="9" fill="#ffd363"/>
        <g transform="translate(56,184)">
          <rect x="0" y="0" width="26" height="22" rx="5" fill="#ef4444"/><rect x="30" y="0" width="26" height="22" rx="5" fill="#f59e0b"/>
          <rect x="60" y="0" width="26" height="22" rx="5" fill="#fbbf24"/><rect x="90" y="0" width="26" height="22" rx="5" fill="#94a3b8"/>
          <rect x="120" y="0" width="26" height="22" rx="5" fill="#fbbf24"/><rect x="150" y="0" width="26" height="22" rx="5" fill="#f59e0b"/>
          <rect x="180" y="0" width="26" height="22" rx="5" fill="#ef4444"/>
        </g>
      </svg>`,
    roulette: `
      <svg viewBox="0 0 320 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="orbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#330b20"/><stop offset="100%" stop-color="#090d16"/></linearGradient>
        </defs>
        <rect width="320" height="240" fill="url(#orbg)"/>
        <circle cx="160" cy="130" r="66" fill="#0d111b" stroke="#f5b82e" stroke-width="5"/>
        <g stroke-width="14" fill="none">
          <circle cx="160" cy="130" r="51" stroke="#ef4444" stroke-dasharray="18 18"/>
          <circle cx="160" cy="130" r="51" stroke="#111827" stroke-dasharray="18 18" stroke-dashoffset="18"/>
          <circle cx="160" cy="130" r="51" stroke="#10b981" stroke-dasharray="13 330" stroke-dashoffset="5"/>
        </g>
        <circle cx="160" cy="130" r="32" fill="#090d16" stroke="#f5b82e" stroke-width="2"/>
        <text x="160" y="138" text-anchor="middle" fill="#ffd363" font-family="JetBrains Mono,monospace" font-weight="800" font-size="22">36×</text>
      </svg>`,
  };

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || null,
    user: null,
    balances: { BRL: 0, EUR: 0 },
    vip: null,
    currency: localStorage.getItem(CURR_KEY) || 'BRL',
    slots: [],
    originals: [],
    packages: [],
    plinkoTables: null,
    searchQuery: '',
    feedTimer: null,
    balSyncTimer: null,
    payPollTimer: null,
    payCountdownTimer: null,
    lightfallHandle: null,
    snowHandle: null,
    pendingPackageId: null,
  };

  function stopPayTimers() {
    if (state.payPollTimer) { clearInterval(state.payPollTimer); state.payPollTimer = null; }
    if (state.payCountdownTimer) { clearInterval(state.payCountdownTimer); state.payCountdownTimer = null; }
  }

  function formatCpfInput(raw) {
    const d = String(raw || '').replace(/\D+/g, '').slice(0, 14);
    if (d.length <= 11) {
      return d
        .replace(/^(\d{3})(\d)/, '$1.$2')
        .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
        .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
    }
    return d
      .replace(/^(\d{2})(\d)/, '$1.$2')
      .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2')
      .replace(/(\d{4})(\d)/, '$1-$2');
  }

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  function esc(val) {
    return String(val ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function fmtMoney(value, currency = state.currency) {
    const curr = currency === 'EUR' ? 'EUR' : 'BRL';
    const locale = curr === 'EUR' ? 'pt-PT' : 'pt-BR';
    return new Intl.NumberFormat(locale, { style: 'currency', currency: curr }).format(Number(value || 0));
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); }
    catch { return String(iso); }
  }

  function toast(msg, type = 'info') {
    const box = $('#toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = `toast ${type === 'ok' ? 'ok' : type === 'err' ? 'err' : ''}`;
    el.textContent = String(msg || '');
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(12px)';
      setTimeout(() => el.remove(), 220);
    }, 3600);
  }

  async function api(path, { method = 'GET', body, auth = true } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (auth && state.token) headers.Authorization = `Bearer ${state.token}`;
    const resp = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.status === 401 && auth && state.token) {
      logout(false);
      openAuthModal('login');
      throw new Error('Sessão expirada. Entre novamente.');
    }
    if (!resp.ok) {
      throw new Error(data.message || data.error || `Erro HTTP ${resp.status}`);
    }
    return data;
  }

  function saveSession(token, payload) {
    state.token = token;
    localStorage.setItem(TOKEN_KEY, token);
    if (payload.user) state.user = payload.user;
    if (payload.balances) state.balances = payload.balances;
    if (payload.vip) state.vip = payload.vip;
    if (payload.user?.preferredCurrency) {
      state.currency = payload.user.preferredCurrency;
      localStorage.setItem(CURR_KEY, state.currency);
    }
    syncHeader();
  }

  function logout(redirect = true) {
    fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    state.token = null;
    state.user = null;
    state.balances = { BRL: 0, EUR: 0 };
    state.vip = null;
    localStorage.removeItem(TOKEN_KEY);
    syncHeader();
    if (redirect) {
      toast('Você saiu da sua conta.');
      navigate('/');
    }
  }

  function syncHeader() {
    const logged = Boolean(state.token && state.user);
    $('#walletPill').classList.toggle('hidden', !logged);
    $('#userChip').classList.toggle('hidden', !logged);
    $('#authButtons').classList.toggle('hidden', logged);
    $('#navAdmin').classList.toggle('hidden', !(logged && state.user.role === 'admin'));

    $$('.currency-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.curr === state.currency);
    });

    if (logged) {
      $('#topBalCurr').textContent = `Saldo ${state.currency}`;
      $('#topBalVal').textContent = fmtMoney(state.balances[state.currency] || 0, state.currency);
      $('#userNameTop').textContent = state.user.username;
      $('#userAvatar').textContent = state.user.username.slice(0, 1).toUpperCase();
    }
  }

  function setCurrency(curr) {
    state.currency = curr === 'EUR' ? 'EUR' : 'BRL';
    localStorage.setItem(CURR_KEY, state.currency);
    syncHeader();
    if (state.token) {
      api('/api/profile', { method: 'PUT', body: { preferredCurrency: state.currency } })
        .then((d) => { if (d.token) { state.token = d.token; localStorage.setItem(TOKEN_KEY, d.token); } })
        .catch(() => {});
    }
    renderRoute();
  }

  async function refreshBalance() {
    if (!state.token) return;
    try {
      const data = await api(`/api/wallet/balance?currency=${state.currency}`);
      if (data.balances) state.balances = data.balances;
      syncHeader();
    } catch (_) {}
  }

  function gameCtx() {
    return {
      esc,
      api,
      toast,
      fmtMoney,
      plinkoTables: state.plinkoTables,
      currency: () => state.currency,
      balance: (c) => state.balances[c || state.currency] || 0,
      setBalance: (c, v) => { state.balances[c || state.currency] = v; syncHeader(); },
      refreshBalance,
      isLoggedIn: () => Boolean(state.token && state.user),
      requireAuth: () => {
        if (!state.token) { openAuthModal('register'); toast('Crie sua conta grátis ou entre para jogar!'); return false; }
        return true;
      },
    };
  }

  // ── Modals ───────────────────────────────────────────────────────────────
  function openModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.remove('hidden');
    document.body.classList.add('modal-open');
  }
  function closeModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    if (id === 'depositModal') stopPayTimers();
    m.classList.add('hidden');
    if ($$('.modal-backdrop:not(.hidden)').length === 0) {
      document.body.classList.remove('modal-open');
    }
  }

  function setAuthTab(tab) {
    const isForgot = tab === 'forgot';
    const tabsEl = $('#authTabs');
    if (tabsEl) tabsEl.classList.toggle('hidden', isForgot);
    $$('[data-auth-tab]').forEach((t) => t.classList.toggle('active', t.dataset.authTab === tab));
    $('#loginForm').classList.toggle('hidden', tab !== 'login');
    $('#registerForm').classList.toggle('hidden', tab !== 'register');
    const forgotForm = $('#forgotForm');
    if (forgotForm) forgotForm.classList.toggle('hidden', !isForgot);
    $('#loginErr').classList.add('hidden');
    $('#regErr').classList.add('hidden');
    const banner = $('#regWelcomeBanner');
    if (banner) {
      banner.classList.toggle('hidden', !(tab === 'register' && window.OrbiaWelcomeSlot?.isUnlocked()));
    }
    if (isForgot) {
      $('#forgotStep2')?.classList.add('hidden');
      $('#forgotMsg')?.classList.add('hidden');
      const btn = $('#btnSubmitForgot');
      if (btn) { btn.dataset.step = '1'; btn.textContent = 'Enviar código'; }
    }
  }

  function openAuthModal(tab = 'login') {
    setAuthTab(tab);
    openModal('authModal');
  }

  async function openDepositModal(packageId = null) {
    if (!state.token) {
      if (packageId) state.pendingPackageId = packageId;
      openAuthModal('register');
      return;
    }
    openModal('depositModal');
    await mountPaymentPanel($('#depositModalBody'), { compact: true, selectedPackageId: packageId });
  }

  // ── Router ───────────────────────────────────────────────────────────────
  function getRoute() {
    const raw = location.hash.replace(/^#/, '') || '/';
    return raw.startsWith('/') ? raw : `/${raw}`;
  }

  function navigate(path) {
    location.hash = path.startsWith('/') ? path : `/${path}`;
  }

  function highlightNav(route) {
    $$('[data-nav]').forEach((a) => {
      const target = a.dataset.nav;
      const active = target === '/' ? route === '/' : route.startsWith(target);
      a.classList.toggle('active', active);
    });
    $$('[data-bnav]').forEach((b) => {
      const target = b.dataset.bnav;
      const active = target === '/' ? route === '/' : route.startsWith(target);
      b.classList.toggle('active', active);
    });
  }

  async function renderRoute() {
    window.OrbiaGamesUI.cleanup();
    stopPayTimers();
    if (state.feedTimer) { clearInterval(state.feedTimer); state.feedTimer = null; }
    if (state.balSyncTimer) { clearInterval(state.balSyncTimer); state.balSyncTimer = null; }
    if (state.lightfallHandle) { state.lightfallHandle.destroy(); state.lightfallHandle = null; }

    const raw = getRoute();
    const route = raw.split('?')[0];
    const queryStr = raw.includes('?') ? raw.split('?')[1] : '';
    const params = new URLSearchParams(queryStr);
    highlightNav(route);
    const root = $('#viewRoot');

    if (route === '/login') { navigate('/'); openAuthModal('login'); return; }
    if (route === '/register') { navigate('/'); openAuthModal('register'); return; }
    if (route === '/') return renderLobby(root);
    if (route === '/slots') return renderSlotsPage(root);
    if (route.startsWith('/slot/')) return renderSlotTheater(root, route.replace('/slot/', ''), params.get('mode'));
    if (route === '/originais') return renderOriginalsPage(root);
    if (route.startsWith('/jogo/')) return renderGamePage(root, route.replace('/jogo/', ''));
    if (route === '/carteira') return renderWalletPage(root);
    if (route === '/historico') return renderHistoryPage(root);
    if (route === '/fairness') return renderFairnessPage(root);
    if (route === '/vip') return renderVipPage(root);
    if (route === '/perfil') return renderProfilePage(root);
    if (route === '/admin') return renderAdminPage(root);
    return renderLobby(root);
  }

  // ── Shared Card Renderers ────────────────────────────────────────────────
  function slotCardHtml(s) {
    return `
      <article class="slot-card">
        <a class="slot-card-art" href="#/slot/${esc(s.slug)}">
          <span class="badge badge-gold">${esc(s.badge)}</span>
          <span class="game-rtp">${esc(s.rtp)}</span>
          <img src="${esc(s.tile)}" alt="${esc(s.name)}" loading="lazy" decoding="async">
          <div class="slot-card-overlay">
            <span class="btn btn-gold btn-sm w-full">Jogar agora</span>
            <span class="btn btn-ghost btn-sm w-full" data-demo-link="#/slot/${esc(s.slug)}?mode=demo">Modo Demo</span>
          </div>
        </a>
        <div class="slot-card-body">
          <h3 class="slot-card-title">${esc(s.name)}</h3>
          <div class="slot-card-meta">
            <span>${esc(s.layout)} · ${esc(s.lines)} linhas</span>
            <span class="mono text-gold">Máx. ${esc(s.maxWin)}</span>
          </div>
        </div>
      </article>`;
  }

  function originalCardHtml(g) {
    const svg = ORIGINAL_SVGS[g.id] || ORIGINAL_SVGS.crash;
    return `
      <a class="orig-card" href="#/jogo/${esc(g.id)}">
        <div class="orig-art">
          <span class="badge badge-emerald">${esc(g.badge)}</span>
          ${svg}
        </div>
        <div class="orig-body">
          <h3 class="orig-title">${esc(g.name)}</h3>
          <div class="orig-sub">
            <span>RTP ${esc(g.rtp)}</span>
            <span class="mono text-gold">${esc(g.maxMultiplier)}</span>
          </div>
        </div>
      </a>`;
  }

  function bindDemoLinks(container) {
    container.querySelectorAll('[data-demo-link]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        navigate(el.dataset.demoLink.replace(/^#/, ''));
      });
    });
  }

  function filterSlotsList(theme, query) {
    const q = String(query || '').trim().toLowerCase();
    return state.slots.filter((s) => {
      const okTheme =
        theme === 'all' ||
        (theme === 'egito_aventura' ? s.theme === 'egito' || s.theme === 'aventura' : s.theme === theme);
      const okQ = !q || s.name.toLowerCase().includes(q) || s.tagline.toLowerCase().includes(q);
      return okTheme && okQ;
    });
  }

  const FALLBACK_PACKAGES = [
    { id: 'pkg_10', title: 'Iniciante', paid: 10, bonus: 10, total: 20, multiplier: '2×', badge: 'Dobro na 1ª Recarga', popular: false, vip: false },
    { id: 'pkg_50', title: 'Clássico', paid: 50, bonus: 100, total: 150, multiplier: '3×', badge: 'Triplo Bônus', popular: false, vip: false },
    { id: 'pkg_100', title: 'Ouro', paid: 100, bonus: 200, total: 300, multiplier: '3×', badge: 'Mais Popular', popular: true, vip: false },
    { id: 'pkg_500', title: 'VIP Fim de Ano', paid: 500, bonus: 1500, total: 2000, multiplier: '4×', badge: 'VIP Fim de Ano', popular: false, vip: true },
  ];

  function getPackagesList() {
    return state.packages && state.packages.length ? state.packages : FALLBACK_PACKAGES;
  }

  function packagesSectionHtml() {
    const pkgs = getPackagesList();
    const sym = state.currency === 'EUR' ? '€' : 'R$';
    const unitLabel = state.currency === 'EUR' ? '€ 1,00' : 'R$ 1,00';
    return `
      <div class="section-head" id="pacotes">
        <div>
          <h2>Pacotes de Créditos <span class="muted" style="font-size:0.86rem;font-weight:600;">· 1 Crédito = ${unitLabel}</span></h2>
        </div>
        <span class="badge badge-gold">🎁 Bônus de Fim de Ano até 4×</span>
      </div>
      <div class="pkg-grid" id="lobbyPackagesGrid">
        ${pkgs.map((p) => `
          <button type="button" class="spotlight-card pkg-card ${p.popular ? 'pkg-popular' : ''} ${p.vip ? 'pkg-vip' : ''}" data-buy-pkg="${esc(p.id)}">
            <div class="pkg-top">
              <span class="badge ${p.vip ? 'badge-danger' : p.popular ? 'badge-gold' : 'badge-emerald'}">${esc(p.badge)}</span>
              <span class="pkg-mult">${esc(p.multiplier)}</span>
            </div>
            <div class="pkg-pay">Coloque ${sym} ${Number(p.paid).toLocaleString('pt-BR')}</div>
            <div class="pkg-get">Receba ${Number(p.total).toLocaleString('pt-BR')} Créditos</div>
            <div class="pkg-bonus">+${Number(p.bonus).toLocaleString('pt-BR')} Créditos de bônus</div>
            <div class="pkg-cta">
              <span class="btn ${p.popular ? 'btn-gold' : p.vip ? 'btn-danger' : 'btn-emerald'} btn-sm w-full">Ativar ${esc(p.multiplier)} Agora</span>
            </div>
          </button>`).join('')}
      </div>`;
  }

  // ── View: AAA Lobby v4 ───────────────────────────────────────────────────
  async function renderLobby(root) {
    const heroSlugs = ['house-of-ra', 'samurai', 'golden-papyrus', 'tropic-escape'];
    const heroSlots = heroSlugs.map((slug) => state.slots.find((s) => s.slug === slug)).filter(Boolean);
    const bulbs = Array.from({ length: 18 }, () => '<span></span>').join('');
    const isLogged = Boolean(state.token && state.user);

    const heroHtml = isLogged
      ? `
        <section class="hero-v4 hero-vip-v4">
          <canvas class="hero-lightfall" id="heroLightfall" aria-hidden="true"></canvas>
          <div class="hero-lights" aria-hidden="true">${bulbs}</div>
          <div>
            <span class="badge badge-gold"><span class="pulse-dot"></span> Clube Orbia · ${esc(state.vip?.name || 'Bronze')}</span>
            <h1>Olá, <span class="shiny-text">${esc(state.user.username)}</span>! Sua fortuna espera.</h1>
            <p>1 Crédito = ${state.currency === 'EUR' ? '€ 1,00' : 'R$ 1,00'}. Aproveite os pacotes de Fim de Ano com até 4× em bônus ou entre direto nos 12 slots de estúdio.</p>
            <div class="flex flex-wrap gap-2">
              <a href="#/slot/house-of-ra" class="btn btn-gold btn-lg">Jogar House of Ra</a>
              <button type="button" class="btn btn-emerald btn-lg" id="heroOpenDeposit">+ Adicionar Créditos</button>
            </div>
            <div class="hero-trust">
              <span>✓ 12 Slots PixiJS HD</span>
              <span>✓ 5 Originais Provably Fair</span>
              <span>✓ Crédito em segundos</span>
            </div>
          </div>
          <div class="hero-mascot-col">
            <img src="/img/empress-fortune.jpg" alt="Imperatriz da Fortuna Orbia" class="hero-mascot-img" decoding="async">
          </div>
          <div class="hero-mosaic">
            ${heroSlots.map((s) => `
              <a href="#/slot/${esc(s.slug)}" class="hero-tile">
                <img src="${esc(s.tile)}" alt="${esc(s.name)}" decoding="async">
                <span class="hero-tile-cap">${esc(s.name)}</span>
              </a>`).join('')}
          </div>
        </section>`
      : `
        <section class="hero-v4">
          <canvas class="hero-lightfall" id="heroLightfall" aria-hidden="true"></canvas>
          <div class="hero-lights" aria-hidden="true">${bulbs}</div>
          <div>
            <span class="badge badge-gold"><span class="pulse-dot"></span> Especial de Fim de Ano · 17 Jogos</span>
            <h1>Gire grátis e <span class="shiny-text">dobre sua sorte</span> agora.</h1>
            <p>Jogue aqui mesmo antes de criar conta e desbloqueie <strong>+10 Créditos Bônus</strong>. Cadastro ultrarrápido em 10 segundos.</p>
            <div class="hero-jackpot-pill">
              <div>
                <small>Jackpot Acumulado da Semana</small>
                <strong id="heroJackpotVal">${fmtMoney(184920, state.currency)}</strong>
              </div>
              <span class="badge badge-emerald">AO VIVO</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn btn-gold btn-lg" id="heroAuthBtn">Criar conta grátis</button>
              <a href="#/slot/house-of-ra?mode=demo" class="btn btn-ghost btn-lg">Ver slots HD →</a>
            </div>
            <div class="hero-trust">
              <span>✓ 1 Crédito = ${state.currency === 'EUR' ? '€ 1,00' : 'R$ 1,00'}</span>
              <span>✓ Bônus até 4×</span>
              <span>✓ Provably Fair</span>
            </div>
          </div>
          <div class="hero-mascot-col">
            <img src="/img/tiger-emperor.jpg" alt="Tigre Imperador da Fortuna Orbia" class="hero-mascot-img" decoding="async">
          </div>
          <div id="welcomeSlotMount"></div>
        </section>`;

    root.innerHTML = `
      ${heroHtml}

      ${isLogged ? `
      <div class="kpi-grid mt-4">
        <div class="kpi-card"><div class="kpi-label">Saldo ${esc(state.currency)}</div><div class="kpi-val text-gold">${fmtMoney(state.balances[state.currency] || 0)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Apostas hoje</div><div class="kpi-val" id="kpiToday">—</div></div>
        <div class="kpi-card"><div class="kpi-label">Total de vitórias</div><div class="kpi-val text-emerald" id="kpiWins">—</div></div>
        <div class="kpi-card"><div class="kpi-label">Nível VIP</div><div class="kpi-val text-blue">${esc(state.vip?.name || 'Bronze')}</div></div>
      </div>` : ''}

      ${packagesSectionHtml()}

      <div class="section-head">
        <h2>Slots Premium <span class="muted" style="font-size:0.9rem;font-weight:600;">(${state.slots.length})</span></h2>
        <div class="chip-row" id="slotThemeFilters">
          <button type="button" class="chip active" data-theme="all">Todos</button>
          <button type="button" class="chip" data-theme="egito_aventura">Egito &amp; Aventura</button>
          <button type="button" class="chip" data-theme="classicos">Clássicos</button>
          <button type="button" class="chip" data-theme="fantasia">Fantasia &amp; Bônus</button>
        </div>
      </div>
      <div class="slot-catalog-grid" id="lobbySlotsGrid"></div>

      <div class="section-head">
        <h2>Originais Orbia <span class="muted" style="font-size:0.9rem;font-weight:600;">(${state.originals.length})</span></h2>
        <a href="#/fairness" class="text-gold" style="font-size:0.84rem;font-weight:700;">Verificar Provably Fair →</a>
      </div>
      <div class="originals-grid" id="lobbyOriginalsGrid">
        ${state.originals.map(originalCardHtml).join('')}
      </div>

      <div class="section-head">
        <h2>Apostas ao Vivo</h2>
        <span class="badge badge-emerald"><span class="pulse-dot"></span> Em tempo real</span>
      </div>
      <div class="card" style="padding:0;overflow:hidden;">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Jogador</th><th>Jogo</th><th>Aposta</th><th>Multiplicador</th><th class="text-right">Retorno</th></tr>
            </thead>
            <tbody id="liveFeedBody">
              <tr><td colspan="5" class="muted text-center">Carregando feed...</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;

    // Mount WebGL2 Lightfall inside Hero
    const lfCanvas = $('#heroLightfall');
    if (lfCanvas && window.OrbiaFX) {
      state.lightfallHandle = window.OrbiaFX.mountLightfall(lfCanvas);
    }
    window.OrbiaFX?.initSpotlightCards(root);

    const jackpotEl = $('#heroJackpotVal');
    if (jackpotEl && window.OrbiaFX) {
      window.OrbiaFX.countUp(jackpotEl, 142000, 184920, 1500, (v) => fmtMoney(v, state.currency));
    }

    const wsMount = $('#welcomeSlotMount');
    if (wsMount && window.OrbiaWelcomeSlot) {
      window.OrbiaWelcomeSlot.mount(wsMount, {
        onOpenRegister: () => openAuthModal('register'),
        onDemoHouseOfRa: () => navigate('/slot/house-of-ra?mode=demo'),
      });
    }

    const heroAuthBtn = $('#heroAuthBtn');
    if (heroAuthBtn) heroAuthBtn.addEventListener('click', () => openAuthModal('register'));
    const heroDepBtn = $('#heroOpenDeposit');
    if (heroDepBtn) heroDepBtn.addEventListener('click', () => openDepositModal());

    root.querySelectorAll('[data-buy-pkg]').forEach((btn) => {
      btn.addEventListener('click', () => openDepositModal(btn.dataset.buyPkg));
    });

    let currentTheme = 'all';
    function paintSlots() {
      const list = filterSlotsList(currentTheme, state.searchQuery);
      const grid = $('#lobbySlotsGrid');
      if (!grid) return;
      grid.innerHTML = list.length
        ? list.map(slotCardHtml).join('')
        : '<div class="muted" style="grid-column:1/-1;padding:24px;text-align:center;">Nenhum slot encontrado para sua busca.</div>';
      bindDemoLinks(grid);
    }
    paintSlots();

    $$('#slotThemeFilters .chip').forEach((c) => {
      c.addEventListener('click', () => {
        $$('#slotThemeFilters .chip').forEach((x) => x.classList.remove('active'));
        c.classList.add('active');
        currentTheme = c.dataset.theme;
        paintSlots();
      });
    });

    if (state.token) {
      api('/api/bets/history?limit=1').then((d) => {
        const kt = $('#kpiToday'); const kw = $('#kpiWins');
        if (kt) kt.textContent = String(d.stats?.betsToday ?? 0);
        if (kw) kw.textContent = String(d.stats?.totalWins ?? 0);
      }).catch(() => {});
    }

    async function loadFeed() {
      try {
        const { feed } = await api('/api/games/feed?limit=12', { auth: false });
        const body = $('#liveFeedBody');
        if (!body) return;
        if (!feed || feed.length === 0) {
          body.innerHTML = '<tr><td colspan="5" class="muted text-center">Seja o primeiro a girar!</td></tr>';
          return;
        }
        body.innerHTML = feed.map((r) => `
          <tr>
            <td><strong>${esc(r.player)}</strong></td>
            <td style="text-transform:capitalize;">${esc(String(r.gameType).replace(/-/g, ' '))}</td>
            <td class="mono">${fmtMoney(r.stake, r.currency)}</td>
            <td class="mono ${r.result === 'won' ? 'text-emerald' : 'muted'}">${Number(r.multiplier || 0).toFixed(2)}×</td>
            <td class="mono text-right ${r.payout > 0 ? 'text-emerald' : 'muted'}">${r.payout > 0 ? '+' + fmtMoney(r.payout, r.currency) : '—'}</td>
          </tr>`).join('');
      } catch (_) {}
    }
    loadFeed();
    state.feedTimer = setInterval(loadFeed, 6000);
  }

  // ── View: Slots Catalog Page ─────────────────────────────────────────────
  function renderSlotsPage(root) {
    root.innerHTML = `
      <div class="section-head" style="margin-top:0;">
        <div>
          <h1 style="margin:0;font-size:1.55rem;">Slots Premium</h1>
          <p class="muted" style="margin:4px 0 0;font-size:0.86rem;">12 títulos completos em PixiJS HD — jogue em modo Real ou Demo.</p>
        </div>
        <div class="chip-row" id="slotsOnlyFilters">
          <button type="button" class="chip active" data-theme="all">Todos</button>
          <button type="button" class="chip" data-theme="egito_aventura">Egito &amp; Aventura</button>
          <button type="button" class="chip" data-theme="classicos">Clássicos</button>
          <button type="button" class="chip" data-theme="fantasia">Fantasia &amp; Bônus</button>
        </div>
      </div>
      <div class="slot-catalog-grid" id="slotsOnlyGrid"></div>`;

    let theme = 'all';
    function paint() {
      const list = filterSlotsList(theme, state.searchQuery);
      const grid = $('#slotsOnlyGrid');
      grid.innerHTML = list.map(slotCardHtml).join('');
      bindDemoLinks(grid);
    }
    paint();
    $$('#slotsOnlyFilters .chip').forEach((c) => {
      c.addEventListener('click', () => {
        $$('#slotsOnlyFilters .chip').forEach((x) => x.classList.remove('active'));
        c.classList.add('active');
        theme = c.dataset.theme;
        paint();
      });
    });
  }

  // ── View: Slot Theater Mode (/play/<slug>/ or /slots/<slug>/) ────────────
  function renderSlotTheater(root, slug, forcedMode) {
    const slot = state.slots.find((s) => s.slug === slug) || state.slots[0];
    if (!slot) {
      root.innerHTML = '<div class="card text-center"><h3>Slot indisponível</h3><a href="#/" class="btn btn-gold mt-2">Voltar ao Lobby</a></div>';
      return;
    }

    const canPlayReal = Boolean(state.token && slot.engineReady);
    const mode = forcedMode === 'demo' ? 'demo' : (canPlayReal ? 'real' : 'demo');
    const iframeSrc = mode === 'real' ? slot.playUrl : slot.demoUrl;

    root.innerHTML = `
      <div class="theater-wrap">
        <div class="theater-bar">
          <div class="flex items-center gap-2">
            <a href="#/" class="btn btn-ghost btn-sm">← Lobby</a>
            <div>
              <strong style="font-size:0.98rem;">${esc(slot.name)}</strong>
              <span class="muted" style="font-size:0.75rem;margin-left:8px;">${esc(slot.layout)} · ${esc(slot.lines)} linhas · RTP ${esc(slot.rtp)}</span>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <div class="mode-switch" role="group" aria-label="Modo de jogo">
              <button type="button" class="mode-btn ${mode === 'real' ? 'active' : ''}" id="btnModeReal">Real</button>
              <button type="button" class="mode-btn ${mode === 'demo' ? 'active' : ''}" id="btnModeDemo">Demo</button>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="btnReloadSlot" title="Recarregar jogo">↻</button>
            <button type="button" class="btn btn-ghost btn-sm" id="btnFullscreen" title="Tela cheia">⛶</button>
          </div>
        </div>
        <div class="theater-stage" id="theaterStage"></div>
        <div class="theater-strip">
          ${state.slots.map((s) => `
            <a href="#/slot/${esc(s.slug)}${mode === 'demo' ? '?mode=demo' : ''}" class="theater-mini ${s.slug === slot.slug ? 'active' : ''}">
              <img src="${esc(s.tile)}" alt="${esc(s.name)}" loading="lazy">
              <span>${esc(s.name)}</span>
            </a>`).join('')}
        </div>
      </div>`;

    // Assign iframe.src post-mount to avoid initial SW upgrade ERR_ABORTED race
    const stageEl = $('#theaterStage');
    const iframe = document.createElement('iframe');
    iframe.title = slot.name;
    iframe.allow = 'autoplay; fullscreen';
    iframe.allowFullscreen = true;
    stageEl.appendChild(iframe);
    requestAnimationFrame(() => { iframe.src = iframeSrc; });

    $('#btnReloadSlot').addEventListener('click', () => {
      iframe.src = 'about:blank';
      setTimeout(() => { iframe.src = iframeSrc; }, 60);
    });

    $('#btnModeReal').addEventListener('click', () => {
      if (!state.token) { openAuthModal('login'); toast('Entre na sua conta para jogar no modo Real.'); return; }
      navigate(`/slot/${slot.slug}`);
    });
    $('#btnModeDemo').addEventListener('click', () => navigate(`/slot/${slot.slug}?mode=demo`));
    $('#btnFullscreen').addEventListener('click', () => {
      const st = $('#theaterStage');
      if (!document.fullscreenElement && st?.requestFullscreen) st.requestFullscreen().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    });

    if (mode === 'real' && state.token) {
      state.balSyncTimer = setInterval(refreshBalance, 3000);
    }
  }

  // ── View: Originals Catalog Page ─────────────────────────────────────────
  function renderOriginalsPage(root) {
    root.innerHTML = `
      <div class="section-head" style="margin-top:0;">
        <div>
          <h1 style="margin:0;font-size:1.55rem;">Originais Orbia</h1>
          <p class="muted" style="margin:4px 0 0;font-size:0.86rem;">5 jogos instantâneos com algoritmo Provably Fair (HMAC-SHA256).</p>
        </div>
        <a href="#/fairness" class="btn btn-ghost btn-sm">🛡️ Verificar Seeds</a>
      </div>
      <div class="originals-grid">${state.originals.map(originalCardHtml).join('')}</div>`;
  }

  // ── View: Original Game Play Page ────────────────────────────────────────
  function renderGamePage(root, gameId) {
    const valid = state.originals.some((g) => g.id === gameId);
    const id = valid ? gameId : 'crash';
    root.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <a href="#/" class="btn btn-ghost btn-sm">← Lobby</a>
        <div class="chip-row">
          ${state.originals.map((g) => `<a href="#/jogo/${esc(g.id)}" class="chip ${g.id === id ? 'active' : ''}">${esc(g.name)}</a>`).join('')}
        </div>
      </div>
      <div id="gameMount"></div>`;
    window.OrbiaGamesUI.mount(id, $('#gameMount'), gameCtx());
  }

  // ── Payment Panel (clean labels, Credit Packages, CPF mask & auto-poll) ──
  async function mountPaymentPanel(container, { compact = false, selectedPackageId = null } = {}) {
    stopPayTimers();
    container.innerHTML = '<div class="muted text-center" style="padding:20px;">Carregando opções...</div>';
    try {
      const [data, pkgRes] = await Promise.all([
        api(`/api/payments/methods?currency=${state.currency}`, { auth: false }),
        api(`/api/payments/packages?currency=${state.currency}`, { auth: false }).catch(() => ({ packages: FALLBACK_PACKAGES })),
      ]);
      const methods = data.methods || [];
      const pkgs = pkgRes.packages?.length ? pkgRes.packages : getPackagesList();
      state.packages = pkgs;

      let selected = methods[0]?.id || 'pixgo';
      let chosenPkgId = selectedPackageId && pkgs.some((p) => p.id === selectedPackageId)
        ? selectedPackageId
        : (pkgs.find((p) => p.popular)?.id || pkgs[0]?.id || null);
      let showCpfInput = !state.user?.hasCpf;
      const sym = data.symbol || (state.currency === 'EUR' ? '€' : 'R$');

      container.innerHTML = `
        <div class="field" style="gap:14px;">
          <div class="field">
            <label>Escolha seu pacote com bônus (1 Crédito = ${state.currency === 'EUR' ? '€ 1,00' : 'R$ 1,00'})</label>
            <div class="dep-pkg-grid" id="depPkgList">
              ${pkgs.map((p) => `
                <button type="button" class="dep-pkg-pill ${p.id === chosenPkgId ? 'active' : ''}" data-dpkg="${esc(p.id)}">
                  <strong>${sym} ${Number(p.paid).toLocaleString('pt-BR')} → ${Number(p.total).toLocaleString('pt-BR')} Créd.</strong>
                  <span>${esc(p.multiplier)} · +${Number(p.bonus).toLocaleString('pt-BR')} bônus (${esc(p.badge)})</span>
                </button>`).join('')}
            </div>
          </div>

          <div class="field">
            <label for="depAmount">Ou informe outro valor (${esc(state.currency)})</label>
            <input id="depAmount" class="input mono" type="number" step="1" min="${data.minDeposit}" max="${data.maxDeposit}" value="${pkgs.find((p) => p.id === chosenPkgId)?.paid || 100}">
            <small class="muted" style="font-size:0.72rem;">Mín: ${fmtMoney(data.minDeposit)} · Máx: ${fmtMoney(data.maxDeposit)}</small>
          </div>

          <div class="pay-grid" id="payMethodsList">
            ${methods.map((m) => `
              <div class="pay-option ${m.id === selected ? 'active' : ''}" data-provider="${esc(m.id)}">
                <div class="pay-option-ico">${m.id === 'pixgo' || m.id === 'pix_manual' ? '⚡' : m.id === 'stripe' ? '💳' : m.id === 'crypto_usdt' ? '₮' : m.id === 'demo_instant' ? '🎁' : '🏦'}</div>
                <div class="pay-option-body">
                  <div class="pay-option-title">${esc(m.name)}</div>
                  <div class="pay-option-sub">${esc(m.eta)} · ${esc(m.feeLabel)}</div>
                </div>
                <span class="badge ${m.role === 'primary' ? 'badge-emerald' : 'badge-gold'}">${esc(m.badge)}</span>
              </div>`).join('')}
          </div>

          <div class="field" id="depCpfWrap">
            ${state.user?.hasCpf
              ? `<div class="cpf-saved-pill" id="cpfSavedPill">
                   <span>✓ CPF do titular salvo: <strong class="mono">${esc(state.user.cpfMasked)}</strong></span>
                   <button type="button" class="text-link-btn" id="btnEditCpf">Alterar</button>
                 </div>`
              : ''}
            <div class="field ${state.user?.hasCpf ? 'hidden' : ''}" id="cpfInputBox">
              <label for="depCpf">CPF ou CNPJ do titular PIX (mesma titularidade)</label>
              <input id="depCpf" class="input mono" type="text" inputmode="numeric" maxlength="18" placeholder="000.000.000-00" autocomplete="off">
              <small class="muted" style="font-size:0.7rem;">Para sua segurança, o pagamento PIX deve partir da mesma titularidade informada.</small>
            </div>
          </div>

          <button type="button" class="btn btn-gold btn-lg w-full" id="btnStartDeposit">Gerar pagamento seguro</button>
          <div id="depResultBox"></div>
        </div>`;

      const amountInput = $('#depAmount', container);
      const cpfWrap = $('#depCpfWrap', container);
      const cpfInput = $('#depCpf', container);

      function syncCpfVisibility() {
        const needsCpf = state.currency === 'BRL' && selected === 'pixgo';
        cpfWrap.classList.toggle('hidden', !needsCpf);
      }
      syncCpfVisibility();

      if (cpfInput) {
        cpfInput.addEventListener('input', () => {
          cpfInput.value = formatCpfInput(cpfInput.value);
        });
      }
      $('#btnEditCpf', container)?.addEventListener('click', () => {
        showCpfInput = true;
        $('#cpfSavedPill', container)?.classList.add('hidden');
        $('#cpfInputBox', container)?.classList.remove('hidden');
        cpfInput?.focus();
      });

      container.querySelectorAll('[data-dpkg]').forEach((btn) => {
        btn.addEventListener('click', () => {
          container.querySelectorAll('[data-dpkg]').forEach((x) => x.classList.remove('active'));
          btn.classList.add('active');
          chosenPkgId = btn.dataset.dpkg;
          const p = pkgs.find((x) => x.id === chosenPkgId);
          if (p) amountInput.value = p.paid;
        });
      });

      amountInput.addEventListener('input', () => {
        const v = Number(amountInput.value);
        const match = pkgs.find((p) => Number(p.paid) === v);
        chosenPkgId = match ? match.id : null;
        container.querySelectorAll('[data-dpkg]').forEach((x) => {
          x.classList.toggle('active', Boolean(match && x.dataset.dpkg === match.id));
        });
      });

      container.querySelectorAll('.pay-option').forEach((el) => {
        el.addEventListener('click', () => {
          container.querySelectorAll('.pay-option').forEach((x) => x.classList.remove('active'));
          el.classList.add('active');
          selected = el.dataset.provider;
          syncCpfVisibility();
        });
      });

      $('#btnStartDeposit', container).addEventListener('click', async () => {
        const btn = $('#btnStartDeposit', container);
        const amount = parseFloat(amountInput.value);
        const body = { currency: state.currency, amount, provider: selected };
        if (chosenPkgId) body.packageId = chosenPkgId;
        if (showCpfInput && cpfInput && cpfInput.value.trim()) {
          body.cpf = cpfInput.value.trim();
        }
        btn.disabled = true;
        btn.textContent = 'Gerando cobrança...';
        stopPayTimers();
        try {
          const res = await api('/api/payments/deposit', { method: 'POST', body });
          const pay = res.payment;
          const pp = res.providerPayload || {};
          const box = $('#depResultBox', container);

          if (body.cpf) {
            api('/api/profile').then((prof) => { if (prof.user) { state.user = prof.user; } }).catch(() => {});
          }

          if (pay.status === 'completed') {
            window.OrbiaSound.win();
            window.OrbiaFX?.celebrateWin(box);
            if (res.balances) state.balances = res.balances;
            syncHeader();
            const bonusNote = res.bonusCredited > 0 ? ` (+${fmtMoney(res.bonusCredited, pay.currency)} bônus!)` : '';
            toast(`Saldo creditado: ${fmtMoney(pay.amount, pay.currency)}${bonusNote}`, 'ok');
            box.innerHTML = `<div class="card-subtle" style="border-color:var(--emerald);background:var(--emerald-bg);"><strong>✓ Crédito confirmado!</strong><div class="muted" style="font-size:0.8rem;">Novo saldo: ${fmtMoney(res.balance, pay.currency)}</div></div>`;
            if (!compact) renderWalletPage($('#viewRoot'));
            return;
          }

          let visual = '';
          if (pp.qrImageUrl) {
            visual = `<div class="text-center mt-2 mb-2"><div class="qr-box"><img src="${esc(pp.qrImageUrl)}" alt="QR Code PIX" width="190" height="190"></div></div>`;
          } else if (pp.qrBase64) {
            visual = `<div class="text-center mt-2 mb-2"><div class="qr-box"><img src="${esc(pp.qrBase64)}" alt="QR Code" width="190" height="190"></div></div>`;
          } else if (pp.qrSvg) {
            visual = `<div class="text-center mt-2 mb-2"><div class="qr-box">${pp.qrSvg}</div></div>`;
          }

          const bonusLine = pay.bonusAmount > 0
            ? `<div class="badge badge-emerald" style="align-self:flex-start;">+${fmtMoney(pay.bonusAmount, pay.currency)} bônus automático</div>`
            : '';

          box.innerHTML = `
            <div class="card-subtle" style="border-color:rgba(245,184,46,0.4);display:grid;gap:10px;position:relative;overflow:hidden;">
              <div class="flex items-center justify-between">
                <strong>Cobrança #${esc(pay.id)} · ${fmtMoney(pay.amount, pay.currency)}</strong>
                <span class="pay-timer" id="payCountdown">15:00</span>
              </div>
              ${bonusLine}
              ${visual}
              ${pay.pixCode ? `
                <div class="pix-copy" id="pixCodeTxt">${esc(pay.pixCode)}</div>
                <button type="button" class="btn btn-ghost btn-sm w-full" id="btnCopyPix">📋 Copiar código PIX</button>` : ''}
              ${pay.checkoutUrl ? `<a href="${esc(pay.checkoutUrl)}" target="_blank" rel="noopener" class="btn btn-emerald w-full">Ir para pagamento seguro →</a>` : ''}
              <p class="muted" style="margin:0;font-size:0.78rem;">${esc(pp.instructions || 'Aguardando confirmação.')}</p>
              ${data.allowDemoPayments ? `<button type="button" class="btn btn-emerald w-full" id="btnSimConfirm">✓ Confirmar pagamento (teste)</button>` : ''}
            </div>`;

          // 15-minute expiration countdown
          const expMs = pp.expiresAt ? new Date(pp.expiresAt).getTime() : Date.now() + 15 * 60 * 1000;
          const timerEl = $('#payCountdown', box);
          state.payCountdownTimer = setInterval(() => {
            const left = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
            const mm = String(Math.floor(left / 60)).padStart(2, '0');
            const ss = String(left % 60).padStart(2, '0');
            if (timerEl) timerEl.textContent = left > 0 ? `${mm}:${ss}` : 'Expirado';
            if (left <= 0) stopPayTimers();
          }, 1000);

          // Automatic 4s polling against /api/payments/:id/status
          state.payPollTimer = setInterval(async () => {
            try {
              const st = await api(`/api/payments/${pay.id}/status`);
              if (st.status === 'completed') {
                stopPayTimers();
                if (st.balances) state.balances = st.balances;
                syncHeader();
                window.OrbiaSound.win();
                window.OrbiaFX?.celebrateWin(box);
                toast('Pagamento confirmado! Créditos liberados na carteira.', 'ok');
                if (compact) setTimeout(() => { closeModal('depositModal'); renderRoute(); }, 900);
                else renderWalletPage($('#viewRoot'));
              } else if (st.status === 'rejected' || st.status === 'refunded') {
                stopPayTimers();
                toast('Esta cobrança expirou ou foi cancelada.', 'err');
              }
            } catch (_) {}
          }, 4000);

          $('#btnCopyPix', box)?.addEventListener('click', () => {
            navigator.clipboard?.writeText(pay.pixCode)
              .then(() => toast('Código PIX copiado!', 'ok'))
              .catch(() => toast('Selecione e copie o texto.', 'info'));
          });

          const simBtn = $('#btnSimConfirm', box);
          if (simBtn) {
            simBtn.addEventListener('click', async () => {
              simBtn.disabled = true;
              try {
                const done = await api(`/api/payments/sandbox/complete/${pay.id}`, { method: 'POST' });
                stopPayTimers();
                if (done.balances) state.balances = done.balances;
                syncHeader();
                window.OrbiaSound.win();
                window.OrbiaFX?.celebrateWin(document.body);
                const bonusMsg = done.bonusCredited > 0 ? ` + ${fmtMoney(done.bonusCredited, pay.currency)} bônus!` : '';
                toast(`Depósito confirmado! +${fmtMoney(pay.amount, pay.currency)}${bonusMsg}`, 'ok');
                if (compact) closeModal('depositModal');
                renderRoute();
              } catch (err) {
                simBtn.disabled = false;
                toast(err.message, 'err');
              }
            });
          }
        } catch (err) {
          toast(err.message, 'err');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Gerar pagamento seguro';
        }
      });
    } catch (err) {
      container.innerHTML = `<div class="text-danger">${esc(err.message)}</div>`;
    }
  }

  // ── View: Wallet ─────────────────────────────────────────────────────────
  async function renderWalletPage(root) {
    if (!state.token) {
      root.innerHTML = `<div class="card text-center"><h2>Carteira</h2><p class="muted">Entre ou crie sua conta para gerenciar seu saldo em BRL ou EUR.</p><button class="btn btn-gold" id="wAuthBtn">Entrar / Criar Conta</button></div>`;
      $('#wAuthBtn').addEventListener('click', () => openAuthModal('login'));
      return;
    }

    root.innerHTML = `
      <h1 style="margin:0 0 18px;font-size:1.5rem;">Carteira</h1>
      <div class="two-col mb-3">
        <div class="card" style="border-color:rgba(16,185,129,0.35);">
          <div class="kpi-label">Saldo BRL</div>
          <div class="kpi-val text-emerald" style="font-size:1.9rem;">${fmtMoney(state.balances.BRL || 0, 'BRL')}</div>
        </div>
        <div class="card" style="border-color:rgba(56,189,248,0.35);">
          <div class="kpi-label">Saldo EUR</div>
          <div class="kpi-val text-blue" style="font-size:1.9rem;">${fmtMoney(state.balances.EUR || 0, 'EUR')}</div>
        </div>
      </div>

      <div class="two-col">
        <div class="card">
          <div class="modal-tabs" id="walletTabs">
            <button type="button" class="modal-tab active" data-wtab="deposit">Depositar</button>
            <button type="button" class="modal-tab" data-wtab="withdraw">Sacar</button>
          </div>
          <div id="walletTabBody"></div>
        </div>

        <div class="card">
          <h3 style="margin:0 0 12px;">Solicitações</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Tipo</th><th>Valor</th><th>Status</th></tr></thead>
              <tbody id="walletPayHist"><tr><td colspan="3" class="muted">Carregando...</td></tr></tbody>
            </table>
          </div>
          <h3 style="margin:20px 0 12px;">Extrato</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Descrição</th><th>Valor</th><th>Data</th></tr></thead>
              <tbody id="walletTxHist"><tr><td colspan="3" class="muted">Carregando...</td></tr></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const tabBody = $('#walletTabBody');
    async function showTab(t) {
      $$('[data-wtab]').forEach((b) => b.classList.toggle('active', b.dataset.wtab === t));
      if (t === 'deposit') return mountPaymentPanel(tabBody, { compact: false });
      tabBody.innerHTML = `
        <form id="withdrawForm" class="field" style="gap:12px;">
          <div class="field">
            <label for="wdMethod">Método</label>
            <select id="wdMethod" class="select">
              ${state.currency === 'BRL'
                ? '<option value="pixgo">PIX</option><option value="crypto_usdt">USDT (TRC20)</option>'
                : '<option value="sepa_manual">Transferência SEPA</option><option value="crypto_usdt">USDT (TRC20)</option>'}
            </select>
          </div>
          <div class="field">
            <label for="wdAmount">Valor do saque (${esc(state.currency)})</label>
            <input id="wdAmount" class="input mono" type="number" step="1" min="${state.currency === 'EUR' ? 10 : 20}" value="${state.currency === 'EUR' ? 20 : 50}" required>
          </div>
          <div class="field">
            <label for="wdDest">${state.currency === 'BRL' ? 'Chave PIX ou Carteira USDT' : 'IBAN SEPA ou Carteira USDT'}</label>
            <input id="wdDest" class="input" type="text" placeholder="${state.currency === 'BRL' ? 'seu@email.com ou CPF' : 'PT50... ou T...'}" required>
          </div>
          <button type="submit" class="btn btn-gold btn-lg w-full">Solicitar saque</button>
          <p class="muted" style="margin:0;font-size:0.74rem;">Saques são revisados rapidamente; em caso de recusa, o valor retorna automaticamente ao seu saldo.</p>
        </form>`;
      $('#withdrawForm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const out = await api('/api/payments/withdraw', {
            method: 'POST',
            body: {
              currency: state.currency,
              amount: parseFloat($('#wdAmount').value),
              method: $('#wdMethod').value,
              destination: $('#wdDest').value.trim(),
            },
          });
          if (out.balances) state.balances = out.balances;
          syncHeader();
          toast('Solicitação de saque registrada!', 'ok');
          renderWalletPage(root);
        } catch (err) { toast(err.message, 'err'); }
      });
    }
    $$('[data-wtab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.wtab)));
    showTab('deposit');

    api('/api/payments?limit=12').then((d) => {
      const tb = $('#walletPayHist');
      if (!tb) return;
      if (!d.payments.length) { tb.innerHTML = '<tr><td colspan="3" class="muted text-center">Nenhum registro ainda.</td></tr>'; return; }
      tb.innerHTML = d.payments.map((p) => `
        <tr>
          <td>${p.type === 'deposit' ? 'Depósito' : 'Saque'}</td>
          <td class="mono">${fmtMoney(p.amount, p.currency)}</td>
          <td><span class="badge ${p.status === 'completed' ? 'badge-emerald' : p.status === 'pending' ? 'badge-gold' : 'badge-danger'}">${esc(p.status)}</span></td>
        </tr>`).join('');
    }).catch(() => {});

    api('/api/wallet/transactions?limit=15').then((d) => {
      const tb = $('#walletTxHist');
      if (!tb) return;
      if (!d.transactions.length) { tb.innerHTML = '<tr><td colspan="3" class="muted text-center">Sem movimentos ainda.</td></tr>'; return; }
      tb.innerHTML = d.transactions.map((t) => {
        const pos = t.amount >= 0;
        return `
          <tr>
            <td>${esc(t.description || t.type)}</td>
            <td class="mono ${pos ? 'text-emerald' : 'text-danger'}">${pos ? '+' : '–'}${fmtMoney(Math.abs(t.amount), t.currency)}</td>
            <td class="muted" style="font-size:0.75rem;">${fmtDate(t.created_at)}</td>
          </tr>`;
      }).join('');
    }).catch(() => {});
  }

  // ── View: History ────────────────────────────────────────────────────────
  async function renderHistoryPage(root) {
    if (!state.token) { openAuthModal('login'); return navigate('/'); }
    root.innerHTML = `
      <h1 style="margin:0 0 18px;font-size:1.5rem;">Histórico de Apostas</h1>
      <div class="card" style="padding:0;overflow:hidden;">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>ID</th><th>Jogo</th><th>Aposta</th><th>Mult.</th><th>Retorno</th><th>Nonce</th><th>Data</th></tr></thead>
            <tbody id="histBody"><tr><td colspan="7" class="muted text-center">Carregando...</td></tr></tbody>
          </table>
        </div>
      </div>`;
    const data = await api('/api/bets/history?limit=50');
    const tb = $('#histBody');
    if (!data.bets.length) {
      tb.innerHTML = '<tr><td colspan="7" class="muted text-center">Você ainda não realizou apostas.</td></tr>';
      return;
    }
    tb.innerHTML = data.bets.map((b) => `
      <tr>
        <td class="mono muted">#${b.id}</td>
        <td style="text-transform:capitalize;font-weight:700;">${esc(String(b.game_type).replace(/-/g, ' '))}</td>
        <td class="mono">${fmtMoney(b.stake, b.currency)}</td>
        <td class="mono ${b.result === 'won' ? 'text-emerald' : 'muted'}">${b.multiplier.toFixed(2)}×</td>
        <td class="mono ${b.payout > 0 ? 'text-emerald' : 'muted'}">${b.payout > 0 ? '+' + fmtMoney(b.payout, b.currency) : '—'}</td>
        <td class="mono muted">${b.fairness ? b.fairness.nonce : '—'}</td>
        <td class="muted" style="font-size:0.75rem;">${fmtDate(b.created_at)}</td>
      </tr>`).join('');
  }

  // ── View: Provably Fair ──────────────────────────────────────────────────
  async function renderFairnessPage(root) {
    let seedData = null;
    if (state.token) seedData = await api('/api/fairness/seeds').catch(() => null);

    root.innerHTML = `
      <h1 style="margin:0 0 8px;font-size:1.5rem;">🛡️ Provably Fair</h1>
      <p class="muted" style="margin:0 0 20px;">Cada rodada é gerada via <code class="mono">HMAC-SHA256(serverSeed, clientSeed:nonce:cursor)</code>. Rotacione sua seed para auditar resultados anteriores.</p>
      <div class="two-col">
        <div class="card">
          <h3 style="margin:0 0 12px;">Suas Seeds Ativas</h3>
          ${seedData ? `
            <div class="field"><label>Server Seed Hash (SHA-256)</label><div class="pix-copy">${esc(seedData.active.serverSeedHash)}</div></div>
            <div class="field mt-2"><label for="clientSeedInput">Client Seed</label><div class="input-row"><input id="clientSeedInput" class="input mono" value="${esc(seedData.active.clientSeed)}"><button type="button" class="btn btn-ghost" id="btnSaveSeed">Salvar</button></div></div>
            <div class="flex items-center justify-between mt-3">
              <span class="muted">Nonce atual: <strong class="mono text-gold">${esc(seedData.active.nonce)}</strong></span>
              <button type="button" class="btn btn-gold btn-sm" id="btnRotateSeed">Rotacionar &amp; Revelar</button>
            </div>
            <div class="mt-3">
              <strong style="font-size:0.8rem;">Seeds reveladas</strong>
              ${seedData.history.length ? seedData.history.slice(0, 3).map((h) => `
                <div class="card-subtle mt-1" style="font-size:0.72rem;word-break:break-all;">
                  <div><span class="muted">Seed:</span> <code class="mono text-emerald">${esc(h.serverSeed)}</code></div>
                  <div><span class="muted">Client:</span> <code class="mono">${esc(h.clientSeed)}</code> · Nonces: ${esc(h.nonceCount)}</div>
                </div>`).join('') : '<div class="muted mt-1" style="font-size:0.78rem;">Nenhuma seed rotacionada ainda.</div>'}
            </div>
          ` : '<p class="muted">Faça login para gerenciar suas seeds.</p><button class="btn btn-gold" id="pfLoginBtn">Entrar</button>'}
        </div>

        <div class="card">
          <h3 style="margin:0 0 12px;">Verificador Independente</h3>
          <form id="verifyForm" class="field" style="gap:10px;">
            <div class="field"><label>Jogo</label>
              <select id="vfGame" class="select">
                <option value="crash">Orbia Crash</option>
                <option value="mines">Orbia Mines (3 minas)</option>
                <option value="dice">Orbia Dice</option>
                <option value="plinko">Orbia Plinko</option>
                <option value="roulette">Roleta Europeia</option>
              </select>
            </div>
            <div class="field"><label>Server Seed (revelada)</label><input id="vfServer" class="input mono" required placeholder="hex 64 chars"></div>
            <div class="field"><label>Client Seed</label><input id="vfClient" class="input mono" required placeholder="orbia-..."></div>
            <div class="field"><label>Nonce</label><input id="vfNonce" class="input mono" type="number" min="1" value="1" required></div>
            <button type="submit" class="btn btn-emerald w-full">Verificar resultado</button>
          </form>
          <pre id="vfOut" class="pix-copy mt-3 hidden" style="white-space:pre-wrap;"></pre>
        </div>
      </div>`;

    const loginBtn = $('#pfLoginBtn');
    if (loginBtn) loginBtn.addEventListener('click', () => openAuthModal('login'));
    const saveBtn = $('#btnSaveSeed');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        try {
          await api('/api/fairness/client-seed', { method: 'POST', body: { clientSeed: $('#clientSeedInput').value } });
          toast('Client seed atualizada!', 'ok');
          renderFairnessPage(root);
        } catch (err) { toast(err.message, 'err'); }
      });
    }
    const rotBtn = $('#btnRotateSeed');
    if (rotBtn) {
      rotBtn.addEventListener('click', async () => {
        try {
          await api('/api/fairness/rotate', { method: 'POST', body: {} });
          toast('Seed rotacionada! Seed anterior revelada abaixo.', 'ok');
          renderFairnessPage(root);
        } catch (err) { toast(err.message, 'err'); }
      });
    }
    $('#verifyForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const res = await api('/api/fairness/verify', {
          method: 'POST', auth: false,
          body: { gameType: $('#vfGame').value, serverSeed: $('#vfServer').value.trim(), clientSeed: $('#vfClient').value.trim(), nonce: Number($('#vfNonce').value) },
        });
        const out = $('#vfOut');
        out.classList.remove('hidden');
        out.textContent = JSON.stringify(res, null, 2);
      } catch (err) { toast(err.message, 'err'); }
    });
  }

  // ── View: VIP & Bonuses ──────────────────────────────────────────────────
  async function renderVipPage(root) {
    if (!state.token) {
      root.innerHTML = `<div class="card text-center"><h2>Clube VIP &amp; Bônus</h2><p class="muted">Crie sua conta grátis para resgatar o bônus de boas-vindas e evoluir até Diamante (12% cashback).</p><button class="btn btn-gold" id="vipAuthBtn">Criar conta grátis</button></div>`;
      $('#vipAuthBtn').addEventListener('click', () => openAuthModal('register'));
      return;
    }

    const data = await api(`/api/bonuses?currency=${state.currency}`);
    state.vip = data.vip;
    const v = data.vip;

    root.innerHTML = `
      <h1 style="margin:0 0 18px;font-size:1.5rem;">👑 Clube VIP &amp; Bônus</h1>
      <div class="card mb-3" style="border-color:rgba(245,184,46,0.35);">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <span class="badge badge-gold">Nível ${esc(v.name)}</span>
            <h2 style="margin:8px 0 2px;">${esc(v.xp)} XP acumulado</h2>
            <p class="muted" style="margin:0;font-size:0.84rem;">Cashback semanal atual: <strong class="text-emerald">${v.cashbackPct}%</strong></p>
          </div>
          <div class="text-right muted" style="font-size:0.82rem;">
            ${v.nextTier ? `Próximo nível: <strong>${esc(v.nextTier)}</strong> (${v.nextXp} XP)` : 'Nível máximo atingido!'}
          </div>
        </div>
        <div class="progress"><div style="width:${v.progressPct}%;"></div></div>
        ${Number(state.user?.bonusWageringRemaining || 0) > 0
          ? `<div class="muted mt-2" style="font-size:0.78rem;">Rollover de bônus restante: <strong class="mono text-gold">${fmtMoney(state.user.bonusWageringRemaining, state.currency)}</strong></div>`
          : ''}
      </div>

      <div class="two-col">
        ${data.bonuses.map((b) => `
          <div class="card" style="display:flex;flex-direction:column;gap:10px;">
            <span class="badge ${b.oneTime ? 'badge-emerald' : 'badge-gold'}" style="align-self:flex-start;">${esc(b.badge)}</span>
            <h3 style="margin:0;">${esc(b.title)}</h3>
            <p class="muted" style="margin:0;font-size:0.86rem;flex:1;">${esc(b.description)}</p>
            ${b.oneTime
              ? b.claimed
                ? '<button class="btn btn-ghost w-full" disabled>✓ Já resgatado</button>'
                : `<button class="btn btn-gold w-full" data-claim="${esc(b.code)}">Resgatar ${fmtMoney(b.amount, b.currency)}</button>`
              : '<span class="badge badge-blue" style="align-self:flex-start;">Ativo automaticamente</span>'}
          </div>`).join('')}
      </div>`;

    $$('[data-claim]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const out = await api('/api/bonuses/claim', { method: 'POST', body: { code: btn.dataset.claim, currency: state.currency } });
          if (out.balances) state.balances = out.balances;
          syncHeader();
          window.OrbiaSound.win();
          toast(`Bônus de ${fmtMoney(out.amount, out.currency)} creditado!`, 'ok');
          renderVipPage(root);
        } catch (err) {
          btn.disabled = false;
          toast(err.message, 'err');
        }
      });
    });
  }

  // ── View: Profile ────────────────────────────────────────────────────────
  async function renderProfilePage(root) {
    if (!state.token) { openAuthModal('login'); return navigate('/'); }
    const data = await api('/api/profile');
    saveSession(state.token, data);
    const u = data.user;

    root.innerHTML = `
      <h1 style="margin:0 0 18px;font-size:1.5rem;">Meu Perfil</h1>
      <div class="two-col">
        <div class="card">
          <div class="flex items-center gap-3 mb-3">
            <div class="user-avatar" style="width:52px;height:52px;font-size:1.3rem;">${esc(u.username.slice(0, 1).toUpperCase())}</div>
            <div>
              <h3 style="margin:0;">${esc(u.username)}</h3>
              <div class="muted" style="font-size:0.82rem;">${esc(u.email)} · <span class="badge badge-gold">${esc(u.role)}</span></div>
            </div>
          </div>
          <form id="profileForm" class="field" style="gap:12px;">
            <div class="field"><label for="pfUser">Usuário</label><input id="pfUser" class="input" value="${esc(u.username)}" required></div>
            <div class="field"><label for="pfEmail">E-mail</label><input id="pfEmail" class="input" type="email" value="${esc(u.email)}" required></div>
            <div class="field"><label for="pfCurr">Moeda preferida</label>
              <select id="pfCurr" class="select">
                <option value="BRL" ${u.preferredCurrency === 'BRL' ? 'selected' : ''}>BRL (R$)</option>
                <option value="EUR" ${u.preferredCurrency === 'EUR' ? 'selected' : ''}>EUR (€)</option>
              </select>
            </div>
            ${u.hasCpf ? `<div class="cpf-saved-pill"><span>✓ CPF vinculado para PIX</span><strong class="mono">${esc(u.cpfMasked)}</strong></div>` : ''}
            <button type="submit" class="btn btn-gold w-full">Salvar alterações</button>
          </form>
        </div>
        <div class="card" style="display:flex;flex-direction:column;gap:12px;">
          <h3 style="margin:0;">Atalhos</h3>
          <a href="#/slots" class="btn btn-ghost">🎰 Slots Premium</a>
          <a href="#/carteira" class="btn btn-ghost">💳 Carteira</a>
          <a href="#/historico" class="btn btn-ghost">📜 Histórico</a>
          <a href="#/fairness" class="btn btn-ghost">🛡️ Provably Fair</a>
          <a href="#/vip" class="btn btn-ghost">👑 Clube VIP &amp; Bônus</a>
          <button type="button" class="btn btn-danger mt-2" id="btnLogoutProfile">Sair da conta</button>
        </div>
      </div>`;

    $('#profileForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const res = await api('/api/profile', {
          method: 'PUT',
          body: { username: $('#pfUser').value.trim(), email: $('#pfEmail').value.trim(), preferredCurrency: $('#pfCurr').value },
        });
        saveSession(res.token, res);
        toast('Perfil atualizado!', 'ok');
      } catch (err) { toast(err.message, 'err'); }
    });
    $('#btnLogoutProfile').addEventListener('click', () => logout(true));
  }

  // ── View: Admin Panel (provider IDs visible ONLY here) ───────────────────
  async function renderAdminPage(root) {
    if (!state.token || state.user?.role !== 'admin') {
      toast('Acesso restrito a administradores.', 'err');
      return navigate('/');
    }
    const [ov, users, pays] = await Promise.all([
      api('/api/admin/overview'),
      api('/api/admin/users'),
      api('/api/admin/payments?limit=30'),
    ]);

    root.innerHTML = `
      <h1 style="margin:0 0 18px;font-size:1.5rem;">⚙️ Painel Administrativo</h1>
      <div class="kpi-grid mb-3">
        <div class="kpi-card"><div class="kpi-label">Jogadores</div><div class="kpi-val">${ov.totalUsers}</div></div>
        <div class="kpi-card"><div class="kpi-label">Pagamentos pendentes</div><div class="kpi-val text-gold">${ov.pendingPayments}</div></div>
        <div class="kpi-card"><div class="kpi-label">GGR BRL</div><div class="kpi-val text-emerald">${fmtMoney(ov.metricsByCurrency?.BRL?.ggr || 0, 'BRL')}</div></div>
        <div class="kpi-card"><div class="kpi-label">GGR EUR</div><div class="kpi-val text-blue">${fmtMoney(ov.metricsByCurrency?.EUR?.ggr || 0, 'EUR')}</div></div>
      </div>

      <div class="card mb-3">
        <h3 style="margin:0 0 10px;">Status dos Gateways (Interno)</h3>
        <div class="flex flex-wrap gap-2">
          ${ov.providers.map((p) => `<span class="badge ${p.status === 'live' ? 'badge-emerald' : p.status === 'sandbox' ? 'badge-gold' : 'badge-danger'}">${esc(p.id)}: ${esc(p.status)}</span>`).join('')}
        </div>
      </div>

      <div class="card mb-3" style="padding:0;overflow:hidden;">
        <div style="padding:16px 20px;border-bottom:1px solid var(--border);"><h3 style="margin:0;">Fila de Pagamentos &amp; Saques</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>ID</th><th>Usuário</th><th>Tipo</th><th>Provedor</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead>
            <tbody>
              ${pays.payments.map((p) => `
                <tr>
                  <td class="mono">#${p.id}</td>
                  <td>${esc(p.username)}</td>
                  <td>${esc(p.type)}</td>
                  <td>${esc(p.provider)}</td>
                  <td class="mono">${fmtMoney(p.amount, p.currency)}</td>
                  <td><span class="badge ${p.status === 'completed' ? 'badge-emerald' : p.status === 'pending' ? 'badge-gold' : 'badge-danger'}">${esc(p.status)}</span></td>
                  <td>${p.status === 'pending'
                    ? `<button class="btn btn-emerald btn-sm" data-adm-app="${p.id}">Aprovar</button> <button class="btn btn-danger btn-sm" data-adm-rej="${p.id}">Rejeitar</button>`
                    : '<span class="muted">—</span>'}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card" style="padding:0;overflow:hidden;">
        <div style="padding:16px 20px;border-bottom:1px solid var(--border);"><h3 style="margin:0;">Usuários (${users.users.length})</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>ID</th><th>Usuário</th><th>E-mail</th><th>Role</th><th>Saldo BRL</th><th>Saldo EUR</th><th>VIP XP</th></tr></thead>
            <tbody>
              ${users.users.map((u) => `
                <tr>
                  <td class="mono">${u.id}</td>
                  <td><strong>${esc(u.username)}</strong></td>
                  <td class="muted">${esc(u.email)}</td>
                  <td><span class="badge ${u.role === 'admin' ? 'badge-gold' : ''}">${esc(u.role)}</span></td>
                  <td class="mono">${fmtMoney(u.balances.BRL, 'BRL')}</td>
                  <td class="mono">${fmtMoney(u.balances.EUR, 'EUR')}</td>
                  <td class="mono">${u.vipXp}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;

    $$('[data-adm-app]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/api/admin/payments/${b.dataset.admApp}/approve`, { method: 'POST' }); toast('Aprovado!', 'ok'); renderAdminPage(root); }
      catch (err) { toast(err.message, 'err'); }
    }));
    $$('[data-adm-rej]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/api/admin/payments/${b.dataset.admRej}/reject`, { method: 'POST', body: { reason: 'recusado_admin' } }); toast('Rejeitado (estornado se saque).', 'info'); renderAdminPage(root); }
      catch (err) { toast(err.message, 'err'); }
    }));
  }

  // ── Bootstrap ────────────────────────────────────────────────────────────
  function syncMuteUI() {
    const m = window.OrbiaSound.isMuted();
    $('#btnMuteTop').textContent = m ? '🔇' : '🔊';
    $('#muteIconSide').textContent = m ? '🔇' : '🔊';
    $('#muteLabelSide').textContent = m ? 'Som silenciado' : 'Som ativado';
  }

  function syncSnowUI() {
    const on = Boolean(state.snowHandle?.isEnabled());
    const topBtn = $('#btnSnowTop');
    const sideLbl = $('#snowLabelSide');
    if (topBtn) topBtn.style.opacity = on ? '1' : '0.45';
    if (sideLbl) sideLbl.textContent = on ? 'Neve ligada' : 'Neve desligada';
  }

  async function init() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }

    if (window.OrbiaFX) {
      state.snowHandle = window.OrbiaFX.mountSnow($('#snowCanvas'));
    }
    syncSnowUI();
    syncMuteUI();
    syncHeader();

    // Listen to low-balance events emitted by the 12 studio slots iframe
    window.addEventListener('message', (ev) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data && ev.data.type === 'apex:low-balance') {
        toast('Saldo insuficiente. Adicione saldo para continuar jogando.', 'info');
        openDepositModal();
      }
    });

    // Global events
    $('#btnOpenLogin').addEventListener('click', () => openAuthModal('login'));
    $('#btnOpenRegister').addEventListener('click', () => openAuthModal('register'));
    $('#btnTopDeposit').addEventListener('click', () => openDepositModal());
    $('#bnavDeposit').addEventListener('click', () => openDepositModal());
    $('#userChip').addEventListener('click', () => navigate('/perfil'));
    $('#btnMuteTop').addEventListener('click', () => { window.OrbiaSound.toggleMute(); syncMuteUI(); });
    $('#btnMuteSidebar').addEventListener('click', () => { window.OrbiaSound.toggleMute(); syncMuteUI(); });
    $('#btnSnowTop')?.addEventListener('click', () => { state.snowHandle?.setEnabled(!state.snowHandle.isEnabled()); syncSnowUI(); });
    $('#btnSnowSidebar')?.addEventListener('click', () => { state.snowHandle?.setEnabled(!state.snowHandle.isEnabled()); syncSnowUI(); });
    $('#btnOpenForgot')?.addEventListener('click', () => setAuthTab('forgot'));
    $('#btnBackToLogin')?.addEventListener('click', () => setAuthTab('login'));

    const searchInput = $('#globalSearch');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        state.searchQuery = searchInput.value;
        const route = getRoute().split('?')[0];
        if (route !== '/' && route !== '/slots') navigate('/');
        else renderRoute();
      });
    }

    $$('[data-curr]').forEach((b) => b.addEventListener('click', () => setCurrency(b.dataset.curr)));
    $$('[data-bnav]').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.bnav)));
    $$('[data-close-modal]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.closeModal)));
    $$('.modal-backdrop').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModal(m.id); }));
    $$('[data-auth-tab]').forEach((t) => t.addEventListener('click', () => setAuthTab(t.dataset.authTab)));

    $('#loginForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = $('#btnSubmitLogin');
      const errEl = $('#loginErr');
      errEl.classList.add('hidden');
      btn.disabled = true;
      try {
        const res = await api('/api/auth/login', {
          method: 'POST', auth: false,
          body: { username: $('#loginId').value.trim(), password: $('#loginPass').value },
        });
        saveSession(res.token, res);
        closeModal('authModal');
        toast(`Bem-vindo, ${res.user.username}!`, 'ok');
        renderRoute();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      } finally { btn.disabled = false; }
    });

    $('#registerForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = $('#btnSubmitRegister');
      const errEl = $('#regErr');
      errEl.classList.add('hidden');
      btn.disabled = true;
      const welcomeReward = Boolean(window.OrbiaWelcomeSlot?.isUnlocked());
      try {
        const res = await api('/api/auth/register', {
          method: 'POST', auth: false,
          body: {
            email: $('#regEmail').value.trim(),
            password: $('#regPassword').value,
            preferredCurrency: state.currency,
            welcomeReward,
          },
        });
        saveSession(res.token, res);
        closeModal('authModal');
        if (res.welcomeBonusCredited > 0) {
          window.OrbiaSound.win();
          window.OrbiaFX?.celebrateWin(document.body);
          toast(`Conta criada! +${fmtMoney(res.welcomeBonusCredited, state.currency)} de bônus creditados!`, 'ok');
        } else {
          toast('Conta criada com sucesso! Bem-vindo!', 'ok');
        }
        renderRoute();
        if (state.pendingPackageId) {
          const pkgId = state.pendingPackageId;
          state.pendingPackageId = null;
          setTimeout(() => openDepositModal(pkgId), 300);
        }
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      } finally { btn.disabled = false; }
    });

    $('#forgotForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = $('#btnSubmitForgot');
      const msgEl = $('#forgotMsg');
      const step = btn.dataset.step || '1';
      msgEl.classList.add('hidden');
      btn.disabled = true;
      try {
        if (step === '1') {
          const res = await api('/api/auth/forgot-password', {
            method: 'POST', auth: false,
            body: { email: $('#forgotEmail').value.trim() },
          });
          msgEl.className = 'text-emerald';
          msgEl.textContent = res.message || 'Código enviado! Confira seu e-mail.';
          $('#forgotStep2')?.classList.remove('hidden');
          btn.dataset.step = '2';
          btn.textContent = 'Salvar nova senha';
        } else {
          const res = await api('/api/auth/reset-password', {
            method: 'POST', auth: false,
            body: {
              email: $('#forgotEmail').value.trim(),
              code: $('#forgotCode').value.trim(),
              newPassword: $('#forgotNewPass').value,
            },
          });
          toast(res.message || 'Senha atualizada!', 'ok');
          setAuthTab('login');
        }
      } catch (err) {
        msgEl.className = 'text-danger';
        msgEl.textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    });

    $('#btnAiSuggest').addEventListener('click', async () => {
      if (!state.token) { openAuthModal('login'); return; }
      toast('Consultando assistente...', 'info');
      try {
        const d = await api('/api/llm/suggest-game', { method: 'POST', body: {} });
        toast(d.text, 'ok');
      } catch (err) { toast(err.message, 'err'); }
    });

    $('#chatFab').addEventListener('click', () => $('#chatDrawer').classList.toggle('hidden'));
    $('#chatClose').addEventListener('click', () => $('#chatDrawer').classList.add('hidden'));
    $('#chatForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const inp = $('#chatInput');
      const msg = inp.value.trim();
      if (!msg) return;
      if (!state.token) { openAuthModal('login'); toast('Entre na conta para conversar.'); return; }
      inp.value = '';
      const body = $('#chatBody');
      const me = document.createElement('div');
      me.className = 'chat-msg me';
      me.textContent = msg;
      body.appendChild(me);
      body.scrollTop = body.scrollHeight;
      try {
        const res = await api('/api/llm/support-chat', { method: 'POST', body: { message: msg } });
        const bot = document.createElement('div');
        bot.className = 'chat-msg bot';
        bot.textContent = res.text;
        body.appendChild(bot);
      } catch (err) {
        const bot = document.createElement('div');
        bot.className = 'chat-msg bot';
        bot.textContent = `Erro: ${err.message}`;
        body.appendChild(bot);
      }
      body.scrollTop = body.scrollHeight;
    });

    // Load catalogs & packages in parallel
    try {
      const [slotsRes, gamesRes, pkgRes] = await Promise.all([
        api('/api/slots', { auth: false }),
        api('/api/games', { auth: false }),
        api(`/api/payments/packages?currency=${state.currency}`, { auth: false }).catch(() => ({ packages: FALLBACK_PACKAGES })),
      ]);
      state.slots = slotsRes.slots || [];
      state.originals = gamesRes.games || [];
      state.packages = pkgRes.packages || FALLBACK_PACKAGES;
      state.plinkoTables = gamesRes.plinkoTables || null;
    } catch (_) {
      state.slots = [];
      state.originals = [];
      state.packages = FALLBACK_PACKAGES;
    }

    if (state.token) {
      try {
        const prof = await api('/api/profile');
        saveSession(state.token, prof);
      } catch (_) {
        state.token = null;
        localStorage.removeItem(TOKEN_KEY);
      }
    }

    window.addEventListener('hashchange', renderRoute);
    renderRoute();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
