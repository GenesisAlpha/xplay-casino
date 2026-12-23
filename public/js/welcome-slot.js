/* ============================================================================
   Orbia Casino v4 — Playable 3×3 Welcome Slot (BEFORE login/register)
   Fortune Tiger luxury aesthetic · 3 free spins · Unlocks +10 Créditos Bônus
   ============================================================================ */
(function () {
  'use strict';

  const UNLOCK_KEY = 'orbia_welcome_unlocked';

  // Custom luxury inline SVG symbols (crisp on any DPI, zero font-emoji variance)
  const SYMS = {
    tiger: {
      label: 'Tigre',
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs><radialGradient id="wstg" cx="50%" cy="35%" r="60%"><stop offset="0%" stop-color="#ffe58f"/><stop offset="60%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#9a3412"/></radialGradient></defs>
        <circle cx="32" cy="34" r="22" fill="url(#wstg)" stroke="#fde68a" stroke-width="2"/>
        <polygon points="15,18 22,8 27,20" fill="#f59e0b" stroke="#fde68a" stroke-width="1.5"/>
        <polygon points="49,18 42,8 37,20" fill="#f59e0b" stroke="#fde68a" stroke-width="1.5"/>
        <path d="M26 22 L32 16 L38 22 M32 16 L32 26" stroke="#451a03" stroke-width="2.6" stroke-linecap="round" fill="none"/>
        <circle cx="24" cy="32" r="3.4" fill="#1c0d04"/><circle cx="25" cy="31" r="1.1" fill="#fde68a"/>
        <circle cx="40" cy="32" r="3.4" fill="#1c0d04"/><circle cx="41" cy="31" r="1.1" fill="#fde68a"/>
        <polygon points="29,38 35,38 32,42" fill="#dc2626"/>
        <path d="M25 45 Q32 50 39 45" stroke="#451a03" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      </svg>`,
    },
    ingot: {
      label: 'Lingote',
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs><linearGradient id="wsig" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fef08a"/><stop offset="55%" stop-color="#f5b82e"/><stop offset="100%" stop-color="#b45309"/></linearGradient></defs>
        <path d="M12 36 Q20 18 32 18 Q44 18 52 36 L46 48 Q32 52 18 48 Z" fill="url(#wsig)" stroke="#fef9c3" stroke-width="2"/>
        <ellipse cx="32" cy="28" rx="12" ry="7" fill="#fde047" opacity="0.9"/>
        <path d="M18 39 Q32 45 46 39" stroke="#92400e" stroke-width="2" fill="none" opacity="0.65"/>
      </svg>`,
    },
    coin: {
      label: 'Moeda',
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs><radialGradient id="wscg" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#fef9c3"/><stop offset="55%" stop-color="#f5b82e"/><stop offset="100%" stop-color="#b45309"/></radialGradient></defs>
        <circle cx="32" cy="32" r="22" fill="url(#wscg)" stroke="#fef08a" stroke-width="2.5"/>
        <circle cx="32" cy="32" r="16" fill="none" stroke="#92400e" stroke-width="1.8" opacity="0.55"/>
        <rect x="25" y="25" width="14" height="14" rx="2" fill="#451a03" opacity="0.72" stroke="#fde047" stroke-width="1.8"/>
      </svg>`,
    },
    ruby: {
      label: 'Rubi',
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs><linearGradient id="wsrg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fda4af"/><stop offset="45%" stop-color="#dc2626"/><stop offset="100%" stop-color="#7f1d1d"/></linearGradient></defs>
        <polygon points="32,10 52,24 44,52 20,52 12,24" fill="url(#wsrg)" stroke="#fecaca" stroke-width="2"/>
        <polygon points="32,14 44,24 32,46 20,24" fill="#ef4444" opacity="0.65"/>
        <polygon points="24,18 32,14 36,24" fill="#fff" opacity="0.4"/>
      </svg>`,
    },
    jade: {
      label: 'Esmeralda',
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs><linearGradient id="wsjg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#a7f3d0"/><stop offset="50%" stop-color="#10b981"/><stop offset="100%" stop-color="#065f46"/></linearGradient></defs>
        <polygon points="32,8 50,28 32,56 14,28" fill="url(#wsjg)" stroke="#d1fae5" stroke-width="2"/>
        <polygon points="32,14 42,28 32,48 22,28" fill="#34d399" opacity="0.55"/>
      </svg>`,
    },
  };

  const KEYS = Object.keys(SYMS);

  // Scripted high-conversion welcome rounds (pure promotional demo before registration)
  const ROUNDS = [
    {
      grid: ['coin', 'jade', 'ruby', 'ingot', 'ingot', 'ingot', 'tiger', 'coin', 'jade'],
      winRow: 1,
      prizeTitle: '+20 CRÉDITOS BÔNUS DESBLOQUEADOS!',
      prizeSub: 'R$ 20,00 grátis liberados na hora · Entre em 1 clique e comece a jogar!',
      unlocks: true,
    },
    {
      grid: ['ruby', 'coin', 'jade', 'tiger', 'tiger', 'tiger', 'ingot', 'ruby', 'coin'],
      winRow: 1,
      prizeTitle: 'GIRO DO TIGRE! 2× NA 1ª RECARGA LIBERADO',
      prizeSub: 'Coloque 10 e receba 20 · ou 50 e receba 150 Créditos na hora',
      unlocks: true,
    },
    {
      grid: ['coin', 'coin', 'coin', 'jade', 'tiger', 'ruby', 'ingot', 'jade', 'ingot'],
      winRow: 0,
      prizeTitle: 'VITÓRIA IMPERIAL! +20 CRÉDITOS GARANTIDOS',
      prizeSub: 'Clique abaixo para entrar sem burocracia e usar seus créditos agora',
      unlocks: true,
    },
  ];

  function renderCell(symKey, isWin = false, spinning = false) {
    const s = SYMS[symKey] || SYMS.coin;
    return `<div class="wslot-cell ${isWin ? 'win' : ''} ${spinning ? 'spin' : ''}" data-sym="${symKey}">${s.svg}</div>`;
  }

  function mount(container, { onOpenRegister, onQuickStart, onDemoHouseOfRa } = {}) {
    if (!container) return;

    let spinsLeft = 3;
    let roundIdx = 0;
    let spinning = false;
    let unlocked = localStorage.getItem(UNLOCK_KEY) === '1';
    const claimHandler = () => {
      if (typeof onQuickStart === 'function') return onQuickStart();
      if (typeof onOpenRegister === 'function') return onOpenRegister();
    };

    container.innerHTML = `
      <div class="star-border wslot-frame">
        <div class="wslot-inner">
          <div class="wslot-head">
            <div class="flex items-center gap-2">
              <span class="badge badge-gold">Giro de Boas-Vindas</span>
              <span class="wslot-rate">1 Crédito = R$ 1,00</span>
            </div>
            <span class="wslot-spins mono" id="wsSpinsLbl">${spinsLeft} giros grátis</span>
          </div>

          <div class="wslot-reels" id="wsReels">
            <div class="wslot-grid" id="wsGrid">
              ${['tiger', 'ingot', 'coin', 'ruby', 'tiger', 'jade', 'coin', 'ruby', 'ingot']
                .map((k) => renderCell(k, false, false))
                .join('')}
            </div>
            <div class="wslot-payline hidden" id="wsPayline"></div>
          </div>

          <div class="wslot-result ${unlocked ? 'unlocked' : ''}" id="wsResult">
            ${unlocked
              ? `<strong>🎁 +20 Créditos Bônus já estão esperando por você!</strong>
                 <span>Entre em 1 clique para liberar R$ 20,00 na sua carteira agora.</span>`
              : `<strong>Teste grátis sem cadastro!</strong>
                 <span>Gire agora e desbloqueie R$ 20 em créditos bônus na hora.</span>`}
          </div>

          <div class="wslot-actions">
            ${unlocked
              ? `<button type="button" class="btn btn-emerald btn-lg w-full cta-pulse" id="wsClaimBtn">⚡ Entrar em 1 Clique e Resgatar +20 Créditos</button>`
              : `<button type="button" class="btn btn-gold btn-lg w-full cta-pulse" id="wsSpinBtn">🎰 Girar Grátis Agora</button>`}
            ${unlocked
              ? `<button type="button" class="btn btn-ghost btn-sm w-full" id="wsSpinBtn">Girar novamente (${spinsLeft} restantes)</button>`
              : ''}
            <button type="button" class="wslot-link" id="wsDemoBtn">Ou testar House of Ra em tela cheia →</button>
          </div>
        </div>
      </div>`;

    const gridEl = container.querySelector('#wsGrid');
    const paylineEl = container.querySelector('#wsPayline');
    const resultEl = container.querySelector('#wsResult');
    const spinsLbl = container.querySelector('#wsSpinsLbl');
    const demoBtn = container.querySelector('#wsDemoBtn');

    function bindActions() {
      const sBtn = container.querySelector('#wsSpinBtn');
      const cBtn = container.querySelector('#wsClaimBtn');
      if (sBtn) sBtn.addEventListener('click', runSpin);
      if (cBtn) cBtn.addEventListener('click', claimHandler);
    }

    if (demoBtn) demoBtn.addEventListener('click', () => onDemoHouseOfRa && onDemoHouseOfRa());

    async function runSpin() {
      if (spinning) return;
      spinning = true;
      paylineEl.classList.add('hidden');
      const round = ROUNDS[roundIdx % ROUNDS.length];
      roundIdx += 1;
      if (spinsLeft > 0) spinsLeft -= 1;

      window.OrbiaSound?.spin();

      const cells = Array.from(gridEl.querySelectorAll('.wslot-cell'));
      cells.forEach((c) => {
        c.classList.remove('win');
        c.classList.add('spin');
      });

      const spinBtn = container.querySelector('#wsSpinBtn');
      if (spinBtn) {
        spinBtn.disabled = true;
        spinBtn.textContent = 'Girando...';
      }

      // Brief random reel shuffle with staggered stop by column (0, 1, 2)
      const shuffleTimer = setInterval(() => {
        cells.forEach((c) => {
          if (!c.classList.contains('spin')) return;
          const rk = KEYS[Math.floor(Math.random() * KEYS.length)];
          c.innerHTML = SYMS[rk].svg;
        });
      }, 75);

      for (let col = 0; col < 3; col++) {
        await new Promise((r) => setTimeout(r, 270 + col * 190));
        window.OrbiaSound?.tick();
        for (let row = 0; row < 3; row++) {
          const idx = row * 3 + col;
          const cell = cells[idx];
          if (!cell) continue;
          cell.classList.remove('spin');
          const symKey = round.grid[idx];
          cell.innerHTML = SYMS[symKey].svg;
          cell.dataset.sym = symKey;
        }
      }
      clearInterval(shuffleTimer);

      // Highlight winning payline
      for (let col = 0; col < 3; col++) {
        const c = cells[round.winRow * 3 + col];
        if (c) c.classList.add('win');
      }
      paylineEl.style.top = round.winRow === 0 ? '16.6%' : round.winRow === 2 ? '83.3%' : '50%';
      paylineEl.classList.remove('hidden');

      window.OrbiaSound?.win();
      window.OrbiaFX?.celebrateWin(container.querySelector('.wslot-inner') || document.body);

      if (round.unlocks) {
        unlocked = true;
        localStorage.setItem(UNLOCK_KEY, '1');
      }

      spinsLbl.textContent = spinsLeft > 0 ? `${spinsLeft} giros grátis` : 'Bônus liberado!';
      resultEl.classList.add('unlocked');
      resultEl.innerHTML = `<strong>🎉 ${round.prizeTitle}</strong><span>${round.prizeSub}</span>`;

      const actionsEl = container.querySelector('.wslot-actions');
      actionsEl.innerHTML = `
        <button type="button" class="btn btn-emerald btn-lg w-full cta-pulse" id="wsClaimBtn">⚡ Entrar em 1 Clique e Resgatar +20 Créditos</button>
        ${spinsLeft > 0
          ? `<button type="button" class="btn btn-ghost btn-sm w-full" id="wsSpinBtn">Girar novamente (${spinsLeft} restantes)</button>`
          : `<button type="button" class="btn btn-ghost btn-sm w-full" id="wsSpinBtn">Girar por diversão</button>`}
        <button type="button" class="wslot-link" id="wsDemoBtn">Testar House of Ra em tela cheia →</button>`;

      container.querySelector('#wsDemoBtn')?.addEventListener('click', () => onDemoHouseOfRa && onDemoHouseOfRa());
      bindActions();
      spinning = false;
    }

    bindActions();
  }

  window.OrbiaWelcomeSlot = {
    mount,
    isUnlocked: () => localStorage.getItem(UNLOCK_KEY) === '1',
  };
})();
