/* ============================================================================
   Orbia Casino v7 — 3D HD Canvas Daily Wheel
   Exposes: window.OrbiaWheel3D = { mount(container, { segments, canSpin, onSpin }) }
   ============================================================================ */
(function () {
  'use strict';

  const TAU = Math.PI * 2;

  function easeOutQuint(t) {
    return 1 - Math.pow(1 - t, 5);
  }

  function normAngle(a) {
    let r = a % TAU;
    if (r > Math.PI) r -= TAU;
    if (r < -Math.PI) r += TAU;
    return r;
  }

  function hexToRgb(hex) {
    const h = String(hex || '#0f766e').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const num = parseInt(full, 16);
    if (!Number.isFinite(num)) return { r: 15, g: 118, b: 110 };
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function shadeColor(hex, factor) {
    const { r, g, b } = hexToRgb(hex);
    const rr = Math.max(0, Math.min(255, Math.round(r * factor)));
    const gg = Math.max(0, Math.min(255, Math.round(g * factor)));
    const bb = Math.max(0, Math.min(255, Math.round(b * factor)));
    return `rgb(${rr}, ${gg}, ${bb})`;
  }

  function pickSegmentIcon(seg) {
    const amt = Number(seg.amount || 0);
    if (amt <= 0) return '🌙';
    if (amt >= 20) return '👑';
    if (amt >= 10) return '💎';
    if (amt >= 5) return '🏆';
    return '🪙';
  }

  function mount(container, options = {}) {
    if (!container) return { destroy() {}, spinToSegment() {}, setCanSpin() {} };

    const segments = Array.isArray(options.segments) && options.segments.length
      ? options.segments
      : [
          { id: 0, label: 'Tente Amanhã', amount: 0, color: '#1e293b' },
          { id: 1, label: '+1 Crédito', amount: 1, color: '#065f46' },
          { id: 2, label: '+2 Créditos', amount: 2, color: '#0f766e' },
          { id: 3, label: '+5 Créditos', amount: 5, color: '#b45309' },
          { id: 4, label: '+10 Créditos', amount: 10, color: '#991b1b' },
          { id: 5, label: '+20 Créditos', amount: 20, color: '#d97706' },
        ];

    let canSpin = Boolean(options.canSpin);
    const onSpin = typeof options.onSpin === 'function' ? options.onSpin : null;

    container.innerHTML = `
      <div class="wheel-canvas-stage" style="position:relative;width:100%;max-width:440px;margin:0 auto;aspect-ratio:1/1;display:grid;place-items:center;">
        <canvas class="wheel-canvas-el" style="width:100%;height:100%;display:block;cursor:${canSpin ? 'pointer' : 'default'};filter:drop-shadow(0 24px 44px rgba(0,0,0,0.65));"></canvas>
      </div>`;

    const stageEl = container.querySelector('.wheel-canvas-stage');
    const canvas = container.querySelector('.wheel-canvas-el');
    const ctx = canvas.getContext('2d');

    const n = segments.length;
    const sliceAngle = TAU / n;

    let wheelAngle = -Math.PI / 2 - sliceAngle / 2;
    let isSpinning = false;
    let destroyed = false;
    let rafId = 0;
    let winIndex = -1;
    let winGlow = 0;

    // Spin animation state
    let spinStart = 0;
    let spinDuration = 4400;
    let spinFrom = wheelAngle;
    let spinTo = wheelAngle;
    let spinCallback = null;
    let lastPinSlot = Math.floor((wheelAngle + Math.PI / 2) / sliceAngle);

    // Articulated pointer spring physics (radians)
    let pointerAngle = 0;
    let pointerVel = 0;
    let lastFrameTime = performance.now();

    let logicalSize = 420;
    let dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    function resize() {
      const w = stageEl.clientWidth || 420;
      logicalSize = Math.max(260, Math.min(480, w));
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.round(logicalSize * dpr);
      canvas.height = Math.round(logicalSize * dpr);
    }

    resize();

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => resize());
      ro.observe(stageEl);
    }

    function drawPointer(cx, cy, outerR) {
      ctx.save();
      ctx.translate(cx, cy - outerR + 4);
      ctx.rotate(pointerAngle);

      // Shadow
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 5;

      // Pointer body (3D faceted gold/crimson jewel)
      const pw = Math.max(18, logicalSize * 0.052);
      const ph = Math.max(34, logicalSize * 0.102);

      const pGrad = ctx.createLinearGradient(-pw, -10, pw, ph);
      pGrad.addColorStop(0, '#fef08a');
      pGrad.addColorStop(0.45, '#f59e0b');
      pGrad.addColorStop(1, '#92400e');

      ctx.beginPath();
      ctx.moveTo(0, ph);
      ctx.lineTo(-pw, -4);
      ctx.quadraticCurveTo(0, -16, pw, -4);
      ctx.closePath();
      ctx.fillStyle = pGrad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fef9c3';
      ctx.stroke();

      // Inner ruby facet
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.moveTo(0, ph * 0.62);
      ctx.lineTo(-pw * 0.45, 0);
      ctx.lineTo(pw * 0.45, 0);
      ctx.closePath();
      const rGrad = ctx.createLinearGradient(0, 0, 0, ph * 0.62);
      rGrad.addColorStop(0, '#f87171');
      rGrad.addColorStop(1, '#991b1b');
      ctx.fillStyle = rGrad;
      ctx.fill();

      // Pivot rivet
      ctx.beginPath();
      ctx.arc(0, -2, pw * 0.28, 0, TAU);
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#78350f';
      ctx.stroke();

      ctx.restore();
    }

    function drawFrame(now) {
      if (destroyed) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      // Update spin
      if (isSpinning) {
        const elapsed = now - spinStart;
        const t = Math.min(1, elapsed / spinDuration);
        const eased = easeOutQuint(t);
        wheelAngle = spinFrom + (spinTo - spinFrom) * eased;

        const currentPinSlot = Math.floor((wheelAngle + Math.PI / 2) / sliceAngle);
        if (currentPinSlot !== lastPinSlot) {
          lastPinSlot = currentPinSlot;
          // Physical kick to the left as pin sweeps clockwise past 12 o'clock
          pointerVel = -11.5;
          pointerAngle = Math.max(-0.48, pointerAngle - 0.18);
          window.OrbiaSound?.tick();
        }

        if (t >= 1) {
          isSpinning = false;
          wheelAngle = spinTo;
          winGlow = 1;
          const cb = spinCallback;
          spinCallback = null;
          if (cb) cb(segments[winIndex]);
        }
      } else if (winGlow > 0) {
        winGlow = Math.max(0, winGlow - dt * 0.35);
      }

      // Spring physics for articulated pointer
      const stiffness = 180;
      const damping = 16;
      const accel = -stiffness * pointerAngle - damping * pointerVel;
      pointerVel += accel * dt;
      pointerAngle += pointerVel * dt;
      if (Math.abs(pointerAngle) < 0.001 && Math.abs(pointerVel) < 0.01 && !isSpinning) {
        pointerAngle = 0;
        pointerVel = 0;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, logicalSize, logicalSize);

      const cx = logicalSize / 2;
      const cy = logicalSize / 2;
      const outerR = logicalSize * 0.465;
      const rimWidth = logicalSize * 0.058;
      const innerR = outerR - rimWidth;
      const hubR = logicalSize * 0.135;

      // 1. Outer ambient glow
      const ambientGrad = ctx.createRadialGradient(cx, cy, innerR * 0.8, cx, cy, outerR + 12);
      ambientGrad.addColorStop(0, 'rgba(245, 184, 46, 0.14)');
      ambientGrad.addColorStop(1, 'rgba(245, 184, 46, 0)');
      ctx.fillStyle = ambientGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR + 12, 0, TAU);
      ctx.fill();

      // 2. Metallic Gold Outer Bezel
      const bezelGrad = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
      bezelGrad.addColorStop(0, '#fef08a');
      bezelGrad.addColorStop(0.25, '#d97706');
      bezelGrad.addColorStop(0.5, '#fef9c3');
      bezelGrad.addColorStop(0.75, '#b45309');
      bezelGrad.addColorStop(1, '#78350f');

      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, TAU);
      ctx.fillStyle = bezelGrad;
      ctx.fill();

      // Inner bezel bevel
      ctx.beginPath();
      ctx.arc(cx, cy, innerR + 2, 0, TAU);
      ctx.fillStyle = '#090d16';
      ctx.fill();

      // 3. 24 Alternating LED Bulbs (Gold / Emerald / Ruby) + Metallic Rivets
      const bulbCount = 24;
      const bulbRingR = outerR - rimWidth * 0.5;
      const chasePhase = Math.floor(now / (isSpinning ? 95 : 320));
      const ledColors = ['#fde047', '#34d399', '#fb7185'];

      for (let b = 0; b < bulbCount; b++) {
        const ba = (b / bulbCount) * TAU - Math.PI / 2;
        const bx = cx + Math.cos(ba) * bulbRingR;
        const by = cy + Math.sin(ba) * bulbRingR;
        const color = ledColors[b % ledColors.length];
        const isLit = ((b + chasePhase) % 2) === 0;

        // Metallic socket rivet
        ctx.beginPath();
        ctx.arc(bx, by, rimWidth * 0.28, 0, TAU);
        ctx.fillStyle = '#451a03';
        ctx.fill();

        // LED bulb
        ctx.beginPath();
        ctx.arc(bx, by, rimWidth * 0.21, 0, TAU);
        if (isLit) {
          ctx.shadowColor = color;
          ctx.shadowBlur = 10;
          ctx.fillStyle = color;
        } else {
          ctx.shadowBlur = 0;
          ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
        }
        ctx.fill();
        ctx.shadowBlur = 0;

        // Specular dot
        ctx.beginPath();
        ctx.arc(bx - 1, by - 1, rimWidth * 0.06, 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fill();
      }

      // 4. Wheel Slices
      for (let i = 0; i < n; i++) {
        const seg = segments[i];
        const startA = wheelAngle + i * sliceAngle;
        const endA = startA + sliceAngle;
        const midA = startA + sliceAngle / 2;
        const baseColor = seg.color || (i % 2 === 0 ? '#065f46' : '#1e293b');

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, innerR, startA, endA);
        ctx.closePath();

        const sliceGrad = ctx.createRadialGradient(cx, cy, hubR * 0.6, cx, cy, innerR);
        sliceGrad.addColorStop(0, shadeColor(baseColor, 0.75));
        sliceGrad.addColorStop(0.55, baseColor);
        sliceGrad.addColorStop(1, shadeColor(baseColor, 0.52));
        ctx.fillStyle = sliceGrad;
        ctx.fill();

        // Winning slice highlight
        if (i === winIndex && winGlow > 0) {
          ctx.fillStyle = `rgba(253, 224, 71, ${(winGlow * 0.28).toFixed(3)})`;
          ctx.fill();
        }

        // Golden divider line
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(startA) * innerR, cy + Math.sin(startA) * innerR);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
        ctx.stroke();

        // Readable radial outward-facing text (never upside down)
        const normMid = normAngle(midA);
        const flipText = Math.cos(normMid) < 0;
        const textR = innerR * 0.87;
        const iconR = innerR * 0.56;
        const label = String(seg.label || '');
        const icon = pickSegmentIcon(seg);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(flipText ? midA + Math.PI : midA);

        const fontSize = Math.max(10, Math.round(logicalSize * 0.032));
        ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fef9c3';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 4;

        if (flipText) {
          ctx.textAlign = 'left';
          ctx.fillText(label, -textR, 0, innerR * 0.44);
          ctx.font = `${Math.round(fontSize * 1.25)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(icon, -iconR * 0.72, 0);
        } else {
          ctx.textAlign = 'right';
          ctx.fillText(label, textR, 0, innerR * 0.44);
          ctx.font = `${Math.round(fontSize * 1.25)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(icon, iconR * 0.72, 0);
        }
        ctx.restore();
      }

      // 5. Golden Rim Pins at slice vertices
      for (let i = 0; i < n; i++) {
        const pinA = wheelAngle + i * sliceAngle;
        const px = cx + Math.cos(pinA) * (innerR - 6);
        const py = cy + Math.sin(pinA) * (innerR - 6);
        ctx.beginPath();
        ctx.arc(px, py, 4.2, 0, TAU);
        ctx.fillStyle = '#fef08a';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#78350f';
        ctx.stroke();
      }

      // 6. 3D Metallic Gold Central Hub with embossed 'X'
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 14;
      const hubGrad = ctx.createRadialGradient(cx - hubR * 0.3, cy - hubR * 0.3, 2, cx, cy, hubR);
      hubGrad.addColorStop(0, '#fef9c3');
      hubGrad.addColorStop(0.45, '#f59e0b');
      hubGrad.addColorStop(0.85, '#92400e');
      hubGrad.addColorStop(1, '#451a03');
      ctx.beginPath();
      ctx.arc(cx, cy, hubR, 0, TAU);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#fde68a';
      ctx.stroke();
      ctx.restore();

      // Inner dark medallion + embossed X
      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.72, 0, TAU);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(245, 184, 46, 0.7)';
      ctx.stroke();

      ctx.save();
      ctx.font = `900 ${Math.round(hubR * 0.85)}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fde047';
      ctx.shadowColor = 'rgba(245, 184, 46, 0.65)';
      ctx.shadowBlur = 8;
      ctx.fillText('X', cx, cy + 1);
      ctx.restore();

      // 7. Articulated 3D Top Pointer
      drawPointer(cx, cy, outerR);

      ctx.restore();

      rafId = requestAnimationFrame(drawFrame);
    }

    function spinToSegment(segmentId, onComplete) {
      if (isSpinning) return;
      let idx = segments.findIndex((s) => s.id === segmentId);
      if (idx < 0) idx = 0;

      winIndex = idx;
      winGlow = 0;
      const centerLocal = (idx + 0.5) * sliceAngle;
      const targetMod = -Math.PI / 2 - centerLocal;
      let delta = ((targetMod - wheelAngle) % TAU + TAU) % TAU;
      if (delta < 0.2) delta += TAU;

      spinFrom = wheelAngle;
      spinTo = wheelAngle + 7 * TAU + delta;
      spinDuration = 4400;
      spinStart = performance.now();
      spinCallback = typeof onComplete === 'function' ? onComplete : null;
      lastPinSlot = Math.floor((wheelAngle + Math.PI / 2) / sliceAngle);
      isSpinning = true;
      window.OrbiaSound?.spin();
    }

    function onCanvasClick() {
      if (canSpin && !isSpinning && onSpin) {
        onSpin();
      }
    }

    canvas.addEventListener('click', onCanvasClick);
    rafId = requestAnimationFrame(drawFrame);

    return {
      spinToSegment,
      setCanSpin(val) {
        canSpin = Boolean(val);
        canvas.style.cursor = canSpin ? 'pointer' : 'default';
      },
      destroy() {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        canvas.removeEventListener('click', onCanvasClick);
        container.innerHTML = '';
      },
    };
  }

  window.OrbiaWheel3D = { mount };
})();
