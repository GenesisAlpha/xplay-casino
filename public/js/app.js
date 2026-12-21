/* =====================================================================
   Portal · app.js
   - Roteamento por hash (/, /jogos, /carteira, /apostas, /perfil)
   - Auth JWT (sessionStorage)
   - API do backend com cabecalho Authorization: Bearer
   - Catalogo de jogos local (miniaturas SVG com lazy loading)
   - Toque/gestos (swipe nos cards, alvo polegar >= 48px)
   - PWA: service worker + prompt de instalacao
   ===================================================================== */

const API = ''; // mesma origem
const TOKEN_KEY = 'portal_token';
const GAMES_PER_PAGE = 24;

// Catalogo de jogos (miniaturas geradas em SVG data-uri -> funciona off-line).
const GAMES = [
  { id: 'slots-1',  name: 'Fortuna Tigre',  type: 'slots',  minBet: 0.50,  color: '#f59e0b', label: 'Popular' },
  { id: 'slots-2',  name: 'Gates 21',       type: 'slots',  minBet: 0.20,  color: '#ef4444', label: 'Novo' },
  { id: 'roleta',   name: 'Roleta Europeia',type: 'roleta',  minBet: 1.00,  color: '#3b82f6', label: 'Ao vivo' },
  { id: 'blackjack',name: 'Blackjack 21',   type: 'cartas',  minBet: 2.00,  color: '#8b5cf6', label: 'Ao vivo' },
  { id: 'bingo',    name: 'Bingo 90',       type: 'bingo',   minBet: 0.10,  color: '#ec4899', label: 'Jackpot' },
  { id: 'crash',    name: 'Till Dawn',      type: 'crash',   minBet: 0.50,  color: '#06b6d4', label: 'Tendência' },
  { id: 'plinko',   name: 'Plinko',         type: 'arcade',  minBet: 0.20,  color: '#84cc16', label: 'Rápido' },
  { id: 'mines',    name: 'Minas',          type: 'arcade',  minBet: 0.10,  color: '#ef4444', label: 'Ao vivo' },
  { id: 'slots-3',  name: 'ICONIC 21',      type: 'slots',  minBet: 0.30,  color: '#a855f7', label: 'Novo' },
  { id: 'slots-4',  name: 'Henk Wolff',     type: 'slots',  minBet: 0.40,  color: '#f59e0b', label: 'Popular' },
  { id: 'aviator',  name: 'Aviator',        type: 'crash',   minBet: 0.10,  color: '#10b981', label: 'Tendência' },
  { id: 'dados',    name: 'Dados',          type: 'arcade',  minBet: 0.50,  color: '#0ea5e9', label: 'Rápido' },
];

let token = null;
let usuario = null;
let deferredInstallPrompt = null;
let jogoSelecionado = null;

/* ---------- Util ---------- */
function $ (sel, el = document) { return el.querySelector(sel); }
function $$ (sel, el = document) { return Array.from(el.querySelectorAll(sel)); }

function moeda(v) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'EUR' }).format(v || 0);
}

function toast(msg, tipo = 'info') {
  const t = $('#toast');
  const box = document.createElement('div');
  box.className = `toast-item ${tipo === 'erro' ? 'border-red-500/50 text-red-300' : 'border-brand/50 text-brand-300'}`;
  box.innerHTML = `<span class="w-1 h-5 rounded-full ${tipo === 'erro' ? 'bg-red-400' : 'bg-brand'}"></span><span>${msg}</span>`;
  t.classList.remove('hidden');
  t.appendChild(box);
  setTimeout(() => { box.style.opacity = '0'; setTimeout(() => box.remove(), 300); }, 3000);
}

/* ---------- API ---------- */
function headers(autenticado = true) {
  const h = { 'Content-Type': 'application/json' };
  if (autenticado && token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

async function fetchApi(path, { method = 'GET', body, autenticado = true } = {}) {
  const res = await fetch(`${API}${path}`, {
    method, headers: headers(autenticado),
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin'
  });
  if (res.status === 401) {
    logout();
    throw new Error('sessao_expirada');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `erro ${res.status}`);
  return data;
}

/* ---------- Auth ---------- */
async function login() {
  const user = $('#loginUser').value.trim();
  const pass = $('#loginPass').value;
  if (!user || !pass) return toast('Informe usuario e senha.', 'erro');
  const btn = $('#btnLogin');
  const txt = btn.textContent;
  btn.disabled = true; btn.textContent = 'Entrando...';
  try {
    const data = await fetchApi('/api/auth/login', { method: 'POST', body: { username: user, password: pass }, autenticado: false });
    token = data.token;
    usuario = data.user;
    sessionStorage.setItem(TOKEN_KEY, token);
    $('#erroLogin').classList.add('hidden');
    navegar('/');
  } catch (err) {
    $('#erroLogin').textContent = err.message.includes('invalida') ? 'Usuario ou senha incorretos.' : err.message;
    $('#erroLogin').classList.remove('hidden');
    toast('Falha ao entrar.', 'erro');
  } finally {
    btn.disabled = false; btn.textContent = txt;
  }
}

function logout() {
  token = null; usuario = null;
  sessionStorage.removeItem(TOKEN_KEY);
  navegar('/login');
}

/* ---------- PWA ---------- */
function registrarSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then((reg) => console.log('[SW] registrado', reg.scope))
      .catch((err) => console.warn('[SW] falhou', err));
  }
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  toast('Disponível para instalar na tela inicial.', 'info');
});

async function instalarPWA() {
  if (!deferredInstallPrompt) { toast('Já instalado ou não disponível.'); return; }
  deferredInstallPrompt.prompt();
  const { outcome } = await deferredInstallPrompt.userChoice;
  console.log('[PWA] install outcome', outcome);
  deferredInstallPrompt = null;
  if (outcome === 'accepted') toast('Aplicativo instalado.');
}

/* ---------- Carregamento de dados ---------- */
async function carregarSaldo(el = null) {
  try {
    const { balance, currency } = await fetchApi('/api/wallet/balance');
    const txt = moeda(balance);
    for (const e of [el, $('#saldoHeader'), $('#saldoCarteira'), $('#saldoMenu'), $('#saldoHome'), $('#saldoPerfil')].filter(Boolean)) {
      e.textContent = e.id === 'saldoHome' ? txt : (e.id === 'saldoCarteira' ? txt : txt);
    }
  } catch (_) { /* sem sessao */ }
}

async function carregarJogos() {
  const grade = $('#gradeJogos');
  grade.innerHTML = '';
  GAMES.slice(0, GAMES_PER_PAGE).forEach((jogo) => {
    const card = document.createElement('a');
    card.href = '#';
    card.className = 'card-jogo block';
    card.dataset.id = jogo.id;
    card.dataset.type = jogo.type;
    card.dataset.minbet = jogo.minBet;
    card.dataset.color = jogo.color;
    card.innerHTML = `
      <div class="card-jogo__thumb lazy" data-src="${miniatura(jogo)}" alt="${jogo.name}"></div>
      <span class="card-jogo__badge">${jogo.label}</span>
      <div class="card-jogo__body">
        <p class="card-jogo__title">${escapeHtml(jogo.name)}</p>
        <p class="card-jogo__sub">${jogo.type} · aposta min. ${moeda(jogo.minBet)}</p>
        <span class="swipe-hint">toque para jogar</span>
      </div>
    `;
    card.addEventListener('click', (ev) => {
      ev.preventDefault();
      selecionarJogo(card, jogo);
    });
    // gesto de toque/swipe no card
    adicionarGestoCard(card);
    grade.appendChild(card);
  });
  observarLazy();
}

function miniatura(jogo) {
  // SVG data-uri com a cor do jogo (funciona off-line e dispara lazy loading).
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${jogo.color}"/><stop offset="100%" stop-color="#0f172a"/></linearGradient></defs>
      <rect width="400" height="300" rx="12" fill="url(#g)"/>
      <text x="50%" y="50%" font-family="sans-serif" font-size="26" font-weight="800" fill="#fff" text-anchor="middle" dy="0.35em">${jogo.name.slice(0,14)}</text>
    </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (m) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;" })[m]);
}

function selecionarJogo(card, jogo) {
  if (jogoSelecionado === jogo.id) {
    jogoSelecionado = null;
    $$('.card-jogo').forEach(c => c.classList.remove('ring-2','ring-brand','ring-offset-2','ring-offset-slate-900'));
    $('#btnJogarRapido').classList.add('opacity-50','pointer-events-none');
    return;
  }
  jogoSelecionado = jogo.id;
  $$('.card-jogo').forEach(c => c.classList.remove('ring-2','ring-brand','ring-offset-2','ring-offset-slate-900'));
  card.classList.add('ring-2','ring-brand','ring-offset-2','ring-offset-slate-900');
  $('#btnJogarRapido').classList.remove('opacity-50','pointer-events-none');
  toast(`${jogo.name} selecionado (min. ${moeda(jogo.minBet)})`);
}

async function jogarSelecionado() {
  if (!jogoSelecionado) return toast('Selecione um jogo primeiro.');
  if (!token) return navegar('/login');
  const jogo = GAMES.find(g => g.id === jogoSelecionado);
  try {
    const res = await fetchApi('/api/bets', { method: 'POST', body: { gameType: jogo.type, stake: jogo.minBet } });
    toast(res.result === 'won' ? `Ganhou ${moeda(res.payout)}!` : 'Aposta encerrada.', res.result === 'won' ? 'info' : 'info');
    carregarSaldo();
    carregarApostas();
    jogoSelecionado = null;
    $$('.card-jogo').forEach(c => c.classList.remove('ring-2','ring-brand','ring-offset-2','ring-offset-slate-900'));
    $('#btnJogarRapido').classList.add('opacity-50','pointer-events-none');
  } catch (err) {
    toast(err.message.includes('saldo') ? 'Saldo insuficiente.' : 'Erro ao apostar.', 'erro');
  }
}

async function carregarApostas() {
  if (!token) return;
  try {
    const { bets } = await fetchApi('/api/bets/history', { limit: 10 });
    const el = $('#listaApostas');
    const vazio = $('#vazioApostas');
    el.innerHTML = '';
    if (!bets || bets.length === 0) { vazio.classList.remove('hidden'); return; }
    vazio.classList.add('hidden');
    bets.forEach((b) => {
      const div = document.createElement('div');
      div.className = 'bg-slate-800/40 border border-slate-700 rounded-xl p-3 flex items-center justify-between';
      const venceu = b.result === 'won';
      div.innerHTML = `
        <div>
          <div class="text-sm font-semibold text-slate-100">${escapeHtml(b.game_type)}</div>
          <div class="text-xs text-slate-400">${new Date(b.created_at).toLocaleString('pt-BR')}</div>
        </div>
        <div class="text-right">
          <div class="text-sm font-bold ${venceu ? 'text-emerald-400' : 'text-slate-100'}">${venceu ? '+' : '–'}${moeda(venceu ? b.payout : b.stake)}</div>
          <div class="text-xs text-slate-500">${venceu ? 'Ganhou' : 'Perdeu'}</div>
        </div>
      `;
      el.appendChild(div);
    });
  } catch (_) {}
}

async function carregarTransacoes() {
  if (!token) return;
  try {
    const { transactions } = await fetchApi('/api/wallet/transactions', { limit: 8 });
    const el = $('#listaTransacoes');
    el.innerHTML = '';
    if (!transactions || transactions.length === 0) {
      el.innerHTML = '<div class="text-xs text-slate-500 text-center py-4">Sem movimentos.</div>';
      return;
    }
    transactions.forEach((t) => {
      const div = document.createElement('div');
      div.className = 'bg-slate-800 border border-slate-700 rounded-lg p-2.5 flex items-center justify-between';
      const entrou = t.type === 'deposit' || t.type === 'win';
      div.innerHTML = `
        <div class="flex items-center gap-2">
          <div class="w-6 h-6 rounded ${entrou ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'} flex items-center justify-center text-[10px]">
            ${entrou ? '+' : '–'}
          </div>
          <div>
            <div class="text-xs font-semibold text-slate-200">${escapeHtml(t.description || t.type)}</div>
            <div class="text-[10px] text-slate-500">${new Date(t.created_at).toLocaleString('pt-BR')}</div>
          </div>
        </div>
        <div class="text-right">
          <div class="text-xs font-bold ${entrou ? 'text-emerald-400' : 'text-slate-100'}">${entrou ? '+' : '–'}${moeda(t.amount)}</div>
        </div>
      `;
      el.appendChild(div);
    });
  } catch (_) {}
}

async function carregarPerfil() {
  if (!token) return;
  try {
    const { user } = await fetchApi('/api/profile');
    $('#nomePerfil').textContent = user.username;
    $('#emailPerfil').textContent = user.email;
    $('#perfilEmail').value = user.email;
    $('#perfilUser').value = user.username;
  } catch (_) {}
}

/* ---------- Deposito / saque (teclado numerico) ---------- */
async function depositar() {
  const el = $('#valorDeposito');
  const valor = parsearMoeda(el.value);
  if (!valor || valor <= 0) return toast('Informe um valor valido.', 'erro');
  try {
    const res = await fetchApi('/api/wallet/deposit', { method: 'POST', body: { amount: valor } });
    toast(`Deposito de ${moeda(res.amount)} realizado.`);
    el.value = '';
    carregarSaldo();
    carregarTransacoes();
  } catch (err) { toast(err.message, 'erro'); }
}

async function sacar() {
  const el = $('#valorDeposito');
  const valor = parsearMoeda(el.value);
  if (!valor || valor <= 0) return toast('Informe um valor valido.', 'erro');
  try {
    const res = await fetchApi('/api/wallet/withdraw', { method: 'POST', body: { amount: valor } });
    toast(`Saque de ${moeda(res.amount)} realizado.`);
    el.value = '';
    carregarSaldo();
    carregarTransacoes();
  } catch (err) { toast(err.message.includes('insuficiente') ? 'Saldo insuficiente.' : err.message, 'erro'); }
}

function parsearMoeda(s) {
  return parseFloat(String(s || '').replace('.', '').replace(',', '.'));
}

/* ---------- Formulario perfil ---------- */
async function atualizarPerfil(ev) {
  ev.preventDefault();
  try {
    await fetchApi('/api/profile', { method: 'PUT', body: { email: $('#perfilEmail').value, username: $('#perfilUser').value } });
    toast('Perfil atualizado.');
    carregarPerfil();
  } catch (err) { toast(err.message, 'erro'); }
}

/* ---------- Roteamento ---------- */
function rotaAtual() { return location.hash.replace(/^#/, '') || '/'; }

async function navegar(path) {
  location.hash = path;
  await renderPage(path);
}

async function renderPage(path) {
  // Fecha menu mobile
  $('#menuMobile').classList.add('-translate-x-full');
  $('#overlayMenu').classList.add('hidden');
  document.body.classList.remove('menu-aberto');

  // Esconde todas as paginas
  $$('.page').forEach((p) => p.classList.remove('visible'));
  $$('#bottomNav .bottom-item').forEach((i) => i.classList.remove('active'));

  // Login sempre acessivel; demais exigem token
  const publica = ['/login', '/'];
  if (!token && !publica.includes(path)) { navegar('/login'); return; }

  const id = {
    '/': 'page-home', '/jogos': 'page-home',
    '/carteira': 'page-carteira',
    '/apostas': 'page-apostas',
    '/perfil': 'page-perfil',
    '/login': 'page-login',
  }[path];
  const pg = $(`#${id}`);
  if (pg) pg.classList.add('visible');

  // Marca item ativo do bottom nav
  const item = $$('#bottomNav .bottom-item').find((i) => i.dataset.route === path.replace(/\/$/, '') || i.dataset.route === path);
  if (item) item.classList.add('active');

  // Carrega dados da pagina
  if (path === '/' || path === '/jogos') { carregarSaldo($('#saldoHome')); carregarJogos(); }
  if (path === '/carteira') { carregarSaldo($('#saldoCarteira')); carregarTransacoes(); }
  if (path === '/apostas') { carregarApostas(); }
  if (path === '/perfil') { carregarSaldo($('#saldoPerfil')); carregarPerfil(); }

  // Saldo no header/menu sempre que houver sessao
  if (token) carregarSaldo();
}

function mostrarLogin() {
  $$('.page').forEach((p) => p.classList.remove('visible'));
  $('#page-login').classList.add('visible');
}

/* ---------- Lazy loading de imagens ---------- */
function observarLazy() {
  if (!('IntersectionObserver' in window)) {
    $$('img.lazy, .lazy[data-src]').forEach((el) => {
      const src = el.dataset.src;
      if (src) { el.style.backgroundImage = `url(${src})`; el.classList.add('loaded'); }
    });
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        const el = entry.target;
        const src = el.dataset.src;
        if (src) {
          const img = new Image();
          img.onload = () => {
            if (el.tagName === 'IMG') el.src = src;
            else el.style.backgroundImage = `url(${src})`;
            el.classList.add('loaded');
          };
          img.src = src;
        }
        io.unobserve(el);
      }
    });
  }, { rootMargin: '100px' });
  $$('.lazy[data-src]').forEach((el) => io.observe(el));
}

/* ---------- Toque / gestos (swipe nos cards de jogo) ---------- */
function adicionarGestoCard(card) {
  let startX = 0, startY = 0, id = null;
  card.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    startX = t.clientX; startY = t.clientY;
    id = e.changedTouches[0].identifier;
    card.style.transition = 'none';
  }, { passive: true });
  card.addEventListener('touchend', (e) => {
    const t = e.changedTouches.find((tc) => tc.identifier === id);
    if (!t) return;
    const dx = t.clientX - startX, dy = t.clientY - startY;
    card.style.transition = '';
    // Toque curto (nao swipe): ja trata o click. Se deslizou mais que 20px, eh gesto.
    if (Math.abs(dx) > 20 || Math.abs(dy) > 20) {
      // feedback visual de swipe
      card.style.transform = `translate(${dx * 0.3}px, ${dy * 0.3}px)`;
      setTimeout(() => { card.style.transform = ''; }, 200);
    }
  }, { passive: true });
  card.addEventListener('touchmove', (e) => {
    // evita scroll acidental enquanto brinca com o card (sem bloquear a pagina inteira)
  }, { passive: true });
}

/* ---------- Inicializacao ---------- */
document.addEventListener('DOMContentLoaded', () => {
  token = sessionStorage.getItem(TOKEN_KEY) || null;
  registrarSW();

  // Botoes globais
  $('#btnEntrarHeader')?.addEventListener('click', () => { token ? logout() : navegar('/login'); });
  $('#btnLogin')?.addEventListener('click', (e) => { e.preventDefault(); login(); });
  $('#btnMenuMobile')?.addEventListener('click', () => {
    const m = $('#menuMobile'); const o = $('#overlayMenu');
    const aberto = !m.classList.contains('-translate-x-full');
    m.classList.toggle('-translate-x-full');
    o.classList.toggle('hidden');
    document.body.classList.toggle('menu-aberto', !aberto);
    if (aberto) carregarSaldo($('#saldoMenu'));
  });
  $('#overlayMenu')?.addEventListener('click', () => {
    $('#menuMobile').classList.add('-translate-x-full');
    $('#overlayMenu').classList.add('hidden');
    document.body.classList.remove('menu-aberto');
  });
  $('#btnSairMenu')?.addEventListener('click', (e) => { e.preventDefault(); logout(); });

  // Deposito / saque na carteira
  $('#btnDepositar')?.addEventListener('click', depositar);
  $('#btnDepositoRapido')?.addEventListener('click', (e) => { e.preventDefault(); navegar('/carteira'); });
  $('#btnSaque')?.addEventListener('click', sacar);
  // Botao de saque dinamico (criado no DOM se necessario)
  document.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'btnSaque') sacar();
  });

  // Jogar rapido (CTA + header)
  $('#btnJogarRapido')?.addEventListener('click', jogarSelecionado);
  $('#btnCtaDepositar')?.addEventListener('click', () => navegar('/carteira'));

  // Formulario perfil
  $('#formPerfil')?.addEventListener('submit', atualizarPerfil);

  // Mascara simples: aceita apenas numeros e uma virgula nos campos de valor
  $$('input[inputmode="numeric"]').forEach((el) => {
    el.addEventListener('input', (e) => {
      let v = e.target.value.replace(/[^0-9,]/g, '');
      const partes = v.split(',');
      if (partes.length > 2) v = partes[0] + ',' + partes.slice(1).join('');
      if (partes[1] && partes[1].length > 2) partes[1] = partes[1].slice(0, 2);
      e.target.value = v;
    });
  });

  // Roteamento
  window.addEventListener('hashchange', () => renderPage(rotaAtual()));
  renderPage(rotaAtual());
});
