/* ============================================================================
   Orbia Casino v7 — 3D Circular Carousel (Vanilla JS port of solid-bits)
   Exposes: window.OrbiaCircularCarousel = { mount(container, options) }
   Presets: 'cylinder' | 'orbit' | 'wheel' | 'panorama'
   ============================================================================ */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const DEG = 180 / Math.PI;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function normAngle(rad) {
    let a = rad % TAU;
    if (a > Math.PI) a -= TAU;
    if (a < -Math.PI) a += TAU;
    return a;
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function parseAspect(ar) {
    if (typeof ar === 'number' && ar > 0) return ar;
    if (typeof ar === 'string' && ar.includes('/')) {
      const [w, h] = ar.split('/').map(Number);
      if (w > 0 && h > 0) return w / h;
    }
    const n = Number(ar);
    return n > 0 ? n : 0.75;
  }

  function injectFallbackStyles() {
    if (document.getElementById('orbia-cc-base-css')) return;
    const style = document.createElement('style');
    style.id = 'orbia-cc-base-css';
    style.textContent = `
      .circular-carousel{position:relative;width:100%;user-select:none;-webkit-user-select:none}
      .circular-carousel__view{position:relative;width:100%;overflow:hidden;touch-action:pan-y;cursor:grab}
      .circular-carousel__view.is-dragging{cursor:grabbing}
      .circular-carousel__stage{position:relative;width:100%;height:100%;transform-style:preserve-3d;display:flex;align-items:center;justify-content:center}
      .circular-carousel__camera{position:relative;width:0;height:0;transform-style:preserve-3d}
      .circular-carousel__ring{position:relative;width:0;height:0;transform-style:preserve-3d}
      .circular-carousel__card{position:absolute;left:0;top:0;transform-style:preserve-3d;backface-visibility:hidden;-webkit-backface-visibility:hidden;outline:none}
      .circular-carousel__tile{position:relative;width:100%;height:100%;border-radius:16px;overflow:hidden;border:1px solid rgba(245,184,46,.32);background:#0c111d;box-shadow:0 18px 40px rgba(0,0,0,.55);transition:border-color .25s ease,box-shadow .25s ease}
      .circular-carousel__card.is-active .circular-carousel__tile,.circular-carousel__card:hover .circular-carousel__tile{border-color:rgba(245,184,46,.8);box-shadow:0 22px 50px rgba(0,0,0,.7),0 0 24px rgba(245,184,46,.22)}
      .circular-carousel__frame{position:relative;width:100%;height:100%}
      .circular-carousel__photo{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
      .circular-carousel__shade{position:absolute;inset:0;background:radial-gradient(circle at 50% 25%,transparent 35%,rgba(5,8,16,.72) 100%);opacity:calc(var(--cc-depth,0) * .85);pointer-events:none}
      .circular-carousel__badge{position:absolute;top:10px;left:10px;z-index:2;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;background:linear-gradient(135deg,#fde047,#d97706);color:#140c02;box-shadow:0 4px 12px rgba(0,0,0,.4)}
      .circular-carousel__card-meta{position:absolute;left:0;right:0;bottom:0;z-index:2;padding:28px 12px 12px;background:linear-gradient(to top,rgba(6,9,17,.96) 20%,rgba(6,9,17,.65) 65%,transparent);display:flex;flex-direction:column;gap:2px}
      .circular-carousel__card-title{font-size:14px;font-weight:700;color:#fef3c7;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .circular-carousel__card-sub{font-size:11px;color:rgba(226,232,240,.75);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .circular-carousel__caption{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;padding:10px 14px;border-radius:14px;background:rgba(15,23,42,.65);border:1px solid rgba(245,184,46,.18)}
      .circular-carousel__digits{display:inline-flex;align-items:center;font-variant-numeric:tabular-nums;font-weight:700;color:#f5b82e;font-size:15px;line-height:22px;height:22px}
      .circular-carousel__reel-wrap{position:relative;height:22px;overflow:hidden;width:11px}
      .circular-carousel__reel{display:flex;flex-direction:column;transition:transform .42s cubic-bezier(.22,1,.36,1)}
      .circular-carousel__reel span{display:block;height:22px;line-height:22px;text-align:center}
      .circular-carousel__digits-sep{opacity:.5;margin:0 4px;font-size:12px;color:#cbd5e1}
      .circular-carousel__digits-total{opacity:.65;font-size:12px;color:#cbd5e1}
      .circular-carousel__caption-info{flex:1;min-width:0;display:flex;align-items:center;gap:10px}
      .circular-carousel__caption-title{font-size:14px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .circular-carousel__caption-sub{font-size:12px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .circular-carousel__nav{display:flex;align-items:center;gap:6px}
      .circular-carousel__nav-btn{width:32px;height:32px;border-radius:50%;border:1px solid rgba(245,184,46,.3);background:rgba(15,23,42,.85);color:#fde68a;cursor:pointer;display:grid;place-items:center;font-size:15px;transition:background .2s,border-color .2s,transform .15s}
      .circular-carousel__nav-btn:hover{background:rgba(245,184,46,.18);border-color:#f5b82e;transform:scale(1.06)}
    `;
    document.head.appendChild(style);
  }

  function createDigitsHTML(total) {
    const digits = '0123456789'.split('').map((d) => `<span>${d}</span>`).join('');
    const totalStr = String(total).padStart(2, '0');
    return `
      <div class="circular-carousel__digits" aria-label="Item atual">
        <div class="circular-carousel__reel-wrap"><div class="circular-carousel__reel" data-digit="tens">${digits}</div></div>
        <div class="circular-carousel__reel-wrap"><div class="circular-carousel__reel" data-digit="ones">${digits}</div></div>
        <span class="circular-carousel__digits-sep">/</span>
        <span class="circular-carousel__digits-total">${totalStr}</span>
      </div>`;
  }

  function mount(container, options = {}) {
    if (!container) return { destroy() {} };

    injectFallbackStyles();

    const items = Array.isArray(options.items) ? options.items.slice() : [];
    if (!items.length) {
      container.innerHTML = '';
      return { destroy() {} };
    }

    const opts = {
      preset: options.preset || 'cylinder', // 'cylinder' | 'orbit' | 'wheel' | 'panorama'
      intro: options.intro || 'spin',       // 'spin' | 'rise' | 'assemble' | 'none'
      autoplay: options.autoplay || 'drift', // 'drift' | 'step' | 'off'
      speed: Number.isFinite(options.speed) ? options.speed : 1,
      cardWidth: Number.isFinite(options.cardWidth) ? options.cardWidth : 200,
      aspectRatio: parseAspect(options.aspectRatio || 0.74),
      gap: Number.isFinite(options.gap) ? options.gap : 18,
      curve: Number.isFinite(options.curve) ? options.curve : 1,
      tilt: Number.isFinite(options.tilt) ? options.tilt : null,
      perspective: Number.isFinite(options.perspective) ? options.perspective : 1150,
      draggable: options.draggable !== false,
      snap: options.snap !== undefined ? Boolean(options.snap) : options.autoplay === 'step',
      pauseOnHover: options.pauseOnHover !== false,
      parallax: options.parallax !== undefined ? options.parallax : true,
      depthFade: options.depthFade !== false,
      captions: options.captions !== false,
      onItemClick: typeof options.onItemClick === 'function' ? options.onItemClick : null,
    };

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const n = items.length;
    const stepAngle = TAU / n;

    // State
    let rotation = 0; // current ring angle (radians)
    let targetRotation = 0;
    let velocity = 0;
    let activeIndex = 0;
    let isDragging = false;
    let dragStartX = 0;
    let dragLastX = 0;
    let dragLastTime = 0;
    let dragMoved = 0;
    let isHovered = false;
    let isVisible = true;
    let destroyed = false;
    let rafId = 0;
    let lastFrameTime = performance.now();
    let stepAccumulator = 0;

    // Pointer parallax
    let targetCamX = 0;
    let targetCamY = 0;
    let camX = 0;
    let camY = 0;

    // Intro animation progress (0 -> 1)
    let introProgress = opts.intro === 'none' || reducedMotion ? 1 : 0;
    const introDuration = opts.intro === 'spin' ? 1200 : 950;
    const introStart = performance.now();

    // Responsive geometry
    let containerWidth = container.clientWidth || 960;
    let effCardW = opts.cardWidth;
    let effCardH = Math.round(effCardW / opts.aspectRatio);
    let radius = 420;

    function computeGeometry() {
      containerWidth = container.clientWidth || 960;
      const maxCard = containerWidth < 520 ? Math.min(156, containerWidth * 0.44) : containerWidth < 820 ? 176 : opts.cardWidth;
      effCardW = Math.round(maxCard);
      effCardH = Math.round(effCardW / opts.aspectRatio);

      const circumference = n * (effCardW + opts.gap);
      const baseRadius = Math.max(effCardW * 1.35, circumference / TAU);
      radius = baseRadius / clamp(opts.curve, 0.45, 2.2);

      if (opts.preset === 'wheel') {
        radius = Math.max(effCardH * 1.3, (n * (effCardW + opts.gap)) / TAU);
      } else if (opts.preset === 'panorama') {
        radius = baseRadius * 1.25;
      }

      const viewH = opts.preset === 'wheel'
        ? Math.round(radius * 1.25 + effCardH * 0.65)
        : Math.round(effCardH + (containerWidth < 520 ? 74 : 96));

      viewEl.style.height = `${viewH}px`;
      viewEl.style.perspective = `${opts.perspective}px`;
      cardEls.forEach((el) => {
        el.style.width = `${effCardW}px`;
        el.style.height = `${effCardH}px`;
        el.style.marginLeft = `${-effCardW / 2}px`;
        el.style.marginTop = `${-effCardH / 2}px`;
      });
    }

    // Build DOM
    container.innerHTML = `
      <div class="circular-carousel circular-carousel--${escHtml(opts.preset)}">
        <div class="circular-carousel__view">
          <div class="circular-carousel__stage">
            <div class="circular-carousel__camera">
              <div class="circular-carousel__ring">
                ${items
                  .map((item, idx) => {
                    const badgeHtml = item.badge
                      ? `<span class="circular-carousel__badge">${escHtml(item.badge)}</span>`
                      : '';
                    const subHtml = item.subtitle
                      ? `<span class="circular-carousel__card-sub">${escHtml(item.subtitle)}</span>`
                      : '';
                    return `
                      <div class="circular-carousel__card" data-index="${idx}" role="button" tabindex="0" aria-label="${escHtml(item.title || `Item ${idx + 1}`)}">
                        <div class="circular-carousel__tile">
                          <div class="circular-carousel__frame">
                            <img class="circular-carousel__photo" src="${escHtml(item.src || '')}" alt="${escHtml(item.title || '')}" loading="lazy" draggable="false" />
                            <div class="circular-carousel__shade"></div>
                            ${badgeHtml}
                            <div class="circular-carousel__card-meta">
                              <span class="circular-carousel__card-title">${escHtml(item.title || '')}</span>
                              ${subHtml}
                            </div>
                          </div>
                        </div>
                      </div>`;
                  })
                  .join('')}
              </div>
            </div>
          </div>
        </div>
        ${
          opts.captions
            ? `<div class="circular-carousel__caption">
                ${createDigitsHTML(n)}
                <div class="circular-carousel__caption-info">
                  <span class="circular-carousel__caption-title"></span>
                  <span class="circular-carousel__caption-sub"></span>
                </div>
                <div class="circular-carousel__nav">
                  <button type="button" class="circular-carousel__nav-btn" data-nav="prev" aria-label="Anterior">‹</button>
                  <button type="button" class="circular-carousel__nav-btn" data-nav="next" aria-label="Próximo">›</button>
                </div>
              </div>`
            : ''
        }
      </div>`;

    const viewEl = container.querySelector('.circular-carousel__view');
    const cameraEl = container.querySelector('.circular-carousel__camera');
    const ringEl = container.querySelector('.circular-carousel__ring');
    const cardEls = Array.from(container.querySelectorAll('.circular-carousel__card'));
    const shadeEls = cardEls.map((c) => c.querySelector('.circular-carousel__shade'));
    const tensReel = container.querySelector('[data-digit="tens"]');
    const onesReel = container.querySelector('[data-digit="ones"]');
    const capTitleEl = container.querySelector('.circular-carousel__caption-title');
    const capSubEl = container.querySelector('.circular-carousel__caption-sub');

    computeGeometry();

    function updateCaption(idx) {
      if (!opts.captions) return;
      const num = idx + 1;
      const tens = Math.floor(num / 10) % 10;
      const ones = num % 10;
      if (tensReel) tensReel.style.transform = `translate3d(0, ${-tens * 22}px, 0)`;
      if (onesReel) onesReel.style.transform = `translate3d(0, ${-ones * 22}px, 0)`;
      const item = items[idx] || {};
      if (capTitleEl) capTitleEl.textContent = item.title || '';
      if (capSubEl) capSubEl.textContent = item.subtitle || item.badge || '';
    }

    updateCaption(0);

    function getNearestIndex(rot) {
      const raw = Math.round(-rot / stepAngle);
      return ((raw % n) + n) % n;
    }

    function goTo(index) {
      const targetIdx = ((index % n) + n) % n;
      const currentNearest = Math.round(-rotation / stepAngle);
      const currentMod = ((currentNearest % n) + n) % n;
      let delta = targetIdx - currentMod;
      if (delta > n / 2) delta -= n;
      if (delta < -n / 2) delta += n;
      targetRotation = -(currentNearest + delta) * stepAngle;
      velocity = 0;
    }

    function render(now) {
      if (destroyed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      // Intro easing
      if (introProgress < 1) {
        introProgress = clamp((now - introStart) / introDuration, 0, 1);
      }
      const easeIntro = 1 - Math.pow(1 - introProgress, 3);
      const introSpinOffset = opts.intro === 'spin' ? (1 - easeIntro) * Math.PI * 1.15 : 0;
      const introRiseY = opts.intro === 'rise' ? (1 - easeIntro) * 90 : 0;
      const introAssemble = opts.intro === 'assemble' ? 0.35 + 0.65 * easeIntro : 1;

      // Autoplay & Physics
      const canAutoplay = !reducedMotion && !isDragging && !(opts.pauseOnHover && isHovered);
      if (canAutoplay && opts.autoplay === 'drift') {
        const driftVel = -0.18 * opts.speed;
        rotation += driftVel * dt;
        targetRotation = rotation;
      } else if (canAutoplay && opts.autoplay === 'step') {
        stepAccumulator += dt * opts.speed;
        if (stepAccumulator >= 3.0) {
          stepAccumulator = 0;
          goTo(activeIndex + 1);
        }
        rotation = lerp(rotation, targetRotation, 1 - Math.exp(-7 * dt));
      } else if (!isDragging) {
        if (Math.abs(velocity) > 0.0005) {
          rotation += velocity * dt;
          velocity *= Math.exp(-4.2 * dt);
          targetRotation = rotation;
        } else if (opts.snap) {
          const snapped = Math.round(rotation / stepAngle) * stepAngle;
          rotation = lerp(rotation, snapped, 1 - Math.exp(-8 * dt));
        } else {
          rotation = lerp(rotation, targetRotation, 1 - Math.exp(-8 * dt));
        }
      }

      // Camera parallax
      const parallaxEnabled = opts.parallax && !reducedMotion;
      if (parallaxEnabled) {
        camX = lerp(camX, targetCamX, 1 - Math.exp(-6 * dt));
        camY = lerp(camY, targetCamY, 1 - Math.exp(-6 * dt));
      } else {
        camX = 0;
        camY = 0;
      }

      const defaultTilt =
        opts.tilt !== null
          ? opts.tilt
          : opts.preset === 'orbit'
            ? 14
            : opts.preset === 'cylinder'
              ? 6
              : opts.preset === 'panorama'
                ? 3
                : 0;

      cameraEl.style.transform = `translate3d(0, ${introRiseY.toFixed(1)}px, 0) rotateX(${(-defaultTilt + camY).toFixed(2)}deg) rotateY(${camX.toFixed(2)}deg)`;

      const effRot = rotation + introSpinOffset;
      const rEff = radius * introAssemble;

      // Active index tracking
      const newActive = getNearestIndex(rotation);
      if (newActive !== activeIndex) {
        activeIndex = newActive;
        updateCaption(activeIndex);
      }

      // Position cards per preset
      for (let i = 0; i < n; i++) {
        const card = cardEls[i];
        const shade = shadeEls[i];
        const baseA = i * stepAngle;
        const worldA = normAngle(baseA + effRot);
        const absA = Math.abs(worldA);
        const depth = clamp(absA / Math.PI, 0, 1); // 0 = front, 1 = back

        let tf = '';
        let opacity = 1;

        if (opts.preset === 'wheel') {
          const x = Math.sin(worldA) * rEff;
          const y = -Math.cos(worldA) * rEff + rEff * 0.55;
          const z = -depth * 140;
          tf = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateZ(${(worldA * DEG * 0.45).toFixed(2)}deg)`;
          opacity = opts.depthFade ? clamp(1 - depth * 0.55, 0.35, 1) : 1;
        } else if (opts.preset === 'orbit') {
          const x = Math.sin(worldA) * rEff;
          const z = (Math.cos(worldA) - 1) * rEff;
          const y = Math.sin(worldA) * 26;
          tf = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateY(${(worldA * DEG).toFixed(2)}deg)`;
          opacity = opts.depthFade ? clamp(1 - Math.pow(depth, 1.35) * 0.72, 0.2, 1) : 1;
        } else if (opts.preset === 'panorama') {
          const x = Math.sin(worldA) * rEff;
          const z = (Math.cos(worldA) - 1) * rEff * 0.85;
          tf = `translate3d(${x.toFixed(1)}px, 0px, ${z.toFixed(1)}px) rotateY(${(-worldA * DEG * 0.85).toFixed(2)}deg)`;
          opacity = opts.depthFade ? clamp(1 - Math.pow(depth, 1.4) * 0.75, 0.18, 1) : 1;
        } else {
          // 'cylinder' (default)
          const x = Math.sin(worldA) * rEff;
          const z = (Math.cos(worldA) - 1) * rEff;
          tf = `translate3d(${x.toFixed(1)}px, 0px, ${z.toFixed(1)}px) rotateY(${(worldA * DEG).toFixed(2)}deg)`;
          opacity = opts.depthFade ? clamp(1 - Math.pow(depth, 1.3) * 0.68, 0.22, 1) : 1;
        }

        const scale = opts.intro === 'assemble' ? 0.75 + 0.25 * easeIntro : 1;
        card.style.transform = `${tf} scale(${scale.toFixed(3)})`;
        card.style.opacity = opacity.toFixed(3);
        card.style.zIndex = String(Math.round((1 - depth) * 100));
        card.classList.toggle('is-active', i === activeIndex);
        if (shade && opts.depthFade) {
          shade.style.setProperty('--cc-depth', depth.toFixed(3));
        }
      }

      if (isVisible) {
        rafId = requestAnimationFrame(render);
      } else {
        rafId = 0;
      }
    }

    function startLoop() {
      if (!rafId && !destroyed && isVisible) {
        lastFrameTime = performance.now();
        rafId = requestAnimationFrame(render);
      }
    }

    // Pointer / Drag handlers
    function onPointerDown(e) {
      if (!opts.draggable || e.button > 1) return;
      isDragging = true;
      dragStartX = e.clientX;
      dragLastX = e.clientX;
      dragLastTime = performance.now();
      dragMoved = 0;
      velocity = 0;
      viewEl.classList.add('is-dragging');
    }

    function onPointerMove(e) {
      if (opts.parallax && !reducedMotion) {
        const rect = viewEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          const strength = typeof opts.parallax === 'number' ? opts.parallax : 6;
          targetCamX = clamp(nx * strength, -12, 12);
          targetCamY = clamp(-ny * (strength * 0.6), -8, 8);
        }
      }

      if (!isDragging) return;
      const now = performance.now();
      const dx = e.clientX - dragLastX;
      dragMoved += Math.abs(dx);
      const dt = Math.max(0.004, (now - dragLastTime) / 1000);
      const dAngle = dx / Math.max(180, radius * 0.95);
      rotation += dAngle;
      targetRotation = rotation;
      velocity = clamp(dAngle / dt, -8, 8);
      dragLastX = e.clientX;
      dragLastTime = now;
    }

    function onPointerUp() {
      if (!isDragging) return;
      isDragging = false;
      viewEl.classList.remove('is-dragging');
    }

    function onMouseEnter() {
      isHovered = true;
    }

    function onMouseLeave() {
      isHovered = false;
      targetCamX = 0;
      targetCamY = 0;
      if (isDragging) onPointerUp();
    }

    function onCardClick(e) {
      if (dragMoved > 8) return;
      const card = e.target.closest('.circular-carousel__card');
      if (!card) return;
      const idx = Number(card.dataset.index);
      const item = items[idx];
      if (!item) return;
      window.OrbiaSound?.click();
      if (opts.onItemClick) {
        opts.onItemClick(item, idx);
      } else {
        goTo(idx);
      }
    }

    function onKeyDown(e) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goTo(activeIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goTo(activeIndex + 1);
      } else if (e.key === 'Enter' || e.key === ' ') {
        const card = e.target.closest('.circular-carousel__card');
        if (card) {
          e.preventDefault();
          const idx = Number(card.dataset.index);
          if (opts.onItemClick && items[idx]) opts.onItemClick(items[idx], idx);
        }
      }
    }

    function onNavClick(e) {
      const btn = e.target.closest('[data-nav]');
      if (!btn) return;
      window.OrbiaSound?.click();
      if (btn.dataset.nav === 'prev') goTo(activeIndex - 1);
      else goTo(activeIndex + 1);
    }

    viewEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    viewEl.addEventListener('mouseenter', onMouseEnter);
    viewEl.addEventListener('mouseleave', onMouseLeave);
    ringEl.addEventListener('click', onCardClick);
    container.addEventListener('keydown', onKeyDown);
    const navEl = container.querySelector('.circular-carousel__nav');
    if (navEl) navEl.addEventListener('click', onNavClick);

    // Observers
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => computeGeometry());
      ro.observe(container);
    }

    let io = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          isVisible = Boolean(entry && entry.isIntersecting);
          if (isVisible) startLoop();
        },
        { threshold: 0.05 }
      );
      io.observe(container);
    }

    startLoop();

    return {
      goTo,
      next: () => goTo(activeIndex + 1),
      prev: () => goTo(activeIndex - 1),
      getActiveIndex: () => activeIndex,
      destroy() {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        if (io) io.disconnect();
        viewEl.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        viewEl.removeEventListener('mouseenter', onMouseEnter);
        viewEl.removeEventListener('mouseleave', onMouseLeave);
        ringEl.removeEventListener('click', onCardClick);
        container.removeEventListener('keydown', onKeyDown);
        if (navEl) navEl.removeEventListener('click', onNavClick);
        container.innerHTML = '';
      },
    };
  }

  window.OrbiaCircularCarousel = { mount };
})();
