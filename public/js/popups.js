/* ============================================================================
   Orbia Casino v7 — Non-Blocking High-Conversion Popups & Live Trust Ticker
   Exposes: window.OrbiaPopups = {
     init({ getState, onQuickJoin, onOpenDeposit, onNavigateSlot }),
     showOfferPopup(opts),
     destroy()
   }
   ============================================================================ */
(function () {
  'use strict';

  const OFFER_SHOWN_KEY = 'orbia_offer_popup_shown';

  const GAME_NAMES = {
    'house-of-ra': 'House of Ra',
    'olympus-thunder': 'Olympus Thunder',
    'dragon-tiger-imperial': 'Dragon Tiger Imperial',
    'aztec-sun-temple': 'Aztec Sun Temple',
    'neon-cyber-reels': 'Neon Cyber Reels',
    'fortune-panda-gold': 'Fortune Panda Gold',
    'wild-west-bounty': 'Wild West Bounty',
    'mystic-ocean-depths': 'Mystic Ocean Depths',
    'joker-royal-crown': 'Joker Royal Crown',
    'pharaoh-gold-rush': 'Pharaoh Gold Rush',
    'sakura-blossom-fortune': 'Sakura Blossom Fortune',
    'emerald-leprechaun': 'Emerald Leprechaun',
  };

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatAmount(val, currency) {
    const n = Number(val || 0);
    const formatted = n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (currency === 'EUR') return `€ ${formatted}`;
    if (currency === 'USD') return `$ ${formatted}`;
    return `R$ ${formatted}`;
  }

  function formatGameName(slug) {
    return GAME_NAMES[slug] || String(slug || 'Slot').replace(/-/g, ' ');
  }

  function injectFallbackStyles() {
    if (document.getElementById('orbia-popups-base-css')) return;
    const style = document.createElement('style');
    style.id = 'orbia-popups-base-css';
    style.textContent = `
      .trust-toast-float{position:fixed;left:18px;bottom:18px;z-index:920;max-width:340px;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:14px;background:rgba(10,15,28,.92);backdrop-filter:blur(12px);border:1px solid rgba(245,184,46,.32);box-shadow:0 14px 36px rgba(0,0,0,.55);color:#f8fafc;cursor:pointer;transform:translateY(16px);opacity:0;pointer-events:none;transition:transform .32s cubic-bezier(.22,1,.36,1),opacity .28s ease}
      .trust-toast-float.is-visible{transform:translateY(0);opacity:1;pointer-events:auto}
      .trust-toast-float__icon{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:linear-gradient(135deg,rgba(245,184,46,.22),rgba(16,185,129,.22));border:1px solid rgba(245,184,46,.35);font-size:17px;flex-shrink:0}
      .trust-toast-float__body{flex:1;min-width:0;font-size:12px;line-height:1.35}
      .trust-toast-float__body strong{color:#fde047}
      .trust-toast-float__meta{display:block;font-size:11px;color:#34d399;font-weight:600;margin-top:2px}
      .trust-toast-float__close{background:none;border:0;color:#94a3b8;cursor:pointer;font-size:15px;line-height:1;padding:4px}
      .trust-toast-float__close:hover{color:#fff}
      .popup-offer-backdrop{position:fixed;inset:0;z-index:960;background:rgba(3,7,18,.72);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:18px;opacity:0;transition:opacity .25s ease}
      .popup-offer-backdrop.is-open{opacity:1}
      .popup-offer-card{position:relative;width:100%;max-width:420px;border-radius:20px;overflow:hidden;background:linear-gradient(165deg,#0f172a,#070b14);border:1px solid rgba(245,184,46,.45);box-shadow:0 28px 64px rgba(0,0,0,.78),0 0 40px rgba(245,184,46,.16);color:#f8fafc}
      .popup-offer-hero{position:relative;height:156px;overflow:hidden}
      .popup-offer-hero img{width:100%;height:100%;object-fit:cover;object-position:center 22%;display:block}
      .popup-offer-hero::after{content:'';position:absolute;inset:0;background:linear-gradient(to top,#0b1120 8%,rgba(11,17,32,.25) 70%,transparent)}
      .popup-offer-close{position:absolute;top:10px;right:10px;z-index:3;width:30px;height:30px;border-radius:50%;border:1px solid rgba(255,255,255,.22);background:rgba(15,23,42,.75);color:#e2e8f0;cursor:pointer;font-size:16px;display:grid;place-items:center}
      .popup-offer-close:hover{background:rgba(245,184,46,.25);color:#fff}
      .popup-offer-body{padding:18px 22px 22px;text-align:center}
      .popup-offer-pill{display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;background:rgba(16,185,129,.18);color:#34d399;border:1px solid rgba(16,185,129,.4);margin-bottom:10px}
      .popup-offer-title{margin:0 0 6px;font-size:21px;font-weight:800;color:#fef3c7;line-height:1.2}
      .popup-offer-desc{margin:0 0 16px;font-size:13.5px;color:#cbd5e1;line-height:1.45}
      .popup-offer-cta{width:100%;padding:13px 16px;border-radius:12px;border:0;font-size:14.5px;font-weight:800;cursor:pointer;background:linear-gradient(135deg,#fde047,#f59e0b);color:#1c1002;box-shadow:0 10px 26px rgba(245,184,46,.35);transition:transform .15s ease,filter .15s ease}
      .popup-offer-cta:hover{transform:translateY(-1px);filter:brightness(1.06)}
      .popup-offer-skip{margin-top:10px;background:none;border:0;color:#94a3b8;font-size:12px;cursor:pointer;text-decoration:underline}
      @media(max-width:640px){.trust-toast-float{left:12px;right:12px;bottom:74px;max-width:none}}
    `;
    document.head.appendChild(style);
  }

  let cfg = {};
  let toastEl = null;
  let backdropEl = null;
  let feedItems = [];
  let feedIndex = 0;
  let feedPollTimer = null;
  let tickerTimer = null;
  let hideToastTimer = null;
  let offerTimer = null;
  let tickerDismissed = false;

  async function fetchRealFeed() {
    try {
      const res = await fetch('/api/games/feed?limit=8', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      const rows = Array.isArray(data?.feed) ? data.feed : [];
      // Strictly real wins only
      feedItems = rows.filter((r) => r && r.result === 'win' && Number(r.payout) > 0);
      if (feedIndex >= feedItems.length) feedIndex = 0;
    } catch (_) {
      // Silent fail — never invent mock feed items
    }
  }

  function hideToast() {
    if (toastEl) toastEl.classList.remove('is-visible');
  }

  function showNextTrustToast() {
    if (tickerDismissed || !feedItems.length || !toastEl) return;
    const item = feedItems[feedIndex % feedItems.length];
    feedIndex += 1;

    const amountStr = formatAmount(item.payout, item.currency);
    const gameName = formatGameName(item.gameType);
    const multStr = Number(item.multiplier || 0) > 0 ? ` · ${Number(item.multiplier).toFixed(2)}×` : '';

    toastEl.dataset.slug = item.gameType || 'house-of-ra';
    toastEl.innerHTML = `
      <div class="trust-toast-float__icon" aria-hidden="true">🏆</div>
      <div class="trust-toast-float__body">
        <strong>${escHtml(item.player || 'Jogador')}</strong> acabou de ganhar <strong>${escHtml(amountStr)}</strong> em ${escHtml(gameName)}
        <span class="trust-toast-float__meta">Vitória real verificada${escHtml(multStr)} · Jogar agora →</span>
      </div>
      <button type="button" class="trust-toast-float__close" aria-label="Fechar aviso">×</button>
    `;

    toastEl.classList.add('is-visible');
    clearTimeout(hideToastTimer);
    hideToastTimer = setTimeout(hideToast, 6200);
  }

  function closeOfferPopup() {
    if (!backdropEl) return;
    backdropEl.classList.remove('is-open');
    setTimeout(() => {
      if (backdropEl && backdropEl.parentNode) {
        backdropEl.parentNode.removeChild(backdropEl);
      }
      backdropEl = null;
    }, 220);
  }

  function showOfferPopup(opts = {}) {
    if (backdropEl) return;
    injectFallbackStyles();

    const isDeposit = opts.mode === 'deposit';
    const title = opts.title || (isDeposit ? 'Turbine sua Banca Hoje!' : 'Bônus Imperial Liberado!');
    const desc =
      opts.desc ||
      (isDeposit
        ? 'Faça um PIX instantâneo e multiplique suas chances nos 12 slots exclusivos.'
        : 'Entre em 1 clique sem preencher formulários e receba +20 Créditos grátis para jogar agora.');
    const ctaText =
      opts.ctaText ||
      (isDeposit ? '⚡ Depositar via PIX Agora' : '⚡ Entrar com 1 Clique e Ganhar +20 Créditos');

    backdropEl = document.createElement('div');
    backdropEl.className = 'popup-offer-backdrop';
    backdropEl.setAttribute('role', 'dialog');
    backdropEl.setAttribute('aria-modal', 'true');
    backdropEl.innerHTML = `
      <div class="popup-offer-card">
        <div class="popup-offer-hero">
          <img src="/img/empress-fortune.jpg" alt="Imperatriz da Fortuna" />
          <button type="button" class="popup-offer-close" aria-label="Fechar">×</button>
        </div>
        <div class="popup-offer-body">
          <span class="popup-offer-pill">✨ Oferta Relâmpago</span>
          <h3 class="popup-offer-title">${escHtml(title)}</h3>
          <p class="popup-offer-desc">${escHtml(desc)}</p>
          <button type="button" class="popup-offer-cta">${escHtml(ctaText)}</button>
          <button type="button" class="popup-offer-skip">Agora não</button>
        </div>
      </div>
    `;

    backdropEl.addEventListener('click', (e) => {
      if (e.target === backdropEl || e.target.closest('.popup-offer-close') || e.target.closest('.popup-offer-skip')) {
        closeOfferPopup();
        return;
      }
      if (e.target.closest('.popup-offer-cta')) {
        window.OrbiaSound?.click();
        closeOfferPopup();
        if (isDeposit && cfg.onOpenDeposit) {
          cfg.onOpenDeposit();
        } else if (cfg.onQuickJoin) {
          cfg.onQuickJoin();
        }
      }
    });

    document.body.appendChild(backdropEl);
    requestAnimationFrame(() => backdropEl && backdropEl.classList.add('is-open'));
  }

  function init(options = {}) {
    destroy();
    cfg = options || {};
    injectFallbackStyles();
    tickerDismissed = false;

    // Create Live Trust Ticker container
    toastEl = document.createElement('div');
    toastEl.className = 'trust-toast-float';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.addEventListener('click', (e) => {
      if (e.target.closest('.trust-toast-float__close')) {
        tickerDismissed = true;
        hideToast();
        return;
      }
      const slug = toastEl.dataset.slug;
      if (slug && cfg.onNavigateSlot) {
        window.OrbiaSound?.click();
        hideToast();
        cfg.onNavigateSlot(slug);
      }
    });
    document.body.appendChild(toastEl);

    fetchRealFeed().then(() => {
      if (feedItems.length) {
        setTimeout(showNextTrustToast, 3500);
      }
    });
    feedPollTimer = setInterval(fetchRealFeed, 45000);
    tickerTimer = setInterval(showNextTrustToast, 14500);

    // 1x per session flash bonus popup after ~12s for non-logged visitors
    if (!sessionStorage.getItem(OFFER_SHOWN_KEY)) {
      offerTimer = setTimeout(() => {
        const st = typeof cfg.getState === 'function' ? cfg.getState() : null;
        if (st && st.user) return;
        if (document.querySelector('.modal-backdrop:not(.hidden)')) return;
        sessionStorage.setItem(OFFER_SHOWN_KEY, '1');
        showOfferPopup({ mode: 'join' });
      }, 12000);
    }
  }

  function destroy() {
    clearInterval(feedPollTimer);
    clearInterval(tickerTimer);
    clearTimeout(hideToastTimer);
    clearTimeout(offerTimer);
    feedPollTimer = null;
    tickerTimer = null;
    hideToastTimer = null;
    offerTimer = null;
    if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
    toastEl = null;
    if (backdropEl && backdropEl.parentNode) backdropEl.parentNode.removeChild(backdropEl);
    backdropEl = null;
  }

  window.OrbiaPopups = { init, showOfferPopup, destroy };
})();
