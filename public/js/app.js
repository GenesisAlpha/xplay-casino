/* ============================================================================
   Orbia Casino v4 — Studio Slots Premium SPA
   ============================================================================ */
(function () {
  'use strict';

  const TOKEN_KEY = 'orbia_token';
  const CURR_KEY = 'orbia_currency';
  const REF_KEY = 'orbia_ref';

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || null,
    user: null,
    balances: { BRL: 0, EUR: 0 },
    vip: null,
    currency: localStorage.getItem(CURR_KEY) || 'BRL',
    slots: [],
    packages: [],
    searchQuery: '',
    feedTimer: null,
    balSyncTimer: null,
    payPollTimer: null,
    payCountdownTimer: null,
    lightfallHandle: null,
    snowHandle: null,
    carouselHandle: null,
    wheelHandle: null,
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

  let quickStartBusy = false;
  async function quickStartAccount() {
    if (quickStartBusy) return;
    if (state.token && state.user) {
      closeModal('authModal');
      return;
    }
    quickStartBusy = true;
    const welcomeReward = Boolean(window.OrbiaWelcomeSlot?.isUnlocked());
    const referralCode = localStorage.getItem(REF_KEY) || undefined;
    try {
      const res = await api('/api/auth/quick-start', {
        method: 'POST',
        auth: false,
        body: {
          preferredCurrency: state.currency,
          welcomeReward,
          referralCode,
        },
      });
      saveSession(res.token, res);
      closeModal('authModal');
      const credited = Number(res.welcomeBonusCredited || 0);
      if (credited > 0) {
        window.OrbiaSound?.win();
        window.OrbiaFX?.celebrateWin(document.body);
        toast(`Conta liberada! +${fmtMoney(credited, state.currency)} creditados na hora!`, 'ok');
      } else {
        window.OrbiaSound?.win();
        toast(`Bem-vindo, ${res.user?.username || 'Jogador'}! Conta pronta para jogar.`, 'ok');
      }
      renderRoute();
      if (state.pendingPackageId) {
        const pkgId = state.pendingPackageId;
        state.pendingPackageId = null;
        setTimeout(() => openDepositModal(pkgId), 280);
      }
    } catch (err) {
      toast(err.message || 'Não foi possível entrar em 1 clique.', 'err');
      openAuthModal('register');
    } finally {
      quickStartBusy = false;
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
    const refBanner = $('#regRefBanner');
    const savedRef = localStorage.getItem(REF_KEY) || '';
    if (refBanner) {
      refBanner.classList.toggle('hidden', !(tab === 'register' && savedRef));
      const refTxt = $('#regRefText');
      if (refTxt && savedRef) refTxt.textContent = `Código de indicação: ${savedRef}`;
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
    stopPayTimers();
    if (state.feedTimer) { clearInterval(state.feedTimer); state.feedTimer = null; }
    if (state.balSyncTimer) { clearInterval(state.balSyncTimer); state.balSyncTimer = null; }
    if (state.lightfallHandle) { state.lightfallHandle.destroy(); state.lightfallHandle = null; }
    if (state.carouselHandle) { state.carouselHandle.destroy(); state.carouselHandle = null; }
    if (state.wheelHandle) { state.wheelHandle.destroy(); state.wheelHandle = null; }

    const raw = getRoute();
    const route = raw.split('?')[0];
    const queryStr = raw.includes('?') ? raw.split('?')[1] : '';
    const params = new URLSearchParams(queryStr);
    highlightNav(route);
    const root = $('#viewRoot');

    if (route === '/login') { navigate('/'); openAuthModal('login'); return; }
    if (route === '/register') { navigate('/'); openAuthModal('register'); return; }
    if (route === '/') return renderLobby(root);
    if (route === '/slots' || route === '/originais' || route.startsWith('/jogo/')) return renderSlotsPage(root);
    if (route.startsWith('/slot/')) return renderSlotTheater(root, route.replace('/slot/', ''), params.get('mode'));
    if (route === '/roleta') return renderWheelPage(root);
    if (route === '/afiliados') return renderAffiliatesPage(root);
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
    { id: 'pkg_10', title: 'Iniciante', paid: 10, bonus: 10, total: 20, multiplier: '2×', badge: 'Dobro na 1ª Recarga', popular: false, vip: false, rolloverMultiplier: 25 },
    { id: 'pkg_50', title: 'Clássico', paid: 50, bonus: 100, total: 150, multiplier: '3×', badge: 'Triplo Bônus', popular: false, vip: false, rolloverMultiplier: 30 },
    { id: 'pkg_100', title: 'Ouro', paid: 100, bonus: 200, total: 300, multiplier: '3×', badge: 'Mais Popular', popular: true, vip: false, rolloverMultiplier: 30 },
    { id: 'pkg_500', title: 'VIP Fim de Ano', paid: 500, bonus: 1500, total: 2000, multiplier: '4×', badge: 'VIP Fim de Ano', popular: false, vip: true, rolloverMultiplier: 35 },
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
        ${pkgs.map((p, i) => `
          <button type="button" class="spotlight-card pkg-card card-fade-in ${p.popular ? 'pkg-popular pkg-featured' : ''} ${p.vip ? 'pkg-vip' : ''}" data-buy-pkg="${esc(p.id)}" style="animation-delay:${i * 0.1}s">
            <div class="pkg-top">
              <span class="badge ${p.vip ? 'badge-danger' : p.popular ? 'badge-gold' : 'badge-emerald'}">${esc(p.badge)}</span>
              <span class="pkg-mult">${esc(p.multiplier)}</span>
            </div>
            <div class="pkg-pay">Coloque ${sym} ${Number(p.paid).toLocaleString('pt-BR')}</div>
            <div class="pkg-get">Receba ${Number(p.total).toLocaleString('pt-BR')} Créditos</div>
            <div class="pkg-bonus">+${Number(p.bonus).toLocaleString('pt-BR')} Créditos de bônus · PIX instantâneo</div>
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
            <span class="badge badge-gold"><span class="pulse-dot"></span> Clube XPlay · ${esc(state.vip?.name || 'Bronze')}</span>
            <h1>Olá, <span class="shiny-text">${esc(state.user.username)}</span>! Sua fortuna espera.</h1>
            <p>1 Crédito = ${state.currency === 'EUR' ? '€ 1,00' : 'R$ 1,00'}. Aproveite os pacotes de Fim de Ano com até 4× em bônus ou entre direto nos 12 slots de estúdio.</p>
            <div class="flex flex-wrap gap-2">
              <a href="#/slot/house-of-ra" class="btn btn-gold btn-lg">Jogar House of Ra</a>
              <button type="button" class="btn btn-emerald btn-lg" id="heroOpenDeposit">+ Adicionar Créditos</button>
            </div>
            <div class="hero-trust">
              <span>✓ 12 Slots PixiJS HD</span>
              <span>✓ Provably Fair Auditável</span>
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
            <span class="badge badge-gold"><span class="pulse-dot"></span> Especial de Fim de Ano · 12 Slots HD</span>
            <h1>Gire grátis e <span class="shiny-text">dobre sua sorte</span> agora.</h1>
            <p>Jogue aqui mesmo antes de criar conta. Desbloqueie <strong>+20 Créditos Bônus</strong> com cadastro ultrarrápido.</p>
            <div class="hero-jackpot-pill">
              <div>
                <small>Jackpot Acumulado da Semana</small>
                <strong id="heroJackpotVal">${fmtMoney(184920, state.currency)}</strong>
              </div>
              <span class="badge badge-emerald">AO VIVO</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn btn-gold btn-lg cta-pulse" id="heroQuickStartBtn">⚡ Jogar em 1 Clique (+20 Créditos)</button>
              <a href="#/slot/house-of-ra?mode=demo" class="btn btn-ghost btn-lg">Testar Demo →</a>
            </div>
            <div class="hero-trust">
              <span>✓ Sem cadastro obrigatório</span>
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

      ${isLogged && state.user?.isGuest ? `
      <div class="guest-protect-banner mt-3">
        <div>
          <strong style="color:var(--gold-bright);font-size:0.9rem;">🛡️ Proteja sua conta e seus créditos</strong>
          <div class="muted" style="font-size:0.78rem;">Você entrou em 1 clique. Vincule um e-mail e senha no Perfil para nunca perder seu saldo.</div>
        </div>
        <a href="#/perfil" class="btn btn-gold btn-sm">Proteger Conta →</a>
      </div>` : ''}

      ${isLogged ? `
      <div class="kpi-grid mt-4">
        <div class="kpi-card"><div class="kpi-label">Saldo ${esc(state.currency)}</div><div class="kpi-val text-gold">${fmtMoney(state.balances[state.currency] || 0)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Apostas hoje</div><div class="kpi-val" id="kpiToday">—</div></div>
        <div class="kpi-card"><div class="kpi-label">Total de vitórias</div><div class="kpi-val text-emerald" id="kpiWins">—</div></div>
        <div class="kpi-card"><div class="kpi-label">Nível VIP</div><div class="kpi-val text-blue">${esc(state.vip?.name || 'Bronze')}</div></div>
      </div>` : ''}

      <div class="section-head">
        <div>
          <h2>Vitrine 3D · 12 Slots Estúdio <span class="muted" style="font-size:0.86rem;font-weight:600;">· Arraste e clique para jogar</span></h2>
        </div>
        <a href="#/slots" class="btn btn-ghost btn-sm">Ver todos (12) →</a>
      </div>
      <div id="lobbyCarouselMount"></div>

      ${packagesSectionHtml()}

      <div class="promo-strip">
        <a href="#/roleta" class="promo-tile">
          <div class="promo-tile-ico">🎡</div>
          <div>
            <h3>Roleta Diária Grátis</h3>
            <p>Gire a cada 24h e ganhe até <strong>+50 Créditos bônus</strong> na hora.</p>
          </div>
        </a>
        <a href="#/afiliados" class="promo-tile emerald">
          <div class="promo-tile-ico">🤝</div>
          <div>
            <h3>Indique e Ganhe</h3>
            <p><strong>R$ 5,00</strong> por amigo qualificado + <strong>15%</strong> recorrente.</p>
          </div>
        </a>
      </div>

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

      <div class="two-col-feed mt-4">
        <div>
          <div class="section-head" style="margin-top:8px;">
            <h2>Apostas ao Vivo</h2>
            <span class="badge badge-emerald"><span class="pulse-dot"></span> Em tempo real</span>
          </div>
          <div class="card" style="padding:0;overflow:hidden;">
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr><th>Jogador</th><th>Jogo</th><th>Aposta</th><th>Mult.</th><th class="text-right">Retorno</th></tr>
                </thead>
                <tbody id="liveFeedBody">
                  <tr><td colspan="5" class="muted text-center">Carregando feed...</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div>
          <div class="section-head" style="margin-top:8px;">
            <h2>🏆 Ranking da Semana</h2>
            <span class="badge badge-gold">Top 10</span>
          </div>
          <div class="card" style="padding:0;overflow:hidden;">
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr><th>#</th><th>Jogador</th><th>Máx.</th><th class="text-right">Ganho</th></tr>
                </thead>
                <tbody id="leaderBody">
                  <tr><td colspan="4" class="muted text-center">Carregando ranking...</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    api('/api/growth/leaderboard', { auth: false }).then((d) => {
      const lb = $('#leaderBody');
      if (!lb) return;
      if (!d.leaders || !d.leaders.length) {
        lb.innerHTML = '<tr><td colspan="4" class="muted text-center">Seja o líder desta semana!</td></tr>';
        return;
      }
      lb.innerHTML = d.leaders.slice(0, 8).map((r) => `
        <tr>
          <td class="mono text-gold">${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank}</td>
          <td><strong>${esc(r.player)}</strong></td>
          <td class="mono text-emerald">${r.bestMultiplier.toFixed(2)}×</td>
          <td class="mono text-right">${fmtMoney(r.totalWon, r.currency)}</td>
        </tr>`).join('');
    }).catch(() => {});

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
        onQuickStart: () => quickStartAccount(),
        onOpenRegister: () => openAuthModal('register'),
        onDemoHouseOfRa: () => navigate('/slot/house-of-ra?mode=demo'),
      });
    }

    const carouselMount = $('#lobbyCarouselMount');
    if (carouselMount && window.OrbiaCircularCarousel && state.slots.length) {
      state.carouselHandle = window.OrbiaCircularCarousel.mount(carouselMount, {
        items: state.slots.map((s) => ({
          src: s.tile,
          title: s.name,
          subtitle: `${s.layout} · ${s.lines} linhas · Máx. ${s.maxWin}`,
          badge: s.badge,
          slug: s.slug,
        })),
        preset: 'cylinder',
        intro: 'spin',
        captions: true,
        onItemClick: (item) => {
          if (item?.slug) navigate(`/slot/${item.slug}`);
        },
      });
    }

    const heroQuickBtn = $('#heroQuickStartBtn');
    if (heroQuickBtn) heroQuickBtn.addEventListener('click', () => quickStartAccount());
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
        ? list.map((s, i) => `<div class="card-fade-in" style="animation-delay:${i * 0.08}s">${slotCardHtml(s)}</div>`).join('')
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
              <span class="muted" style="font-size:0.75rem;margin-left:8px;">${esc(slot.layout)} · ${esc(slot.lines)} linhas · Máx. ${esc(slot.maxWin)}</span>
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

  // ── View: Daily Wheel (#/roleta) — Roleta 3D HD Canvas ──
  async function renderWheelPage(root) {
    if (!state.token) {
      root.innerHTML = `
        <div class="card text-center">
          <div id="wheelGuestPreview"></div>
          <h2 style="margin:12px 0 8px;">🎡 Roleta Diária Grátis</h2>
          <p class="muted" style="margin:0 auto 16px;max-width:440px;font-size:0.86rem;">Entre em 1 clique agora mesmo para girar todos os dias e ganhar Créditos em bônus!</p>
          <div class="flex flex-wrap justify-center gap-2">
            <button type="button" class="btn btn-gold btn-lg cta-pulse" id="whQuickBtn">⚡ Entrar em 1 Clique e Girar</button>
            <button type="button" class="btn btn-ghost btn-lg" id="whAuthBtn">Entrar com E-mail</button>
          </div>
        </div>`;
      const prevEl = $('#wheelGuestPreview');
      if (prevEl && window.OrbiaWheel3D) {
        state.wheelHandle = window.OrbiaWheel3D.mount(prevEl, { canSpin: false });
      }
      $('#whQuickBtn')?.addEventListener('click', () => quickStartAccount());
      $('#whAuthBtn')?.addEventListener('click', () => openAuthModal('login'));
      return;
    }

    const status = await api('/api/growth/wheel/status');
    const segs = status.segments || [];

    root.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h1 style="margin:0;font-size:1.5rem;">🎡 Roleta Diária Grátis</h1>
          <p class="muted" style="margin:4px 0 0;font-size:0.86rem;">1 giro grátis a cada 24h · Prêmios creditados na hora.</p>
        </div>
        <span class="badge ${status.canSpin ? 'badge-emerald' : 'badge-gold'}">${status.canSpin ? 'Giro disponível!' : 'Aguardando 24h'}</span>
      </div>
      <div class="two-col">
        <div class="card text-center">
          <div id="wheel3dMount"></div>
          <button type="button" class="btn ${status.canSpin ? 'btn-gold cta-pulse' : 'btn-ghost'} btn-lg w-full mt-2" style="max-width:320px;" id="btnSpinWheel3d" ${status.canSpin ? '' : 'disabled'}>
            ${status.canSpin ? 'Girar Agora (Grátis)' : 'Próximo giro em breve'}
          </button>
          <div class="muted mono mt-2" id="wheelCountdown3d" style="font-size:0.82rem;"></div>
        </div>
        <div class="card">
          <h3 style="margin:0 0 12px;">Seus últimos giros</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Prêmio</th><th>Data</th></tr></thead>
              <tbody id="wheelHistBody3d">
                ${status.recent?.length
                  ? status.recent.map((r) => `<tr><td class="${r.amount > 0 ? 'text-emerald' : 'muted'}"><strong>${esc(r.prizeLabel)}</strong></td><td class="muted" style="font-size:0.75rem;">${fmtDate(r.created_at)}</td></tr>`).join('')
                  : '<tr><td colspan="2" class="muted text-center">Gire pela primeira vez!</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;

    const cdEl = $('#wheelCountdown3d');
    if (!status.canSpin && status.nextSpinAt) {
      const target = new Date(status.nextSpinAt).getTime();
      const updateCd = () => {
        const left = Math.max(0, Math.floor((target - Date.now()) / 1000));
        if (left <= 0) { cdEl.textContent = 'Pronto! Recarregue para girar.'; return; }
        const h = String(Math.floor(left / 3600)).padStart(2, '0');
        const m = String(Math.floor((left % 3600) / 60)).padStart(2, '0');
        const s = String(left % 60).padStart(2, '0');
        cdEl.textContent = `Próximo giro em ${h}:${m}:${s}`;
      };
      updateCd();
      state.payCountdownTimer = setInterval(updateCd, 1000);
    }

    const spinBtn = $('#btnSpinWheel3d');
    let spinning = false;
    async function triggerWheelSpin() {
      if (spinning || !status.canSpin) return;
      spinning = true;
      if (spinBtn) spinBtn.disabled = true;
      state.wheelHandle?.setCanSpin(false);
      try {
        const res = await api('/api/growth/wheel/spin', { method: 'POST', body: {} });
        const finish = () => {
          if (res.balances) state.balances = res.balances;
          syncHeader();
          if (res.amount > 0) {
            window.OrbiaSound?.win();
            window.OrbiaFX?.celebrateWin(root);
            toast(`Parabéns! Você ganhou ${res.prizeLabel}!`, 'ok');
          } else {
            toast('Tente novamente amanhã!', 'info');
          }
          renderWheelPage(root);
        };
        if (state.wheelHandle) {
          state.wheelHandle.spinToSegment(res.segmentId, finish);
        } else {
          finish();
        }
      } catch (err) {
        spinning = false;
        if (spinBtn) spinBtn.disabled = false;
        state.wheelHandle?.setCanSpin(Boolean(status.canSpin));
        toast(err.message, 'err');
      }
    }

    const wheelMount = $('#wheel3dMount');
    if (wheelMount && window.OrbiaWheel3D) {
      state.wheelHandle = window.OrbiaWheel3D.mount(wheelMount, {
        segments: segs,
        canSpin: Boolean(status.canSpin),
        onSpin: triggerWheelSpin,
      });
    }
    spinBtn?.addEventListener('click', triggerWheelSpin);
  }

  // ── View: Affiliates / Indique e Ganhe (#/afiliados) ─────────────────────
  async function renderAffiliatesPage(root) {
    if (!state.token) {
      root.innerHTML = `<div class="card text-center"><h2>🤝 Indique e Ganhe</h2><p class="muted">Ganhe <strong>R$ 5,00</strong> por cada amigo que depositar R$ 20+ e mais <strong>15%</strong> recorrente de comissão!</p><button class="btn btn-gold" id="affAuthBtn">Criar conta e pegar meu link</button></div>`;
      $('#affAuthBtn').addEventListener('click', () => openAuthModal('register'));
      return;
    }
    const data = await api('/api/affiliates/me');
    const st = data.stats;
    const canClaim = st.availableCommission >= st.minClaim;
    const waText = encodeURIComponent(`Venha jogar no XPlay Orbia e ganhe R$ 20 de bônus de boas-vindas! ${data.shareUrl}`);

    root.innerHTML = `
      <h1 style="margin:0 0 6px;font-size:1.5rem;">🤝 Indique e Ganhe</h1>
      <p class="muted" style="margin:0 0 18px;">Ganhe <strong>R$ ${st.cpaAmount},00</strong> por indicado que depositar R$ 20+ e <strong>${st.revSharePct}%</strong> sobre as apostas líquidas reais dos seus convidados.</p>

      <div class="card mb-3 spotlight-card" style="border-color:rgba(245,184,46,0.45);background:linear-gradient(135deg,rgba(245,184,46,0.10),rgba(15,22,38,0.92));">
        <label style="font-size:0.74rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Seu link exclusivo de indicação</label>
        <div class="aff-link-box mt-1">
          <div class="pix-copy" id="affShareUrl">${esc(data.shareUrl)}</div>
          <div class="flex gap-2">
            <button type="button" class="btn btn-gold btn-sm" id="btnCopyAff">Copiar link</button>
            <a class="btn btn-emerald btn-sm" href="https://wa.me/?text=${waText}" target="_blank" rel="noopener">Compartilhar WhatsApp</a>
          </div>
          <p class="muted" style="margin:8px 0 0;font-size:0.74rem;">Ganhe por cada amigo que se cadastrar e depositar. Comissão disponível para resgate quando atingir R$ 20,00.</p>
        </div>
      </div>

      <div class="kpi-grid mb-3">
        <div class="kpi-card"><div class="kpi-label">Amigos indicados</div><div class="kpi-val">${st.totalInvited}</div></div>
        <div class="kpi-card"><div class="kpi-label">Depositantes ativos</div><div class="kpi-val text-blue">${st.qualifiedDepositors}</div></div>
        <div class="kpi-card"><div class="kpi-label">Comissão disponível</div><div class="kpi-val text-emerald">${fmtMoney(st.availableCommission, 'BRL')}</div></div>
        <div class="kpi-card"><div class="kpi-label">Total já resgatado</div><div class="kpi-val text-gold">${fmtMoney(st.claimedCommission, 'BRL')}</div></div>
      </div>

      <div class="card mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong>Resgatar comissões para carteira BRL</strong>
          <div class="muted" style="font-size:0.78rem;">Disponível para resgate imediato na sua carteira BRL a partir de ${fmtMoney(st.minClaim, 'BRL')}.</div>
        </div>
        <button type="button" class="btn ${canClaim ? 'btn-emerald' : 'btn-ghost'}" id="btnClaimAff" ${canClaim ? '' : 'disabled'}>
          Resgatar ${fmtMoney(st.availableCommission, 'BRL')}
        </button>
      </div>

      <div class="card" style="padding:0;overflow:hidden;">
        <div style="padding:14px 18px;border-bottom:1px solid var(--border);"><h3 style="margin:0;">Convidados recentes</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Jogador</th><th>Status</th><th>Comissão</th><th>Data</th></tr></thead>
            <tbody>
              ${data.referrals?.length
                ? data.referrals.map((r) => `
                  <tr>
                    <td><strong>${esc(r.player)}</strong></td>
                    <td><span class="badge ${r.qualified ? 'badge-emerald' : 'badge-gold'}">${r.qualified ? 'Qualificado' : 'Pendente'}</span></td>
                    <td class="mono text-emerald">${fmtMoney(r.commissionEarned, 'BRL')}</td>
                    <td class="muted" style="font-size:0.75rem;">${fmtDate(r.created_at)}</td>
                  </tr>`).join('')
                : '<tr><td colspan="4" class="muted text-center">Compartilhe seu link para começar a ganhar!</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;

    $('#btnCopyAff')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(data.shareUrl)
        .then(() => toast('Link de indicação copiado!', 'ok'))
        .catch(() => toast('Selecione e copie o link.', 'info'));
    });
    $('#btnClaimAff')?.addEventListener('click', async () => {
      const btn = $('#btnClaimAff');
      btn.disabled = true;
      try {
        const res = await api('/api/affiliates/claim', { method: 'POST', body: {} });
        if (res.balances) state.balances = res.balances;
        syncHeader();
        window.OrbiaSound?.win();
        toast(`Comissão de ${fmtMoney(res.claimed, 'BRL')} creditada na sua carteira!`, 'ok');
        renderAffiliatesPage(root);
      } catch (err) {
        btn.disabled = false;
        toast(err.message, 'err');
      }
    });
  }

  // ── Payment Panel (clean labels, Credit Packages, CPF + Name & auto-poll) ─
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

      let selected = methods[0]?.id || 'misticpay';
      let chosenPkgId = selectedPackageId && pkgs.some((p) => p.id === selectedPackageId)
        ? selectedPackageId
        : (pkgs.find((p) => p.popular)?.id || pkgs[0]?.id || null);
      let showIdentityInputs = !(state.user?.hasCpf && state.user?.fullName);
      const sym = data.symbol || (state.currency === 'EUR' ? '€' : 'R$');

      container.innerHTML = `
        <div class="field" style="gap:14px;">
          <div class="field">
            <label>Escolha seu pacote com bônus (1 Crédito = ${state.currency === 'EUR' ? '€ 1,00' : 'R$ 1,00'})</label>
            <div class="dep-pkg-grid" id="depPkgList">
              ${pkgs.map((p) => `
                <button type="button" class="dep-pkg-pill ${p.id === chosenPkgId ? 'active' : ''}" data-dpkg="${esc(p.id)}">
                  <strong>${sym} ${Number(p.paid).toLocaleString('pt-BR')} → ${Number(p.total).toLocaleString('pt-BR')} Créd.</strong>
                  <span>${esc(p.multiplier)} · +${Number(p.bonus).toLocaleString('pt-BR')} bônus</span>
                </button>`).join('')}
            </div>
          </div>

          <div class="field">
            <label for="depAmount">Ou informe outro valor (${esc(state.currency)})</label>
            <input id="depAmount" class="input mono" type="number" step="1" min="${data.minDeposit}" max="${data.maxDeposit}" value="${pkgs.find((p) => p.id === chosenPkgId)?.paid || 100}">
            ${state.currency === 'BRL'
              ? `<div class="quick-bets">
                   <button type="button" class="quick-btn" data-dquick="1">R$ 1</button>
                   <button type="button" class="quick-btn" data-dquick="5">R$ 5 (Teste)</button>
                   <button type="button" class="quick-btn" data-dquick="20">R$ 20</button>
                   <button type="button" class="quick-btn" data-dquick="50">R$ 50</button>
                 </div>`
              : ''}
            <small class="muted" style="font-size:0.72rem;">Mín: ${fmtMoney(data.minDeposit)} · Máx: ${fmtMoney(data.maxDeposit)}</small>
          </div>

          <div class="pay-grid" id="payMethodsList">
            ${methods.map((m) => `
              <div class="pay-option ${m.id === selected ? 'active' : ''}" data-provider="${esc(m.id)}">
                <div class="pay-option-ico">${m.shortName === 'PIX' || m.id === 'misticpay' || m.id === 'pixgo' || m.id === 'pix_manual' ? '⚡' : m.id === 'stripe' ? '💳' : m.id === 'crypto_usdt' ? '₮' : m.id === 'demo_instant' ? '🎁' : '🏦'}</div>
                <div class="pay-option-body">
                  <div class="pay-option-title">${esc(m.name)}</div>
                  <div class="pay-option-sub">${esc(m.eta)} · ${esc(m.feeLabel)}</div>
                </div>
                <span class="badge ${m.role === 'primary' ? 'badge-emerald' : 'badge-gold'}">${esc(m.badge)}</span>
              </div>`).join('')}
          </div>

          <div class="field" id="depCpfWrap">
            ${!showIdentityInputs
              ? `<div class="cpf-saved-pill" id="cpfSavedPill">
                   <span>✓ Titular: <strong>${esc(state.user.fullName)}</strong> · <span class="mono">${esc(state.user.cpfMasked)}</span></span>
                   <button type="button" class="text-link-btn" id="btnEditCpf">Alterar</button>
                 </div>`
              : ''}
            <div class="field ${!showIdentityInputs ? 'hidden' : ''}" id="cpfInputBox" style="gap:10px;">
              <div class="field">
                <label for="depFullName">Nome completo do titular PIX</label>
                <input id="depFullName" class="input" type="text" placeholder="Seu nome completo" value="${esc(state.user?.fullName || '')}" autocomplete="name">
              </div>
              <div class="field">
                <label for="depCpf">CPF ou CNPJ do titular PIX (mesma titularidade)</label>
                <input id="depCpf" class="input mono" type="text" inputmode="numeric" maxlength="18" placeholder="000.000.000-00" autocomplete="off">
                <small class="muted" style="font-size:0.7rem;">Para sua segurança, o pagamento PIX deve partir da mesma titularidade informada.</small>
              </div>
            </div>
          </div>

          <button type="button" class="btn btn-gold btn-lg w-full" id="btnStartDeposit">Gerar pagamento seguro</button>
          <div id="depResultBox"></div>
        </div>`;

      const amountInput = $('#depAmount', container);
      const cpfWrap = $('#depCpfWrap', container);
      const cpfInput = $('#depCpf', container);
      const nameInput = $('#depFullName', container);

      function syncCpfVisibility() {
        const needsCpf = state.currency === 'BRL' && (selected === 'misticpay' || selected === 'pixgo');
        cpfWrap.classList.toggle('hidden', !needsCpf);
      }
      syncCpfVisibility();

      if (cpfInput) {
        cpfInput.addEventListener('input', () => {
          cpfInput.value = formatCpfInput(cpfInput.value);
        });
      }
      $('#btnEditCpf', container)?.addEventListener('click', () => {
        showIdentityInputs = true;
        $('#cpfSavedPill', container)?.classList.add('hidden');
        $('#cpfInputBox', container)?.classList.remove('hidden');
        nameInput?.focus();
      });

      container.querySelectorAll('[data-dquick]').forEach((qb) => {
        qb.addEventListener('click', () => {
          const val = Number(qb.dataset.dquick);
          amountInput.value = val;
          const match = pkgs.find((p) => Number(p.paid) === val);
          chosenPkgId = match ? match.id : null;
          container.querySelectorAll('[data-dpkg]').forEach((x) => {
            x.classList.toggle('active', Boolean(match && x.dataset.dpkg === match.id));
          });
        });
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
        if (showIdentityInputs) {
          if (cpfInput && cpfInput.value.trim()) body.cpf = cpfInput.value.trim();
          if (nameInput && nameInput.value.trim()) body.fullName = nameInput.value.trim();
        }
        btn.disabled = true;
        btn.textContent = 'Gerando cobrança...';
        stopPayTimers();
        try {
          const res = await api('/api/payments/deposit', { method: 'POST', body });
          const pay = res.payment;
          const pp = res.providerPayload || {};
          const box = $('#depResultBox', container);

          if (body.cpf || body.fullName) {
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
      const u = state.user || {};
      const minWd = state.currency === 'EUR' ? Number(u.minWithdrawEUR || 25) : Number(u.minWithdrawBRL || 100);

      tabBody.innerHTML = `
        <form id="withdrawForm" class="field" style="gap:11px;">
          <div class="kyc-grid">
            <div class="field">
              <label for="wdMethod">Método</label>
              <select id="wdMethod" class="select">
                ${state.currency === 'BRL'
                  ? '<option value="misticpay">PIX</option><option value="crypto_usdt">USDT (TRC20)</option>'
                  : '<option value="sepa_manual">Transferência SEPA</option><option value="crypto_usdt">USDT (TRC20)</option>'}
              </select>
            </div>
            <div class="field">
              <label for="wdAmount">Valor (${esc(state.currency)})</label>
              <input id="wdAmount" class="input mono" type="number" step="1" min="1" value="${minWd}" required>
            </div>
          </div>
          <div class="kyc-grid">
            <div class="field">
              <label for="wdFullName">Nome completo (KYC)</label>
              <input id="wdFullName" class="input" type="text" placeholder="Nome igual ao banco" value="${esc(u.fullName || '')}" required>
            </div>
            <div class="field">
              <label for="wdCpf">${state.currency === 'BRL' ? 'CPF ou CNPJ' : 'Documento'}</label>
              <input id="wdCpf" class="input mono" type="text" placeholder="${state.currency === 'BRL' ? '000.000.000-00' : 'Passaporte / NIF'}" required>
            </div>
          </div>
          <div class="kyc-grid">
            <div class="field">
              <label for="wdEmail">E-mail</label>
              <input id="wdEmail" class="input" type="email" value="${esc(u.email || '')}" required>
            </div>
            <div class="field">
              <label for="wdWhatsApp">WhatsApp</label>
              <input id="wdWhatsApp" class="input mono" type="tel" placeholder="+55 11 99999-9999" value="${esc(u.whatsapp || '')}" required>
            </div>
          </div>
          <div class="field">
            <label for="wdAddress">Morada / Endereço completo</label>
            <input id="wdAddress" class="input" type="text" placeholder="Rua, número, cidade, país / CEP" value="${esc(u.address || '')}" required>
          </div>
          <div class="field">
            <label for="wdDest">${state.currency === 'BRL' ? 'Chave PIX de destino' : 'IBAN SEPA ou Carteira USDT'}</label>
            <input id="wdDest" class="input" type="text" placeholder="${state.currency === 'BRL' ? 'CPF, e-mail, telefone ou chave aleatória' : 'PT50... ou T...'}" required>
          </div>
          <button type="submit" class="btn btn-gold btn-lg w-full">Solicitar saque (validação KYC)</button>
          <p class="muted" style="margin:0;font-size:0.74rem;">Saques passam por validação manual rápida de KYC antes do pagamento. Em caso de recusa, o valor retorna integralmente ao saldo.</p>
        </form>`;

      const wdCpfEl = $('#wdCpf');
      if (state.currency === 'BRL' && wdCpfEl) {
        wdCpfEl.addEventListener('input', () => { wdCpfEl.value = formatCpfInput(wdCpfEl.value); });
      }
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
              fullName: $('#wdFullName').value.trim(),
              cpf: $('#wdCpf').value.trim(),
              email: $('#wdEmail').value.trim(),
              whatsapp: $('#wdWhatsApp').value.trim(),
              address: $('#wdAddress').value.trim(),
            },
          });
          if (out.balances) state.balances = out.balances;
          syncHeader();
          toast('Saque registrado! Aguarde a validação KYC da nossa equipe.', 'ok');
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
            <div class="field"><label>Slot</label>
              <select id="vfGame" class="select">
                ${state.slots.map((s) => `<option value="${esc(s.slug)}">${esc(s.name)}</option>`).join('')}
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
              : b.claimed
                ? '<button class="btn btn-ghost w-full" disabled>✓ Cashback da semana resgatado</button>'
                : b.canClaim
                  ? `<button class="btn btn-emerald w-full" data-claim="${esc(b.code)}">Resgatar ${fmtMoney(b.amount, b.currency)}</button>`
                  : `<span class="badge badge-blue" style="align-self:flex-start;">Disponível acima de ${fmtMoney(2, b.currency)} (atual: ${fmtMoney(b.amount, b.currency)})</span>`}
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
      ${u.isGuest ? `
      <div class="card guest-protect-card mb-3">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <span class="badge badge-gold">Conta 1 Clique</span>
            <h3 style="margin:8px 0 2px;">🛡️ Proteja sua conta</h3>
            <p class="muted" style="margin:0;font-size:0.84rem;">Vincule um e-mail e uma senha para acessar seu saldo e ganhos em qualquer dispositivo.</p>
          </div>
        </div>
        <form id="linkAccountForm" class="kyc-grid mt-2" style="align-items:end;">
          <div class="field">
            <label for="linkEmail">Seu E-mail</label>
            <input id="linkEmail" class="input" type="email" placeholder="voce@email.com" autocomplete="email" required>
          </div>
          <div class="field">
            <label for="linkPass">Criar Senha</label>
            <input id="linkPass" class="input" type="password" placeholder="Mínimo 6 caracteres" autocomplete="new-password" required minlength="6">
          </div>
          <div style="grid-column:1/-1;">
            <button type="submit" class="btn btn-emerald w-full" id="btnLinkAccount">Vincular E-mail e Proteger Conta</button>
          </div>
        </form>
      </div>` : ''}
      <div class="two-col">
        <div class="card">
          <div class="flex items-center gap-3 mb-3">
            <div class="user-avatar" style="width:52px;height:52px;font-size:1.3rem;">${esc(u.username.slice(0, 1).toUpperCase())}</div>
            <div>
              <h3 style="margin:0;">${esc(u.username)}</h3>
              <div class="muted" style="font-size:0.82rem;">${esc(u.email || 'Conta instantânea')} · <span class="badge badge-gold">${esc(u.role)}</span></div>
            </div>
          </div>
          <form id="profileForm" class="field" style="gap:12px;">
            <div class="field"><label for="pfUser">Usuário</label><input id="pfUser" class="input" value="${esc(u.username)}" required></div>
            ${u.isGuest ? '' : `<div class="field"><label for="pfEmail">E-mail</label><input id="pfEmail" class="input" type="email" value="${esc(u.email)}" required></div>`}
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

    $('#linkAccountForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = $('#btnLinkAccount');
      if (btn) btn.disabled = true;
      try {
        const res = await api('/api/auth/link-account', {
          method: 'POST',
          body: {
            email: $('#linkEmail').value.trim(),
            password: $('#linkPass').value,
          },
        });
        saveSession(res.token || state.token, res);
        window.OrbiaSound?.win();
        toast('Conta protegida com sucesso!', 'ok');
        renderProfilePage(root);
      } catch (err) {
        if (btn) btn.disabled = false;
        toast(err.message, 'err');
      }
    });

    $('#profileForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const body = { username: $('#pfUser').value.trim(), preferredCurrency: $('#pfCurr').value };
        const pfEmail = $('#pfEmail');
        if (pfEmail) body.email = pfEmail.value.trim();
        const res = await api('/api/profile', {
          method: 'PUT',
          body,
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
        <div style="padding:16px 20px;border-bottom:1px solid var(--border);"><h3 style="margin:0;">Fila de Saques &amp; Validação KYC Manual</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>ID</th><th>Usuário</th><th>Valor</th><th>KYC &amp; Destino</th><th>Risco IA</th><th>Status</th><th>Ações</th></tr></thead>
            <tbody>
              ${pays.payments.filter((p) => p.type === 'withdraw').length
                ? pays.payments.filter((p) => p.type === 'withdraw').map((p) => {
                  const kyc = p.meta?.kyc || {};
                  const risk = p.meta?.riskAssessment || null;
                  const waDigits = String(kyc.whatsapp || '').replace(/\D+/g, '');
                  return `
                    <tr>
                      <td class="mono">#${p.id}</td>
                      <td><strong>${esc(p.username)}</strong><div class="muted" style="font-size:0.7rem;">Dep. real: ${fmtMoney(p.realDepositedBRL || 0, 'BRL')}</div></td>
                      <td class="mono text-gold">${fmtMoney(p.amount, p.currency)}</td>
                      <td class="kyc-detail">
                        ${kyc.fullName ? `<div><strong>${esc(kyc.fullName)}</strong> · <span class="mono">${esc(kyc.cpf || '—')}</span></div>` : ''}
                        ${kyc.email ? `<div class="muted">${esc(kyc.email)}</div>` : ''}
                        ${kyc.address ? `<div class="muted">${esc(kyc.address)}</div>` : ''}
                        ${waDigits ? `<div><a href="https://wa.me/${waDigits}" target="_blank" rel="noopener" class="text-emerald">WhatsApp: ${esc(kyc.whatsapp)}</a></div>` : ''}
                        <div>Chave: <code class="mono">${esc(p.meta?.destination || '—')}</code></div>
                      </td>
                      <td>${risk ? `<span class="risk-badge risk-${esc(risk.level)}">${esc(risk.level)}</span><div class="muted" style="font-size:0.68rem;max-width:170px;white-space:normal;">${esc(risk.summary || '')}</div>` : '<span class="muted">Pendente</span>'}</td>
                      <td><span class="badge ${p.status === 'completed' ? 'badge-emerald' : p.status === 'pending' ? 'badge-gold' : 'badge-danger'}">${esc(p.status)}</span></td>
                      <td>${p.status === 'pending'
                        ? `<button class="btn btn-emerald btn-sm" data-adm-app="${p.id}">Marcar Pago</button> <button class="btn btn-danger btn-sm" data-adm-rej="${p.id}">Estornar</button>`
                        : '<span class="muted">—</span>'}</td>
                    </tr>`;
                }).join('')
                : '<tr><td colspan="7" class="muted text-center">Nenhum saque solicitado ainda.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card mb-3" style="padding:0;overflow:hidden;">
        <div style="padding:16px 20px;border-bottom:1px solid var(--border);"><h3 style="margin:0;">Todos os Pagamentos &amp; Depósitos</h3></div>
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

    // Capture referral code from ?ref=CODE
    try {
      const refParam = new URLSearchParams(location.search).get('ref');
      if (refParam && /^XP[A-Z0-9]{4,10}$/i.test(refParam.trim())) {
        localStorage.setItem(REF_KEY, refParam.trim().toUpperCase());
      }
    } catch (_) {}

    if (window.OrbiaFX) {
      state.snowHandle = window.OrbiaFX.mountSnow($('#snowCanvas'));
      window.OrbiaFX.mountSidebarBeams?.($('#sidebarFxCanvas'));
    }
    syncSnowUI();
    syncMuteUI();
    syncHeader();
    document.body.classList.add('xmas-mode');

    // Listen to low-balance events emitted by the 12 studio slots iframe
    window.addEventListener('message', (ev) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data && ev.data.type === 'apex:low-balance') {
        toast('Saldo insuficiente. Adicione saldo para continuar jogando.', 'info');
        openDepositModal();
      }
    });

    // Global events
    $('#btnQuickStartTop')?.addEventListener('click', () => quickStartAccount());
    $('#btnQuickStartModal')?.addEventListener('click', () => quickStartAccount());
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
      const referralCode = localStorage.getItem(REF_KEY) || undefined;
      try {
        const res = await api('/api/auth/register', {
          method: 'POST', auth: false,
          body: {
            email: $('#regEmail').value.trim(),
            password: $('#regPassword').value,
            preferredCurrency: state.currency,
            welcomeReward,
            referralCode,
          },
        });
        saveSession(res.token, res);
        closeModal('authModal');
        if (res.welcomeBonusCredited > 0) {
          window.OrbiaSound.win();
          window.OrbiaFX?.celebrateWin(document.body);
          toast(`Conta criada! +${fmtMoney(res.welcomeBonusCredited, state.currency)} de bônus creditados!`, 'ok');
        } else if (res.bonusBlockedByIp) {
          toast('Conta criada! Bônus de entrada já utilizado nesta rede.', 'info');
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

    // Load slots & packages in parallel
    try {
      const [slotsRes, pkgRes] = await Promise.all([
        api('/api/slots', { auth: false }),
        api(`/api/payments/packages?currency=${state.currency}`, { auth: false }).catch(() => ({ packages: FALLBACK_PACKAGES })),
      ]);
      state.slots = slotsRes.slots || [];
      state.packages = pkgRes.packages || FALLBACK_PACKAGES;
    } catch (_) {
      state.slots = [];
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

    window.OrbiaPopups?.init({
      getState: () => state,
      onQuickJoin: () => quickStartAccount(),
      onOpenDeposit: (pkgId) => openDepositModal(pkgId),
      onNavigateSlot: (slug) => navigate(`/slot/${slug}`),
    });
  }

  
  // ── PWA Install Prompt ──
  let pwaDeferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    pwaDeferredPrompt = e;
    const banner = document.createElement('div');
    banner.className = 'pwa-install-banner';
    banner.innerHTML = `
      <div class="pwa-text">Instale o XPlay Orbia no seu dispositivo para jogar mais rápido e receber notificações.</div>
      <button type="button" class="btn-pwa-install" id="btnPwaInstall">Instalar App</button>
      <button type="button" class="btn-pwa-close" id="btnPwaClose">✕</button>
    `;
    document.body.appendChild(banner);
    document.getElementById('btnPwaInstall')?.addEventListener('click', async () => {
      if (pwaDeferredPrompt) {
        pwaDeferredPrompt.prompt();
        const choice = await pwaDeferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          banner.classList.add('hidden');
        }
        pwaDeferredPrompt = null;
      }
    });
    document.getElementById('btnPwaClose')?.addEventListener('click', () => {
      banner.classList.add('hidden');
    });
  });

  // ── Micro-interações globais ──
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button.btn-gold, button.btn-emerald');
    if (btn && !e.target.classList.contains('wslot-link')) {
      const spark = document.createElement('div');
      spark.className = 'orbia-click-spark';
      spark.style.left = e.clientX + 'px';
      spark.style.top = e.clientY + 'px';
      document.body.appendChild(spark);
      setTimeout(() => spark.remove(), 450);
    }
  });

document.addEventListener('DOMContentLoaded', init);
})();
