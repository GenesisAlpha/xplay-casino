/* ============================================================================
   Orbia Casino — Interactive UI for all 6 Provably Fair Games
   ============================================================================ */
(function () {
  'use strict';

  const SLOT_EMOJI = {
    wild:        { icon: '🐯', label: 'Wild' },
    ingot:       { icon: '🥇', label: 'Lingote' },
    coin:        { icon: '🪙', label: 'Jade' },
    bag:         { icon: '💰', label: 'Ouro' },
    envelope:    { icon: '🧧', label: 'Envelope' },
    orange:      { icon: '🍊', label: 'Fortuna' },
    firecracker: { icon: '🧨', label: 'Fogos' },
  };

  const ROULETTE_RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);

  let activeCleanup = null;

  function cleanup() {
    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }
  }

  function defaultStakeFor(currency) {
    return currency === 'EUR' ? 1 : 5;
  }

  function minStakeFor(currency) {
    return currency === 'EUR' ? 0.1 : 0.5;
  }

  function fmtNum(v) {
    return Number(v || 0).toFixed(2);
  }

  function renderStakeControls(ctx, idPrefix) {
    const def = defaultStakeFor(ctx.currency());
    return `
      <div class="field">
        <label for="${idPrefix}Stake">Valor da aposta (${ctx.esc(ctx.currency())})</label>
        <input id="${idPrefix}Stake" class="input mono" type="number" step="0.1" min="${minStakeFor(ctx.currency())}" value="${def}">
        <div class="quick-bets">
          <button type="button" class="quick-btn" data-qbet="half">½</button>
          <button type="button" class="quick-btn" data-qbet="double">2×</button>
          <button type="button" class="quick-btn" data-qbet="min">Min</button>
          <button type="button" class="quick-btn" data-qbet="max">Max</button>
        </div>
      </div>`;
  }

  function bindQuickBets(container, inputEl, ctx) {
    container.querySelectorAll('[data-qbet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.OrbiaSound.click();
        const curr = ctx.currency();
        const min = minStakeFor(curr);
        const bal = Math.max(min, ctx.balance(curr));
        let v = parseFloat(inputEl.value) || min;
        const mode = btn.dataset.qbet;
        if (mode === 'half') v = Math.max(min, v / 2);
        if (mode === 'double') v = Math.min(bal, v * 2);
        if (mode === 'min') v = min;
        if (mode === 'max') v = bal;
        inputEl.value = v.toFixed(2);
      });
    });
  }

  function renderFairnessBar(fairness, esc) {
    if (!fairness) return '<div class="muted" style="font-size:0.74rem;">🛡️ Provably Fair ativo — cada rodada é auditável via HMAC-SHA256.</div>';
    return `
      <div class="flex flex-wrap items-center justify-between gap-2 muted" style="font-size:0.72rem;border-top:1px solid var(--border);padding-top:10px;">
        <span>🛡️ Hash: <code class="mono">${esc(String(fairness.serverSeedHash).slice(0, 16))}…</code> · Nonce <strong class="mono">${esc(fairness.nonce)}</strong></span>
        <a href="#/fairness" class="text-gold" style="font-weight:700;">Verificar rodada →</a>
      </div>`;
  }

  function addHistoryPill(el, label, cls, max = 12) {
    const pill = document.createElement('span');
    pill.className = `hpill ${cls}`;
    pill.textContent = label;
    el.prepend(pill);
    while (el.children.length > max) el.removeChild(el.lastChild);
  }

  // -------------------------------------------------------------------------
  // 1. ORBIA CRASH
  // -------------------------------------------------------------------------
  function mountCrash(root, ctx) {
    root.innerHTML = `
      <div class="game-shell">
        <div class="game-controls">
          <div class="flex items-center justify-between">
            <h2 style="margin:0;font-size:1.15rem;">🚀 Orbia Crash</h2>
            <span class="badge badge-emerald">RTP 97%</span>
          </div>
          ${renderStakeControls(ctx, 'crash')}
          <div class="field">
            <label for="crashAuto">Auto Cashout (opcional)</label>
            <input id="crashAuto" class="input mono" type="number" step="0.1" min="1.05" max="1000" placeholder="ex: 2.00">
          </div>
          <button type="button" class="btn btn-gold btn-lg w-full" id="crashActionBtn">Apostar agora</button>
          <div class="card-subtle" style="font-size:0.78rem;" id="crashInfo">
            A curva sobe continuamente. Faça cashout antes da explosão para multiplicar sua aposta.
          </div>
        </div>
        <div class="game-stage">
          <div class="history-pills mb-2" id="crashHist"></div>
          <div class="crash-canvas-wrap">
            <canvas id="crashCanvas" width="760" height="360"></canvas>
            <div class="crash-overlay">
              <div class="crash-mult text-gold" id="crashMult">1.00×</div>
              <div class="crash-sub muted" id="crashStatus">PRONTO PARA DECOLAR</div>
            </div>
          </div>
          <div class="mt-2" id="crashFair">${renderFairnessBar(null, ctx.esc)}</div>
        </div>
      </div>`;

    const canvas = root.querySelector('#crashCanvas');
    const c = canvas.getContext('2d');
    const multEl = root.querySelector('#crashMult');
    const statusEl = root.querySelector('#crashStatus');
    const btn = root.querySelector('#crashActionBtn');
    const stakeEl = root.querySelector('#crashStake');
    const autoEl = root.querySelector('#crashAuto');
    const histEl = root.querySelector('#crashHist');
    const fairEl = root.querySelector('#crashFair');
    bindQuickBets(root, stakeEl, ctx);

    let session = null;
    let rafId = null;
    let pollTimer = null;
    let running = false;
    let growthRate = 0.065;
    let startPerf = 0;

    function drawCurve(elapsedSec, mult, crashed) {
      const w = canvas.width;
      const h = canvas.height;
      c.clearRect(0, 0, w, h);

      // Grid lines
      c.strokeStyle = 'rgba(255,255,255,0.05)';
      c.lineWidth = 1;
      for (let i = 1; i < 6; i++) {
        const y = h - (h / 6) * i;
        c.beginPath(); c.moveTo(40, y); c.lineTo(w - 16, y); c.stroke();
      }
      for (let i = 1; i < 8; i++) {
        const x = 40 + ((w - 56) / 8) * i;
        c.beginPath(); c.moveTo(x, 16); c.lineTo(x, h - 28); c.stroke();
      }

      const maxT = Math.max(8, elapsedSec * 1.18);
      const maxM = Math.max(2.2, mult * 1.2);
      const padL = 40, padB = 28, plotW = w - 56, plotH = h - 48;

      if (elapsedSec > 0) {
        const steps = 40;
        c.beginPath();
        c.moveTo(padL, h - padB);
        let lastX = padL, lastY = h - padB;
        for (let i = 1; i <= steps; i++) {
          const t = (elapsedSec * i) / steps;
          const m = Math.exp(growthRate * t);
          const x = padL + (t / maxT) * plotW;
          const y = h - padB - ((m - 1) / (maxM - 1)) * plotH;
          c.lineTo(x, Math.max(16, y));
          lastX = x;
          lastY = Math.max(16, y);
        }
        c.strokeStyle = crashed ? '#ef4444' : '#f5b82e';
        c.lineWidth = 4;
        c.stroke();

        // Glow fill
        c.lineTo(lastX, h - padB);
        c.closePath();
        const grad = c.createLinearGradient(0, 16, 0, h - padB);
        grad.addColorStop(0, crashed ? 'rgba(239,68,68,0.28)' : 'rgba(245,184,46,0.28)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = grad;
        c.fill();

        // Rocket tip
        c.beginPath();
        c.arc(lastX, lastY, 7, 0, Math.PI * 2);
        c.fillStyle = crashed ? '#ef4444' : '#ffd363';
        c.fill();
      }
    }

    function stopTimers() {
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      running = false;
    }

    function finishRound(data) {
      if (!running && !session) return;
      stopTimers();
      session = null;
      btn.disabled = false;
      btn.className = 'btn btn-gold btn-lg w-full';
      btn.textContent = 'Apostar novamente';

      if (data.status === 'cashed_out') {
        window.OrbiaSound.cashout();
        multEl.className = 'crash-mult text-emerald';
        multEl.textContent = `${fmtNum(data.multiplier)}×`;
        statusEl.textContent = `GANHOU +${ctx.fmtMoney(data.payout, data.currency || ctx.currency())} · EXPLODIU EM ${fmtNum(data.crashPoint)}×`;
        addHistoryPill(histEl, `${fmtNum(data.multiplier)}×`, 'win');
        ctx.toast(`Cashout em ${fmtNum(data.multiplier)}× (+${ctx.fmtMoney(data.payout, data.currency || ctx.currency())})`, 'ok');
      } else {
        window.OrbiaSound.boom();
        multEl.className = 'crash-mult text-danger';
        multEl.textContent = `${fmtNum(data.crashPoint)}×`;
        statusEl.textContent = 'EXPLODIU! TENTE NOVAMENTE';
        addHistoryPill(histEl, `${fmtNum(data.crashPoint)}×`, 'loss');
        drawCurve(Math.log(Math.max(1.01, data.crashPoint)) / growthRate, data.crashPoint, true);
      }
      if (typeof data.balance === 'number') ctx.setBalance(data.currency || ctx.currency(), data.balance);
      ctx.refreshBalance();
    }

    async function doCashout() {
      if (!session || !running) return;
      btn.disabled = true;
      btn.textContent = 'Sacando...';
      try {
        const res = await ctx.api('/api/games/crash/cashout', {
          method: 'POST',
          body: { sessionId: session.sessionId },
        });
        finishRound(res);
      } catch (err) {
        ctx.toast(err.message, 'err');
        btn.disabled = false;
      }
    }

    async function startRound() {
      if (!ctx.requireAuth()) return;
      const stake = parseFloat(stakeEl.value);
      const autoCashout = autoEl.value ? parseFloat(autoEl.value) : null;
      btn.disabled = true;
      btn.textContent = 'Iniciando...';
      try {
        const res = await ctx.api('/api/games/crash/start', {
          method: 'POST',
          body: { stake, currency: ctx.currency(), autoCashout },
        });
        window.OrbiaSound.bet();
        session = res;
        growthRate = res.growthRate || 0.065;
        ctx.setBalance(res.currency, res.balance);
        fairEl.innerHTML = renderFairnessBar(res.fairness, ctx.esc);
        running = true;
        startPerf = performance.now();
        multEl.className = 'crash-mult text-gold';
        statusEl.textContent = 'VOANDO… SAQUE A QUALQUER MOMENTO';
        btn.disabled = false;
        btn.className = 'btn btn-emerald btn-lg w-full';
        btn.textContent = 'Cashout agora';

        const tick = (now) => {
          if (!running || !session) return;
          const elapsed = Math.max(0, (now - startPerf) / 1000);
          const m = Math.floor(Math.exp(growthRate * elapsed) * 100) / 100;
          multEl.textContent = `${m.toFixed(2)}×`;
          btn.textContent = `Cashout ${ctx.fmtMoney(res.stake * m, res.currency)}`;
          drawCurve(elapsed, m, false);
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);

        pollTimer = setInterval(async () => {
          if (!running || !session) return;
          try {
            const st = await ctx.api('/api/games/crash/status', {
              method: 'POST',
              body: { sessionId: session.sessionId },
            });
            if (st.status !== 'active') finishRound(st);
          } catch (_) {}
        }, 380);
      } catch (err) {
        ctx.toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Apostar agora';
      }
    }

    btn.addEventListener('click', () => {
      if (running && session) doCashout();
      else startRound();
    });

    drawCurve(0, 1, false);
    activeCleanup = stopTimers;
  }

  // -------------------------------------------------------------------------
  // 2. ORBIA TIGER 3x3 (Slots)
  // -------------------------------------------------------------------------
  function mountSlots(root, ctx) {
    root.innerHTML = `
      <div class="game-shell">
        <div class="game-controls">
          <div class="flex items-center justify-between">
            <h2 style="margin:0;font-size:1.15rem;">🐯 Orbia Tiger</h2>
            <span class="badge badge-gold">BÔNUS 10×</span>
          </div>
          ${renderStakeControls(ctx, 'slot')}
          <button type="button" class="btn btn-gold btn-lg w-full" id="slotSpinBtn">Girar rolos</button>
          <div class="card-subtle" style="font-size:0.76rem;display:grid;gap:4px;">
            <strong style="color:var(--gold-bright);">Tabela de Símbolos (5 linhas)</strong>
            <div class="flex justify-between"><span>🐯 Tigre Wild</span><span class="mono">25×</span></div>
            <div class="flex justify-between"><span>🥇 Lingote</span><span class="mono">12×</span></div>
            <div class="flex justify-between"><span>🪙 Moeda Jade</span><span class="mono">5×</span></div>
            <div class="flex justify-between"><span>💰 Saco Ouro</span><span class="mono">3×</span></div>
            <div class="flex justify-between"><span>🧧 Envelope</span><span class="mono">1.8×</span></div>
          </div>
        </div>
        <div class="game-stage">
          <div class="history-pills mb-2" id="slotHist"></div>
          <div class="slot-machine">
            <div class="text-center mb-2">
              <span class="badge badge-gold">3×3 · 5 LINHAS · TELA CHEIA 10×</span>
            </div>
            <div class="slot-grid" id="slotGrid">
              ${Array.from({ length: 9 }, () => `<div class="slot-cell">🐯<small>Wild</small></div>`).join('')}
            </div>
            <div class="text-center mt-3 mono" id="slotMsg" style="font-weight:800;font-size:1.05rem;min-height:28px;">Pronto para girar!</div>
          </div>
          <div class="mt-2" id="slotFair">${renderFairnessBar(null, ctx.esc)}</div>
        </div>
      </div>`;

    const gridEl = root.querySelector('#slotGrid');
    const msgEl = root.querySelector('#slotMsg');
    const btn = root.querySelector('#slotSpinBtn');
    const stakeEl = root.querySelector('#slotStake');
    const histEl = root.querySelector('#slotHist');
    const fairEl = root.querySelector('#slotFair');
    bindQuickBets(root, stakeEl, ctx);

    let spinning = false;
    btn.addEventListener('click', async () => {
      if (spinning || !ctx.requireAuth()) return;
      spinning = true;
      btn.disabled = true;
      btn.textContent = 'Girando...';
      msgEl.className = 'text-center mt-3 mono muted';
      msgEl.textContent = 'Boa sorte...';
      window.OrbiaSound.spin();
      const cells = Array.from(gridEl.children);
      cells.forEach((cell) => cell.classList.add('spinning'));

      try {
        const res = await ctx.api('/api/games/slots/spin', {
          method: 'POST',
          body: { stake: parseFloat(stakeEl.value), currency: ctx.currency() },
        });
        await new Promise((r) => setTimeout(r, 480));
        const winSet = new Set();
        (res.winningLines || []).forEach((l) => l.indices.forEach((idx) => winSet.add(idx)));
        res.grid.forEach((symId, i) => {
          const meta = SLOT_EMOJI[symId] || { icon: '⭐', label: symId };
          cells[i].classList.remove('spinning');
          cells[i].classList.toggle('win', winSet.has(i));
          cells[i].innerHTML = `${meta.icon}<small>${ctx.esc(meta.label)}</small>`;
        });
        ctx.setBalance(res.currency, res.balance);
        fairEl.innerHTML = renderFairnessBar(res.fairness, ctx.esc);
        if (res.result === 'won') {
          window.OrbiaSound.win();
          msgEl.className = 'text-center mt-3 mono text-gold';
          msgEl.textContent = `${res.fullBoardBonus ? '🔥 TELA CHEIA 10×! ' : '🎉 '}Ganhou ${ctx.fmtMoney(res.payout, res.currency)} (${fmtNum(res.multiplier)}×)`;
          addHistoryPill(histEl, `${fmtNum(res.multiplier)}×`, res.multiplier >= 5 ? 'high' : 'win');
        } else {
          msgEl.className = 'text-center mt-3 mono muted';
          msgEl.textContent = 'Sem combinações — gire novamente!';
          addHistoryPill(histEl, '0×', 'loss');
        }
      } catch (err) {
        cells.forEach((cell) => cell.classList.remove('spinning'));
        msgEl.textContent = '';
        ctx.toast(err.message, 'err');
      } finally {
        spinning = false;
        btn.disabled = false;
        btn.textContent = 'Girar rolos';
      }
    });
  }

  // -------------------------------------------------------------------------
  // 3. ORBIA MINES 5x5
  // -------------------------------------------------------------------------
  function mountMines(root, ctx) {
    root.innerHTML = `
      <div class="game-shell">
        <div class="game-controls">
          <div class="flex items-center justify-between">
            <h2 style="margin:0;font-size:1.15rem;">💎 Orbia Mines</h2>
            <span class="badge badge-emerald">RTP 97%</span>
          </div>
          ${renderStakeControls(ctx, 'mines')}
          <div class="field">
            <label for="minesCount">Número de bombas</label>
            <select id="minesCount" class="select">
              ${[1,2,3,5,7,10,15,20].map((n) => `<option value="${n}" ${n === 3 ? 'selected' : ''}>${n} mina${n > 1 ? 's' : ''}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn btn-gold btn-lg w-full" id="minesActionBtn">Iniciar partida</button>
          <div class="card-subtle" style="display:grid;gap:6px;font-size:0.8rem;">
            <div class="flex justify-between"><span class="muted">Multiplicador atual</span><strong class="mono text-emerald" id="minesMult">1.00×</strong></div>
            <div class="flex justify-between"><span class="muted">Próxima esmeralda</span><strong class="mono text-gold" id="minesNext">—</strong></div>
          </div>
        </div>
        <div class="game-stage">
          <div class="mines-grid" id="minesGrid">
            ${Array.from({ length: 25 }, (_, i) => `<button type="button" class="mine-tile" data-tile="${i}" disabled>?</button>`).join('')}
          </div>
          <div class="mt-3" id="minesFair">${renderFairnessBar(null, ctx.esc)}</div>
        </div>
      </div>`;

    const gridEl = root.querySelector('#minesGrid');
    const btn = root.querySelector('#minesActionBtn');
    const stakeEl = root.querySelector('#minesStake');
    const countEl = root.querySelector('#minesCount');
    const multEl = root.querySelector('#minesMult');
    const nextEl = root.querySelector('#minesNext');
    const fairEl = root.querySelector('#minesFair');
    bindQuickBets(root, stakeEl, ctx);

    let active = null;
    const tiles = Array.from(gridEl.querySelectorAll('.mine-tile'));

    function paintIdle() {
      tiles.forEach((t) => { t.disabled = true; t.className = 'mine-tile'; t.textContent = '·'; });
    }
    function paintActive(state) {
      active = state;
      const rev = new Set(state.revealed || []);
      tiles.forEach((t, i) => {
        if (rev.has(i)) {
          t.disabled = true; t.className = 'mine-tile gem'; t.textContent = '💎';
        } else {
          t.disabled = false; t.className = 'mine-tile'; t.textContent = '';
        }
      });
      multEl.textContent = `${fmtNum(state.multiplier)}×`;
      nextEl.textContent = `${fmtNum(state.nextMultiplier)}×`;
      fairEl.innerHTML = renderFairnessBar(state.fairness, ctx.esc);
      btn.className = 'btn btn-emerald btn-lg w-full';
      btn.disabled = rev.size === 0;
      btn.textContent = rev.size === 0
        ? 'Revele 1 esmeralda'
        : `Cashout ${ctx.fmtMoney(state.potentialPayout || state.stake * state.multiplier, state.currency)}`;
    }
    function revealEnd(res) {
      const minesSet = new Set(res.mines || []);
      const revSet = new Set(res.revealed || []);
      tiles.forEach((t, i) => {
        t.disabled = true;
        if (i === res.explodedTile) { t.className = 'mine-tile bomb'; t.textContent = '💥'; }
        else if (minesSet.has(i)) { t.className = 'mine-tile bomb-dim'; t.textContent = '💣'; }
        else if (revSet.has(i)) { t.className = 'mine-tile gem'; t.textContent = '💎'; }
        else { t.className = 'mine-tile'; t.textContent = ''; }
      });
      if (typeof res.balance === 'number') ctx.setBalance(res.currency || ctx.currency(), res.balance);
      active = null;
      btn.disabled = false;
      btn.className = 'btn btn-gold btn-lg w-full';
      btn.textContent = 'Nova partida';
      if (res.status === 'cashed_out') {
        window.OrbiaSound.win();
        ctx.toast(`Cashout Mines: +${ctx.fmtMoney(res.payout, res.currency || ctx.currency())} (${fmtNum(res.multiplier)}×)`, 'ok');
      } else {
        window.OrbiaSound.boom();
        ctx.toast('Você acertou uma bomba! Tente novamente.', 'err');
      }
    }

    tiles.forEach((tileBtn) => {
      tileBtn.addEventListener('click', async () => {
        if (!active) return;
        const idx = Number(tileBtn.dataset.tile);
        tileBtn.disabled = true;
        try {
          const res = await ctx.api('/api/games/mines/reveal', {
            method: 'POST',
            body: { sessionId: active.sessionId, tile: idx },
          });
          if (res.status === 'active') {
            window.OrbiaSound.gem(res.revealed.length);
            paintActive({ ...active, ...res });
          } else {
            revealEnd(res);
          }
        } catch (err) {
          tileBtn.disabled = false;
          ctx.toast(err.message, 'err');
        }
      });
    });

    btn.addEventListener('click', async () => {
      if (!ctx.requireAuth()) return;
      if (active) {
        btn.disabled = true;
        try {
          const res = await ctx.api('/api/games/mines/cashout', {
            method: 'POST',
            body: { sessionId: active.sessionId },
          });
          revealEnd(res);
        } catch (err) {
          btn.disabled = false;
          ctx.toast(err.message, 'err');
        }
        return;
      }
      btn.disabled = true;
      try {
        const res = await ctx.api('/api/games/mines/start', {
          method: 'POST',
          body: { stake: parseFloat(stakeEl.value), currency: ctx.currency(), minesCount: Number(countEl.value) },
        });
        window.OrbiaSound.bet();
        ctx.setBalance(res.currency, res.balance);
        paintActive(res);
      } catch (err) {
        btn.disabled = false;
        ctx.toast(err.message, 'err');
      }
    });

    paintIdle();
    // Restore active session if logged in
    if (ctx.isLoggedIn()) {
      ctx.api('/api/games/mines/active').then((d) => {
        if (d.active) paintActive(d.active);
      }).catch(() => {});
    }
  }

  // -------------------------------------------------------------------------
  // 4. ORBIA DICE
  // -------------------------------------------------------------------------
  function mountDice(root, ctx) {
    root.innerHTML = `
      <div class="game-shell">
        <div class="game-controls">
          <div class="flex items-center justify-between">
            <h2 style="margin:0;font-size:1.15rem;">🎲 Orbia Dice</h2>
            <span class="badge badge-blue">RTP 98%</span>
          </div>
          ${renderStakeControls(ctx, 'dice')}
          <div class="field">
            <label>Condição</label>
            <div class="modal-tabs" style="margin:0;">
              <button type="button" class="modal-tab active" data-dcond="under">Rolar abaixo</button>
              <button type="button" class="modal-tab" data-dcond="over">Rolar acima</button>
            </div>
          </div>
          <button type="button" class="btn btn-gold btn-lg w-full" id="diceRollBtn">Rolar dado</button>
        </div>
        <div class="game-stage">
          <div class="history-pills mb-2" id="diceHist"></div>
          <div class="dice-stage">
            <div class="dice-readout text-gold" id="diceVal">50.00</div>
            <div>
              <div class="dice-bar">
                <div class="dice-fill" id="diceFill" style="left:0%;width:50%;"></div>
                <div class="dice-marker" id="diceMarker" style="left:50%;"></div>
              </div>
              <input id="diceSlider" class="dice-slider mt-2" type="range" min="2" max="98" step="1" value="50">
              <div class="flex justify-between muted mono" style="font-size:0.75rem;">
                <span>0</span><span>25</span><span>50</span><span>75</span><span>100</span>
              </div>
            </div>
            <div class="dice-metrics">
              <div class="card-subtle text-center"><div class="kpi-label">Multiplicador</div><div class="mono text-gold" style="font-size:1.15rem;font-weight:800;" id="diceMult">1.96×</div></div>
              <div class="card-subtle text-center"><div class="kpi-label">Alvo</div><div class="mono" style="font-size:1.15rem;font-weight:800;" id="diceTarget">&lt; 50</div></div>
              <div class="card-subtle text-center"><div class="kpi-label">Chance</div><div class="mono text-emerald" style="font-size:1.15rem;font-weight:800;" id="diceChance">50%</div></div>
            </div>
          </div>
          <div id="diceFair">${renderFairnessBar(null, ctx.esc)}</div>
        </div>
      </div>`;

    const stakeEl = root.querySelector('#diceStake');
    const slider = root.querySelector('#diceSlider');
    const fill = root.querySelector('#diceFill');
    const marker = root.querySelector('#diceMarker');
    const valEl = root.querySelector('#diceVal');
    const multEl = root.querySelector('#diceMult');
    const tgtEl = root.querySelector('#diceTarget');
    const chanceEl = root.querySelector('#diceChance');
    const histEl = root.querySelector('#diceHist');
    const fairEl = root.querySelector('#diceFair');
    const btn = root.querySelector('#diceRollBtn');
    bindQuickBets(root, stakeEl, ctx);

    let condition = 'under';

    function updatePreview() {
      const t = Number(slider.value);
      const chance = condition === 'under' ? t : 100 - t;
      const mult = Math.floor((98 / chance) * 100) / 100;
      fill.style.left = condition === 'under' ? '0%' : `${t}%`;
      fill.style.width = `${chance}%`;
      tgtEl.textContent = `${condition === 'under' ? '<' : '>'} ${t}`;
      chanceEl.textContent = `${chance}%`;
      multEl.textContent = `${mult.toFixed(2)}×`;
    }

    root.querySelectorAll('[data-dcond]').forEach((b) => {
      b.addEventListener('click', () => {
        root.querySelectorAll('[data-dcond]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        condition = b.dataset.dcond;
        updatePreview();
      });
    });
    slider.addEventListener('input', updatePreview);

    btn.addEventListener('click', async () => {
      if (!ctx.requireAuth()) return;
      btn.disabled = true;
      try {
        const res = await ctx.api('/api/games/dice/roll', {
          method: 'POST',
          body: { stake: parseFloat(stakeEl.value), currency: ctx.currency(), target: Number(slider.value), condition },
        });
        window.OrbiaSound.tick();
        valEl.textContent = res.roll.toFixed(2);
        valEl.className = `dice-readout ${res.won ? 'text-emerald' : 'text-danger'}`;
        marker.style.left = `${res.roll}%`;
        ctx.setBalance(res.currency, res.balance);
        fairEl.innerHTML = renderFairnessBar(res.fairness, ctx.esc);
        addHistoryPill(histEl, res.roll.toFixed(2), res.won ? 'win' : 'loss');
        if (res.won) window.OrbiaSound.cashout();
      } catch (err) {
        ctx.toast(err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    updatePreview();
  }

  // -------------------------------------------------------------------------
  // 5. ORBIA PLINKO
  // -------------------------------------------------------------------------
  function mountPlinko(root, ctx) {
    root.innerHTML = `
      <div class="game-shell">
        <div class="game-controls">
          <div class="flex items-center justify-between">
            <h2 style="margin:0;font-size:1.15rem;">🔮 Orbia Plinko</h2>
            <span class="badge badge-gold">ATÉ 1000×</span>
          </div>
          ${renderStakeControls(ctx, 'plinko')}
          <div class="field">
            <label for="plinkoRisk">Risco</label>
            <select id="plinkoRisk" class="select">
              <option value="low">Baixo</option>
              <option value="medium" selected>Médio</option>
              <option value="high">Alto</option>
            </select>
          </div>
          <div class="field">
            <label for="plinkoRows">Linhas</label>
            <select id="plinkoRows" class="select">
              <option value="8">8 linhas</option>
              <option value="12" selected>12 linhas</option>
              <option value="16">16 linhas</option>
            </select>
          </div>
          <button type="button" class="btn btn-gold btn-lg w-full" id="plinkoDropBtn">Soltar esfera</button>
        </div>
        <div class="game-stage">
          <div class="history-pills mb-2" id="plinkoHist"></div>
          <div class="plinko-wrap">
            <canvas id="plinkoCanvas" width="540" height="340"></canvas>
            <div class="plinko-buckets" id="plinkoBuckets"></div>
          </div>
          <div class="mt-2" id="plinkoFair">${renderFairnessBar(null, ctx.esc)}</div>
        </div>
      </div>`;

    const canvas = root.querySelector('#plinkoCanvas');
    const c = canvas.getContext('2d');
    const bucketsEl = root.querySelector('#plinkoBuckets');
    const stakeEl = root.querySelector('#plinkoStake');
    const riskEl = root.querySelector('#plinkoRisk');
    const rowsEl = root.querySelector('#plinkoRows');
    const histEl = root.querySelector('#plinkoHist');
    const fairEl = root.querySelector('#plinkoFair');
    const btn = root.querySelector('#plinkoDropBtn');
    bindQuickBets(root, stakeEl, ctx);

    const TABLES = {
      8: { low:[5.6,2.1,1.1,1,0.5,1,1.1,2.1,5.6], medium:[13,3,1.3,0.7,0.4,0.7,1.3,3,13], high:[29,4,1.5,0.3,0.2,0.3,1.5,4,29] },
      12:{ low:[10,3,1.6,1.4,1.1,1,0.5,1,1.1,1.4,1.6,3,10], medium:[33,11,4,2,1.1,0.6,0.3,0.6,1.1,2,4,11,33], high:[170,24,8.1,2,0.7,0.2,0.2,0.2,0.7,2,8.1,24,170] },
      16:{ low:[16,9,2,1.4,1.4,1.2,1.1,1,0.5,1,1.1,1.2,1.4,1.4,2,9,16], medium:[110,41,10,5,3,1.5,1,0.5,0.3,0.5,1,1.5,3,5,10,41,110], high:[1000,130,26,9,4,2,0.2,0.2,0.2,0.2,0.2,2,4,9,26,130,1000] },
    };

    function bucketColor(m) {
      if (m >= 10) return '#ef4444';
      if (m >= 2) return '#f59e0b';
      if (m >= 1) return '#fbbf24';
      return '#94a3b8';
    }

    function drawBoard(rows, ballPos = null) {
      const w = canvas.width, h = canvas.height;
      c.clearRect(0, 0, w, h);
      const topY = 26, botY = h - 22;
      const stepY = (botY - topY) / rows;
      const gapX = Math.min(30, (w - 60) / (rows + 2));

      c.fillStyle = 'rgba(255,255,255,0.65)';
      for (let r = 0; r < rows; r++) {
        const pins = r + 3;
        const rowW = (pins - 1) * gapX;
        const startX = (w - rowW) / 2;
        const y = topY + r * stepY;
        for (let p = 0; p < pins; p++) {
          c.beginPath();
          c.arc(startX + p * gapX, y, 3.2, 0, Math.PI * 2);
          c.fill();
        }
      }

      if (ballPos) {
        c.beginPath();
        c.arc(ballPos.x, ballPos.y, 7.5, 0, Math.PI * 2);
        c.fillStyle = '#ffd363';
        c.shadowColor = '#f5b82e';
        c.shadowBlur = 14;
        c.fill();
        c.shadowBlur = 0;
      }
    }

    function renderBuckets() {
      const rows = Number(rowsEl.value);
      const risk = riskEl.value;
      const table = (ctx.plinkoTables && ctx.plinkoTables[rows]?.[risk]) || TABLES[rows][risk];
      bucketsEl.innerHTML = table
        .map((m, i) => `<div class="plinko-bucket" data-bk="${i}" style="background:${bucketColor(m)}">${m}×</div>`)
        .join('');
      drawBoard(rows);
    }

    rowsEl.addEventListener('change', renderBuckets);
    riskEl.addEventListener('change', renderBuckets);

    btn.addEventListener('click', async () => {
      if (!ctx.requireAuth()) return;
      btn.disabled = true;
      try {
        const rows = Number(rowsEl.value);
        const res = await ctx.api('/api/games/plinko/drop', {
          method: 'POST',
          body: { stake: parseFloat(stakeEl.value), currency: ctx.currency(), rows, risk: riskEl.value },
        });
        window.OrbiaSound.bet();

        const w = canvas.width, h = canvas.height;
        const topY = 26, botY = h - 22;
        const stepY = (botY - topY) / res.rows;
        const gapX = Math.min(30, (w - 60) / (res.rows + 2));

        let x = w / 2;
        for (let r = 0; r < res.path.length; r++) {
          x += (res.path[r] === 1 ? 0.5 : -0.5) * gapX;
          drawBoard(res.rows, { x, y: topY + r * stepY + stepY * 0.5 });
          window.OrbiaSound.tick();
          await new Promise((ok) => setTimeout(ok, 55));
        }

        const hitEl = bucketsEl.querySelector(`[data-bk="${res.bucketIndex}"]`);
        if (hitEl) {
          hitEl.classList.add('hit');
          setTimeout(() => hitEl.classList.remove('hit'), 700);
        }
        ctx.setBalance(res.currency, res.balance);
        fairEl.innerHTML = renderFairnessBar(res.fairness, ctx.esc);
        addHistoryPill(histEl, `${res.multiplier}×`, res.multiplier >= 2 ? 'high' : res.multiplier >= 1 ? 'win' : 'loss');
        if (res.multiplier >= 2) window.OrbiaSound.win();
      } catch (err) {
        ctx.toast(err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    renderBuckets();
  }

  // -------------------------------------------------------------------------
  // 6. ROULETTE (European)
  // -------------------------------------------------------------------------
  function mountRoulette(root, ctx) {
    root.innerHTML = `
      <div class="game-shell">
        <div class="game-controls">
          <div class="flex items-center justify-between">
            <h2 style="margin:0;font-size:1.15rem;">🎡 Roleta Europeia</h2>
            <span class="badge badge-gold">ZERO ÚNICO</span>
          </div>
          ${renderStakeControls(ctx, 'roul')}
          <div class="field hidden" id="roulNumWrap">
            <label for="roulNum">Número exato (0 a 36 · paga 36×)</label>
            <input id="roulNum" class="input mono" type="number" min="0" max="36" value="7">
          </div>
          <button type="button" class="btn btn-gold btn-lg w-full" id="roulSpinBtn">Girar roleta</button>
        </div>
        <div class="game-stage">
          <div class="history-pills mb-2" id="roulHist"></div>
          <div class="roulette-wrap">
            <div class="roulette-wheel" id="roulWheel">
              <div class="roulette-hub" id="roulHub">—</div>
            </div>
            <div class="roulette-bets">
              <button type="button" class="rbet red active" data-rbet="red">Vermelho (2×)</button>
              <button type="button" class="rbet black" data-rbet="black">Preto (2×)</button>
              <button type="button" class="rbet" data-rbet="even">Par (2×)</button>
              <button type="button" class="rbet" data-rbet="odd">Ímpar (2×)</button>
              <button type="button" class="rbet" data-rbet="low">1–18 (2×)</button>
              <button type="button" class="rbet" data-rbet="high">19–36 (2×)</button>
              <button type="button" class="rbet" data-rbet="dozen1">1ª Dúzia (3×)</button>
              <button type="button" class="rbet" data-rbet="dozen2">2ª Dúzia (3×)</button>
              <button type="button" class="rbet" data-rbet="dozen3">3ª Dúzia (3×)</button>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-rbet="straight" id="roulStraightBtn">Apostar em número exato (36×)</button>
          </div>
          <div class="mt-2" id="roulFair">${renderFairnessBar(null, ctx.esc)}</div>
        </div>
      </div>`;

    const stakeEl = root.querySelector('#roulStake');
    const wheel = root.querySelector('#roulWheel');
    const hub = root.querySelector('#roulHub');
    const numWrap = root.querySelector('#roulNumWrap');
    const numEl = root.querySelector('#roulNum');
    const histEl = root.querySelector('#roulHist');
    const fairEl = root.querySelector('#roulFair');
    const btn = root.querySelector('#roulSpinBtn');
    bindQuickBets(root, stakeEl, ctx);

    let betType = 'red';
    let deg = 0;

    root.querySelectorAll('[data-rbet]').forEach((b) => {
      b.addEventListener('click', () => {
        root.querySelectorAll('[data-rbet]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        betType = b.dataset.rbet;
        numWrap.classList.toggle('hidden', betType !== 'straight');
      });
    });

    btn.addEventListener('click', async () => {
      if (!ctx.requireAuth()) return;
      btn.disabled = true;
      try {
        const res = await ctx.api('/api/games/roulette/spin', {
          method: 'POST',
          body: {
            stake: parseFloat(stakeEl.value),
            currency: ctx.currency(),
            betType,
            betValue: betType === 'straight' ? Number(numEl.value) : undefined,
          },
        });
        window.OrbiaSound.spin();
        deg += 1080 + Math.floor(Math.random() * 360);
        wheel.style.transform = `rotate(${deg}deg)`;
        await new Promise((r) => setTimeout(r, 950));
        hub.textContent = String(res.number);
        hub.style.color = res.color === 'red' ? '#f87171' : res.color === 'green' ? '#34d399' : '#f3f6fc';
        ctx.setBalance(res.currency, res.balance);
        fairEl.innerHTML = renderFairnessBar(res.fairness, ctx.esc);
        addHistoryPill(
          histEl,
          `${res.number}`,
          res.number === 0 ? 'high' : ROULETTE_RED.has(res.number) ? 'loss' : 'win'
        );
        if (res.won) {
          window.OrbiaSound.win();
          ctx.toast(`Caiu ${res.number}! Você ganhou ${ctx.fmtMoney(res.payout, res.currency)}.`, 'ok');
        }
      } catch (err) {
        ctx.toast(err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });
  }

  window.OrbiaGamesUI = {
    cleanup,
    mount(gameId, root, ctx) {
      cleanup();
      switch (gameId) {
        case 'crash': return mountCrash(root, ctx);
        case 'slots': return mountSlots(root, ctx);
        case 'mines': return mountMines(root, ctx);
        case 'dice': return mountDice(root, ctx);
        case 'plinko': return mountPlinko(root, ctx);
        case 'roulette': return mountRoulette(root, ctx);
        default: return mountCrash(root, ctx);
      }
    },
  };
})();
