/* ============================================================================
   Orbia Casino v8 — Intense HD Canvas 3x3 Welcome Slot (BEFORE login/register)
   Continuous reel-strip physics · LED bezel · Laser payline · Gold sparks
   ============================================================================ */
(function () {
  'use strict';

  const UNLOCK_KEY = 'orbia_welcome_unlocked';

  const SYM_KEYS = ['tiger', 'ingot', 'coin', 'ruby', 'jade'];

  const ROUNDS = [
    {
      grid: ['coin', 'jade', 'ruby', 'ingot', 'ingot', 'ingot', 'tiger', 'coin', 'jade'],
      winRow: 1,
      prizeTitle: '+20 CRÉDITOS BÔNUS DESBLOQUEADOS!',
      prizeSub: 'R$ 20,00 grátis liberados na hora · Entre em 1 clique e comece a jogar!',
      multLabel: '10× WILD',
      unlocks: true,
    },
    {
      grid: ['ruby', 'coin', 'jade', 'tiger', 'tiger', 'tiger', 'ingot', 'ruby', 'coin'],
      winRow: 1,
      prizeTitle: 'MEGA GIRO DO TIGRE! 2× NA 1ª RECARGA',
      prizeSub: 'Coloque 10 e receba 20 · ou 50 e receba 150 Créditos na hora',
      multLabel: '25× MEGA',
      unlocks: true,
    },
    {
      grid: ['coin', 'coin', 'coin', 'jade', 'tiger', 'ruby', 'ingot', 'jade', 'ingot'],
      winRow: 0,
      prizeTitle: 'VITÓRIA IMPERIAL! +20 CRÉDITOS GARANTIDOS',
      prizeSub: 'Clique abaixo para entrar sem burocracia e usar seus créditos agora',
      multLabel: '15× OURO',
      unlocks: true,
    },
  ];

  // ── High-craft Canvas symbol painters (rich metallic/gemstone shading) ──────
  function drawSymbol(ctx, key, cx, cy, size, glow = 0) {
    const r = size * 0.37;
    ctx.save();
    ctx.translate(cx, cy);

    if (glow > 0) {
      const aura = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.45);
      aura.addColorStop(0, `rgba(255, 215, 80, ${0.42 * glow})`);
      aura.addColorStop(1, 'rgba(255, 215, 80, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2);
      ctx.fill();
    }

    if (key === 'tiger') {
      // Ears
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      [[-1, 1], [1, 1]].forEach(([sx]) => {
        ctx.beginPath();
        ctx.moveTo(sx * r * 0.72, -r * 0.36);
        ctx.lineTo(sx * r * 0.44, -r * 1.02);
        ctx.lineTo(sx * r * 0.16, -r * 0.68);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });

      // Head gradient
      const g = ctx.createRadialGradient(-r * 0.2, -r * 0.3, r * 0.1, 0, 0, r);
      g.addColorStop(0, '#fff3b0');
      g.addColorStop(0.45, '#f59e0b');
      g.addColorStop(1, '#9a3412');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, r * 0.05, r * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#fde68a';
      ctx.stroke();

      // Crown mark (Wang)
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = Math.max(2, r * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.26, -r * 0.38);
      ctx.lineTo(r * 0.26, -r * 0.38);
      ctx.moveTo(-r * 0.2, -r * 0.2);
      ctx.lineTo(r * 0.2, -r * 0.2);
      ctx.moveTo(0, -r * 0.52);
      ctx.lineTo(0, -r * 0.12);
      ctx.stroke();

      // Eyes
      ctx.fillStyle = '#1c0d04';
      ctx.beginPath();
      ctx.arc(-r * 0.3, -r * 0.02, r * 0.12, 0, Math.PI * 2);
      ctx.arc(r * 0.3, -r * 0.02, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(-r * 0.27, -r * 0.06, r * 0.045, 0, Math.PI * 2);
      ctx.arc(r * 0.33, -r * 0.06, r * 0.045, 0, Math.PI * 2);
      ctx.fill();

      // Nose & smile
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(-r * 0.12, r * 0.18);
      ctx.lineTo(r * 0.12, r * 0.18);
      ctx.lineTo(0, r * 0.32);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = Math.max(1.8, r * 0.08);
      ctx.beginPath();
      ctx.arc(0, r * 0.32, r * 0.24, 0.2, Math.PI - 0.2);
      ctx.stroke();

      // WILD ribbon
      ctx.fillStyle = '#b91c1c';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.5;
      const rw = r * 1.15;
      const rh = r * 0.36;
      ctx.beginPath();
      ctx.roundRect(-rw / 2, r * 0.56, rw, rh, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef9c3';
      ctx.font = `900 ${Math.max(8, Math.round(r * 0.27))}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('WILD', 0, r * 0.56 + rh / 2 + 0.5);
    } else if (key === 'ingot') {
      const g = ctx.createLinearGradient(0, -r * 0.8, 0, r * 0.8);
      g.addColorStop(0, '#fef9c3');
      g.addColorStop(0.5, '#f5b82e');
      g.addColorStop(1, '#92400e');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, r * 0.12);
      ctx.quadraticCurveTo(-r * 0.55, -r * 0.65, 0, -r * 0.65);
      ctx.quadraticCurveTo(r * 0.55, -r * 0.65, r * 0.95, r * 0.12);
      ctx.lineTo(r * 0.68, r * 0.62);
      ctx.quadraticCurveTo(0, r * 0.82, -r * 0.68, r * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.18, r * 0.55, r * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (key === 'coin') {
      const g = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r);
      g.addColorStop(0, '#fefce8');
      g.addColorStop(0.55, '#f5b82e');
      g.addColorStop(1, '#92400e');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(120, 53, 15, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.64, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#451a03';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-r * 0.26, -r * 0.26, r * 0.52, r * 0.52, 3);
      ctx.fill();
      ctx.stroke();
    } else if (key === 'ruby') {
      const g = ctx.createLinearGradient(-r, -r, r, r);
      g.addColorStop(0, '#fecdd3');
      g.addColorStop(0.45, '#ef4444');
      g.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.9);
      ctx.lineTo(r * 0.88, -r * 0.28);
      ctx.lineTo(r * 0.52, r * 0.82);
      ctx.lineTo(-r * 0.52, r * 0.82);
      ctx.lineTo(-r * 0.88, -r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.65);
      ctx.lineTo(r * 0.48, -r * 0.2);
      ctx.lineTo(0, r * 0.52);
      ctx.lineTo(-r * 0.48, -r * 0.2);
      ctx.closePath();
      ctx.fill();
    } else {
      // jade / emerald
      const g = ctx.createLinearGradient(-r, -r, r, r);
      g.addColorStop(0, '#d1fae5');
      g.addColorStop(0.5, '#10b981');
      g.addColorStop(1, '#064e3b');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.95);
      ctx.lineTo(r * 0.78, 0);
      ctx.lineTo(0, r * 0.95);
      ctx.lineTo(-r * 0.78, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.26)';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.65);
      ctx.lineTo(r * 0.42, 0);
      ctx.lineTo(0, r * 0.65);
      ctx.lineTo(-r * 0.42, 0);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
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
      <div class="star-border wslot-frame" id="wsCabinet">
        <div class="wslot-inner">
          <div class="wslot-head">
            <div class="flex items-center gap-2">
              <span class="badge badge-gold">🔥 Giro Turbo de Boas-Vindas</span>
              <span class="wslot-rate">1 Crédito = R$ 1,00</span>
            </div>
            <span class="wslot-spins mono" id="wsSpinsLbl">${spinsLeft} giros grátis</span>
          </div>

          <div class="wslot-reels wslot-canvas-wrap" id="wsReels">
            <canvas id="wsCanvas" aria-label="Slot interativo de boas-vindas"></canvas>
            <div class="wslot-win-badge hidden" id="wsWinBadge"></div>
          </div>

          <div class="wslot-result ${unlocked ? 'unlocked' : ''}" id="wsResult">
            ${unlocked
              ? `<strong>🎁 +20 Créditos Bônus desbloqueados!</strong>
                 <span>Entre em 1 clique para liberar R$ 20,00 na sua carteira agora.</span>`
              : `<strong>Teste grátis com adrenalina real!</strong>
                 <span>Gire agora e desbloqueie +20 Créditos bônus na hora.</span>`}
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

    const cabinet = container.querySelector('#wsCabinet');
    const canvas = container.querySelector('#wsCanvas');
    const winBadge = container.querySelector('#wsWinBadge');
    const resultEl = container.querySelector('#wsResult');
    const spinsLbl = container.querySelector('#wsSpinsLbl');
    const demoBtn = container.querySelector('#wsDemoBtn');
    const ctx = canvas.getContext('2d');

    // Reel strips (continuous vertical scroll)
    const STRIP_LEN = 18;
    const reels = [0, 1, 2].map((col) => {
      const strip = Array.from({ length: STRIP_LEN }, (_, idx) => SYM_KEYS[(idx + col * 2) % SYM_KEYS.length]);
      // Initial visible grid
      const init = ['tiger', 'ingot', 'coin', 'ruby', 'tiger', 'jade', 'coin', 'ruby', 'ingot'];
      strip[0] = init[col];
      strip[1] = init[3 + col];
      strip[2] = init[6 + col];
      return {
        strip,
        offset: 0,      // in symbol rows
        speed: 0,       // rows/sec
        state: 'idle',  // idle | spinning | stopping
        stopStart: 0,
        stopFrom: 0,
        stopTo: 0,
        stopDur: 520,
      };
    });

    const sparks = [];
    let winRow = -1;
    let winPulse = 0;
    let raf = 0;
    let lastTs = 0;

    function spawnSparks(w, h, row) {
      const cy = ((row + 0.5) / 3) * h;
      for (let i = 0; i < 42; i++) {
        const angle = (Math.random() - 0.5) * Math.PI * 1.4;
        const speed = 90 + Math.random() * 240;
        sparks.push({
          x: (0.12 + Math.random() * 0.76) * w,
          y: cy + (Math.random() - 0.5) * 18,
          vx: Math.cos(angle) * speed * (Math.random() < 0.5 ? 1 : -1),
          vy: -Math.abs(Math.sin(angle) * speed) - 40,
          life: 1,
          size: 2 + Math.random() * 3.5,
          color: i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? '#f5b82e' : '#34d399',
        });
      }
    }

    function resizeCanvas() {
      const wrap = canvas.parentElement;
      if (!wrap) return;
      const w = Math.max(260, wrap.clientWidth - 20);
      const h = Math.round(w * 0.68);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
    }

    function drawFrame(now) {
      if (!document.body.contains(canvas)) {
        cancelAnimationFrame(raf);
        return;
      }
      const dt = lastTs ? Math.min(0.05, (now - lastTs) / 1000) : 1 / 60;
      lastTs = now;
      resizeCanvas();

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.save();
      ctx.scale(dpr, dpr);

      // Update reel physics
      for (let col = 0; col < 3; col++) {
        const r = reels[col];
        if (r.state === 'spinning') {
          r.offset = (r.offset + r.speed * dt) % STRIP_LEN;
        } else if (r.state === 'stopping') {
          const t = Math.min(1, (now - r.stopStart) / r.stopDur);
          // BackOut elastic overshoot on landing
          const c1 = 1.7;
          const c3 = c1 + 1;
          const eased = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
          r.offset = r.stopFrom + (r.stopTo - r.stopFrom) * eased;
          if (t >= 1) {
            r.offset = ((r.stopTo % STRIP_LEN) + STRIP_LEN) % STRIP_LEN;
            r.state = 'idle';
            r.speed = 0;
            window.OrbiaSound?.tick();
          }
        }
      }

      // Background cabinet inner stage
      ctx.clearRect(0, 0, w, h);
      const pad = 12;
      const innerW = w - pad * 2;
      const innerH = h - pad * 2;
      const colW = innerW / 3;
      const rowH = innerH / 3;

      // Perimeter LED frame
      ctx.fillStyle = '#070a12';
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, 14);
      ctx.fill();

      const ledCount = 18;
      const fast = spinning || winRow >= 0;
      const phase = Math.floor(now / (fast ? 95 : 280));
      for (let i = 0; i < ledCount; i++) {
        const t = i / ledCount;
        let lx, ly;
        if (t < 0.25) {
          lx = (t / 0.25) * (w - 14) + 7;
          ly = 6;
        } else if (t < 0.5) {
          lx = w - 6;
          ly = ((t - 0.25) / 0.25) * (h - 14) + 7;
        } else if (t < 0.75) {
          lx = w - 7 - ((t - 0.5) / 0.25) * (w - 14);
          ly = h - 6;
        } else {
          lx = 6;
          ly = h - 7 - ((t - 0.75) / 0.25) * (h - 14);
        }
        const lit = (i + phase) % 2 === 0;
        ctx.fillStyle = lit ? (i % 3 === 0 ? '#34d399' : '#fde047') : 'rgba(245, 184, 46, 0.2)';
        ctx.beginPath();
        ctx.arc(lx, ly, lit ? 2.8 : 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Clip reel viewport
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pad, pad, innerW, innerH, 10);
      ctx.clip();

      // Subtle vertical reel lanes
      for (let col = 0; col < 3; col++) {
        const x = pad + col * colW;
        const laneGrad = ctx.createLinearGradient(0, pad, 0, pad + innerH);
        laneGrad.addColorStop(0, '#090d18');
        laneGrad.addColorStop(0.5, '#151c30');
        laneGrad.addColorStop(1, '#090d18');
        ctx.fillStyle = laneGrad;
        ctx.fillRect(x + 2, pad, colW - 4, innerH);

        const r = reels[col];
        const baseIdx = Math.floor(r.offset);
        const frac = r.offset - baseIdx;
        const isFast = r.state === 'spinning';

        for (let row = -1; row <= 3; row++) {
          const idx = (((baseIdx + row) % STRIP_LEN) + STRIP_LEN) % STRIP_LEN;
          const symKey = r.strip[idx];
          const cx = x + colW / 2;
          const cy = pad + (row + 0.5 - frac) * rowH;
          const isWinCell = winRow >= 0 && r.state === 'idle' && row === winRow;

          if (isWinCell) {
            const pulse = 0.65 + 0.35 * Math.sin(now * 0.01);
            const cellGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, colW * 0.55);
            cellGrad.addColorStop(0, `rgba(245, 184, 46, ${0.42 * pulse})`);
            cellGrad.addColorStop(1, 'rgba(245, 184, 46, 0.05)');
            ctx.fillStyle = cellGrad;
            ctx.fillRect(x + 4, pad + row * rowH + 3, colW - 8, rowH - 6);
            ctx.strokeStyle = `rgba(253, 224, 71, ${0.85 * pulse})`;
            ctx.lineWidth = 2;
            ctx.strokeRect(x + 4, pad + row * rowH + 3, colW - 8, rowH - 6);
          }

          if (isFast) {
            ctx.save();
            ctx.globalAlpha = 0.82;
            ctx.translate(cx, cy);
            ctx.scale(0.95, 1.14);
            drawSymbol(ctx, symKey, 0, 0, Math.min(colW, rowH) * 0.82, 0);
            ctx.restore();
          } else {
            const pulseScale = isWinCell ? 1 + 0.07 * Math.sin(now * 0.012) : 1;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(pulseScale, pulseScale);
            drawSymbol(ctx, symKey, 0, 0, Math.min(colW, rowH) * 0.82, isWinCell ? 1 : 0.15);
            ctx.restore();
          }
        }

        // Column divider
        if (col < 2) {
          ctx.strokeStyle = 'rgba(245, 184, 46, 0.24)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + colW, pad);
          ctx.lineTo(x + colW, pad + innerH);
          ctx.stroke();
        }
      }

      // Top & bottom cylindrical reel shadow
      const shadeTop = ctx.createLinearGradient(0, pad, 0, pad + 26);
      shadeTop.addColorStop(0, 'rgba(3, 5, 10, 0.85)');
      shadeTop.addColorStop(1, 'rgba(3, 5, 10, 0)');
      ctx.fillStyle = shadeTop;
      ctx.fillRect(pad, pad, innerW, 26);

      const shadeBot = ctx.createLinearGradient(0, pad + innerH - 26, 0, pad + innerH);
      shadeBot.addColorStop(0, 'rgba(3, 5, 10, 0)');
      shadeBot.addColorStop(1, 'rgba(3, 5, 10, 0.85)');
      ctx.fillStyle = shadeBot;
      ctx.fillRect(pad, pad + innerH - 26, innerW, 26);

      // Laser payline beam on win
      if (winRow >= 0) {
        winPulse += dt * 4;
        const py = pad + (winRow + 0.5) * rowH;
        const beamGrad = ctx.createLinearGradient(pad, py, pad + innerW, py);
        beamGrad.addColorStop(0, 'rgba(245, 184, 46, 0)');
        beamGrad.addColorStop(0.2, '#fde047');
        beamGrad.addColorStop(0.5, '#ffffff');
        beamGrad.addColorStop(0.8, '#fde047');
        beamGrad.addColorStop(1, 'rgba(245, 184, 46, 0)');
        ctx.strokeStyle = beamGrad;
        ctx.lineWidth = 4;
        ctx.shadowColor = '#f5b82e';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.moveTo(pad, py);
        ctx.lineTo(pad + innerW, py);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Gold particle sparks inside Canvas
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 420 * dt;
        s.life -= dt * 1.15;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      ctx.restore();

      raf = requestAnimationFrame(drawFrame);
    }

    raf = requestAnimationFrame(drawFrame);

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
      winRow = -1;
      winBadge?.classList.add('hidden');
      cabinet?.classList.remove('wslot-shake');

      const round = ROUNDS[roundIdx % ROUNDS.length];
      roundIdx += 1;
      if (spinsLeft > 0) spinsLeft -= 1;

      window.OrbiaSound?.spin();

      const spinBtn = container.querySelector('#wsSpinBtn');
      if (spinBtn) {
        spinBtn.disabled = true;
        spinBtn.textContent = 'Girando em alta rotação...';
      }

      // Start all 3 reels at high speed
      reels.forEach((r, col) => {
        r.state = 'spinning';
        r.speed = 20 + col * 3;
      });

      // Staggered reel stops (col 0 -> 1 -> 2) with exact target symbols placed ahead on the strip
      for (let col = 0; col < 3; col++) {
        await new Promise((res) => setTimeout(res, 560 + col * 340));
        const r = reels[col];
        const cur = Math.floor(r.offset);
        const landAt = (cur + 5) % STRIP_LEN;
        r.strip[landAt] = round.grid[col];
        r.strip[(landAt + 1) % STRIP_LEN] = round.grid[3 + col];
        r.strip[(landAt + 2) % STRIP_LEN] = round.grid[6 + col];
        r.stopFrom = r.offset;
        r.stopTo = cur + 5;
        r.stopStart = performance.now();
        r.stopDur = 460;
        r.state = 'stopping';
      }

      await new Promise((res) => setTimeout(res, 490));

      winRow = round.winRow;
      resizeCanvas();
      spawnSparks(canvas.width / Math.min(window.devicePixelRatio || 1, 2), canvas.height / Math.min(window.devicePixelRatio || 1, 2), winRow);
      cabinet?.classList.add('wslot-shake');

      if (winBadge) {
        winBadge.textContent = `🔥 ${round.multLabel}`;
        winBadge.classList.remove('hidden');
      }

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
