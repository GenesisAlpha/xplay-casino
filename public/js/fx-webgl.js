/* ============================================================================
   Orbia Casino v4 — ReactBits-inspired WebGL2 Lightfall, Snow Particles & FX
   Zero external dependencies · Pauses on hidden tab · Honors reduced-motion
   ============================================================================ */
(function () {
  'use strict';

  const SNOW_KEY = 'orbia_snow';
  const prefersReduced = () =>
    Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function compileShader(gl, type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('[OrbiaFX] shader error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function createProgram(gl, vsSource, fsSource) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[OrbiaFX] link error:', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  // ---------------------------------------------------------------------------
  // 1. Lightfall Background (ReactBits Lightfall WebGL2 shader — luxury gold palette)
  // ---------------------------------------------------------------------------
  function mountLightfall(canvas) {
    if (!canvas || prefersReduced()) return { destroy() {} };

    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
    if (!gl) {
      return mountLightfall2D(canvas);
    }

    const vs = `#version 300 es
      in vec2 aPos;
      out vec2 vUv;
      void main() {
        vUv = aPos * 0.5 + 0.5;
        gl_Position = vec4(aPos, 0.0, 1.0);
      }`;

    const fs = `#version 300 es
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      uniform float uTime;
      uniform vec2 uRes;

      float hash(float n) { return fract(sin(n) * 43758.5453123); }

      void main() {
        vec2 uv = vUv;
        float aspect = uRes.x / max(uRes.y, 1.0);
        vec3 col = vec3(0.0);
        float alpha = 0.0;

        vec3 palette[5];
        palette[0] = vec3(0.96, 0.72, 0.18); // gold #f5b82e
        palette[1] = vec3(0.98, 0.57, 0.24); // amber #fb923c
        palette[2] = vec3(0.86, 0.15, 0.15); // ruby #dc2626
        palette[3] = vec3(0.06, 0.73, 0.51); // emerald #10b981
        palette[4] = vec3(0.99, 0.90, 0.54); // champagne #fde68a

        for (int i = 0; i < 18; i++) {
          float fi = float(i);
          float h1 = hash(fi * 17.31 + 1.1);
          float h2 = hash(fi * 43.17 + 2.7);
          float h3 = hash(fi * 91.53 + 4.3);

          float x = h1 + sin(uTime * 0.18 + fi * 1.7) * 0.03;
          float speed = 0.16 + h2 * 0.34;
          float yHead = 1.35 - fract(uTime * speed + h3) * 1.85;
          float len = 0.24 + h2 * 0.38;
          float width = (0.0022 + h3 * 0.0042) / max(aspect * 0.65, 0.6);

          float dx = abs(uv.x - x);
          float beam = exp(-dx / width);
          float along = (yHead - uv.y) / len;
          float trail = smoothstep(-0.08, 0.08, along) * exp(-max(along, 0.0) * 2.5);
          float headGlow = exp(-length(vec2((uv.x - x) * aspect, uv.y - yHead) * 16.0)) * 0.65;

          float intensity = (beam * trail * 0.42 + headGlow * 0.26) * (0.55 + 0.45 * sin(uTime * 1.2 + fi * 2.4));
          vec3 c = palette[i % 5];
          col += c * intensity;
          alpha += intensity * 0.75;
        }

        // Soft top ambient golden aura
        float topAura = smoothstep(0.15, 1.0, uv.y) * exp(-abs(uv.x - 0.62) * 1.9) * 0.16;
        col += vec3(0.96, 0.72, 0.18) * topAura;
        alpha = clamp(alpha + topAura * 0.5, 0.0, 0.78);

        fragColor = vec4(col, alpha);
      }`;

    const prog = createProgram(gl, vs, fs);
    if (!prog) return mountLightfall2D(canvas);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(prog, 'aPos');
    const timeLoc = gl.getUniformLocation(prog, 'uTime');
    const resLoc = gl.getUniformLocation(prog, 'uRes');

    gl.useProgram(prog);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    let raf = 0;
    let alive = true;
    const start = performance.now();

    function resize() {
      const rect = canvas.parentElement ? canvas.parentElement.getBoundingClientRect() : canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    }

    function frame(now) {
      if (!alive) return;
      if (!document.hidden) {
        resize();
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(prog);
        gl.uniform1f(timeLoc, (now - start) * 0.001);
        gl.uniform2f(resLoc, canvas.width, canvas.height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      raf = requestAnimationFrame(frame);
    }

    resize();
    raf = requestAnimationFrame(frame);
    window.addEventListener('resize', resize);

    return {
      destroy() {
        alive = false;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
        gl.deleteBuffer(buf);
        gl.deleteProgram(prog);
      },
    };
  }

  function mountLightfall2D(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return { destroy() {} };
    const colors = ['#f5b82e', '#fb923c', '#dc2626', '#10b981', '#fde68a'];
    const streaks = Array.from({ length: 14 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      len: 70 + Math.random() * 110,
      speed: 0.0018 + Math.random() * 0.0032,
      color: colors[i % colors.length],
    }));
    let raf = 0;
    let alive = true;
    function resize() {
      const r = canvas.parentElement?.getBoundingClientRect() || { width: 800, height: 420 };
      canvas.width = Math.max(1, r.width);
      canvas.height = Math.max(1, r.height);
    }
    function tick() {
      if (!alive) return;
      if (!document.hidden) {
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        for (const s of streaks) {
          s.y += s.speed;
          if (s.y > 1.3) { s.y = -0.25; s.x = Math.random(); }
          const px = s.x * w;
          const py = s.y * h;
          const g = ctx.createLinearGradient(px, py - s.len, px, py);
          g.addColorStop(0, 'rgba(0,0,0,0)');
          g.addColorStop(1, s.color);
          ctx.globalAlpha = 0.25;
          ctx.fillStyle = g;
          ctx.fillRect(px - 1.5, py - s.len, 3, s.len);
        }
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(tick);
    }
    resize();
    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    return {
      destroy() {
        alive = false;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 2. Snow Particles (ReactBits preset=snow: 1400 desktop / 420 mobile, base 55,
  //    glow 0.2, twinkle 0, drift down, driftSpeed 0.8, alphaParticles, no rotation)
  // ---------------------------------------------------------------------------
  function mountSnow(canvas) {
    if (!canvas) return { setEnabled() {}, isEnabled: () => false, destroy() {} };

    let enabled = localStorage.getItem(SNOW_KEY) !== '0' && !prefersReduced();
    let raf = 0;
    let alive = true;
    const bursts = [];

    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
    const useWebGL = Boolean(gl);

    const isMobile = () => window.innerWidth < 768;
    const count = isMobile() ? 420 : 1400;
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      seeds[i * 4 + 0] = Math.random();           // x [0..1]
      seeds[i * 4 + 1] = Math.random();           // y offset [0..1]
      seeds[i * 4 + 2] = 0.25 + Math.random() * 0.95; // depth/size/speed scale
      seeds[i * 4 + 3] = Math.random() * Math.PI * 2; // sway phase
    }

    let prog = null;
    let buf = null;
    let uTime = null;
    let uRes = null;
    let uBaseSize = null;
    let uDriftSpeed = null;
    let ctx2d = null;

    if (useWebGL) {
      const vs = `#version 300 es
        layout(location = 0) in vec4 aSeed;
        uniform float uTime;
        uniform vec2 uRes;
        uniform float uBaseSize;
        uniform float uDriftSpeed;
        out float vAlpha;
        out float vDepth;
        void main() {
          float depth = aSeed.z;
          float fallRate = uDriftSpeed * (0.045 + depth * 0.085);
          float y = 1.08 - fract(aSeed.y + uTime * fallRate) * 1.16;
          float sway = sin(uTime * (0.45 + depth * 0.35) + aSeed.w) * (0.012 + (1.0 - depth) * 0.015);
          float x = fract(aSeed.x + sway);
          vec2 clip = vec2(x * 2.0 - 1.0, y * 2.0 - 1.0);
          gl_Position = vec4(clip, 0.0, 1.0);
          float dprScale = clamp(uRes.x / 1280.0, 0.55, 1.25);
          gl_PointSize = clamp((uBaseSize * 0.145) * depth * dprScale, 1.8, 12.0);
          vAlpha = 0.22 + depth * 0.48;
          vDepth = depth;
        }`;
      const fs = `#version 300 es
        precision mediump float;
        in float vAlpha;
        in float vDepth;
        out vec4 fragColor;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c);
          if (d > 0.5) discard;
          float core = smoothstep(0.5, 0.08, d);
          float glow = exp(-d * 4.5) * 0.2;
          float a = (core + glow) * vAlpha;
          vec3 col = mix(vec3(0.88, 0.94, 1.0), vec3(1.0, 0.97, 0.88), step(0.88, vDepth));
          fragColor = vec4(col * a, a);
        }`;
      prog = createProgram(gl, vs, fs);
      if (prog) {
        buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
        uTime = gl.getUniformLocation(prog, 'uTime');
        uRes = gl.getUniformLocation(prog, 'uRes');
        uBaseSize = gl.getUniformLocation(prog, 'uBaseSize');
        uDriftSpeed = gl.getUniformLocation(prog, 'uDriftSpeed');
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        ctx2d = canvas.getContext('2d');
      }
    } else {
      ctx2d = canvas.getContext('2d');
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.floor(window.innerWidth * dpr));
      const h = Math.max(1, Math.floor(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (gl && prog) gl.viewport(0, 0, w, h);
    }

    const start = performance.now();
    function frame(now) {
      if (!alive) return;
      if (!enabled) {
        canvas.style.opacity = '0';
        return;
      }
      canvas.style.opacity = '0.6';
      if (!document.hidden) {
        const t = (now - start) * 0.001;
        if (gl && prog) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(prog);
          gl.uniform1f(uTime, t);
          gl.uniform2f(uRes, canvas.width, canvas.height);
          gl.uniform1f(uBaseSize, 55.0);
          gl.uniform1f(uDriftSpeed, 0.8);
          gl.drawArrays(gl.POINTS, 0, count);
        } else if (ctx2d) {
          const w = canvas.width, h = canvas.height;
          ctx2d.clearRect(0, 0, w, h);
          const drawCount = Math.min(count, 260);
          for (let i = 0; i < drawCount; i++) {
            const sx = seeds[i * 4];
            const sy = seeds[i * 4 + 1];
            const dp = seeds[i * 4 + 2];
            const ph = seeds[i * 4 + 3];
            const py = ((sy + t * 0.8 * (0.04 + dp * 0.08)) % 1.08) * h;
            const px = ((sx + Math.sin(t * 0.5 + ph) * 0.014) % 1) * w;
            ctx2d.fillStyle = `rgba(240,246,255,${0.2 + dp * 0.4})`;
            ctx2d.beginPath();
            ctx2d.arc(px, py, 1.2 + dp * 2.2, 0, Math.PI * 2);
            ctx2d.fill();
          }
        }
      }
      raf = requestAnimationFrame(frame);
    }

    function onClickSpark(ev) {
      if (!enabled || prefersReduced()) return;
      if (ev.target && ev.target.closest('button, a, input, select, textarea, iframe')) return;
      if (bursts.length > 4) return;
      const el = document.createElement('div');
      el.className = 'orbia-click-spark';
      el.style.left = `${ev.clientX}px`;
      el.style.top = `${ev.clientY}px`;
      document.body.appendChild(el);
      bursts.push(el);
      setTimeout(() => {
        el.remove();
        const idx = bursts.indexOf(el);
        if (idx >= 0) bursts.splice(idx, 1);
      }, 480);
    }

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('click', onClickSpark, { passive: true });
    if (enabled) raf = requestAnimationFrame(frame);
    else canvas.style.opacity = '0';

    return {
      isEnabled: () => enabled,
      setEnabled(next) {
        enabled = Boolean(next);
        localStorage.setItem(SNOW_KEY, enabled ? '1' : '0');
        cancelAnimationFrame(raf);
        if (enabled) {
          resize();
          raf = requestAnimationFrame(frame);
        } else {
          canvas.style.opacity = '0';
          if (gl && prog) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
          if (ctx2d) ctx2d.clearRect(0, 0, canvas.width, canvas.height);
        }
        return enabled;
      },
      destroy() {
        alive = false;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
        window.removeEventListener('click', onClickSpark);
        if (gl && buf) gl.deleteBuffer(buf);
        if (gl && prog) gl.deleteProgram(prog);
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 3. Spotlight Cards (ReactBits SpotlightCard mouse-tracking radial glow)
  // ---------------------------------------------------------------------------
  function initSpotlightCards(root = document) {
    root.querySelectorAll('.spotlight-card').forEach((card) => {
      if (card.dataset.spotBound) return;
      card.dataset.spotBound = '1';
      card.addEventListener('pointermove', (ev) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--spot-x', `${ev.clientX - rect.left}px`);
        card.style.setProperty('--spot-y', `${ev.clientY - rect.top}px`);
      }, { passive: true });
    });
  }

  // ---------------------------------------------------------------------------
  // 4. Celebrate Win (FallingCoins + ConfettiBurst inspired by casino-components)
  // ---------------------------------------------------------------------------
  function celebrateWin(container = document.body) {
    if (prefersReduced()) return;
    const host = document.createElement('div');
    host.className = 'orbia-celebration';
    const colors = ['#ffd363', '#f5b82e', '#34d399', '#fb923c', '#f87171', '#ffffff'];

    let html = '';
    for (let i = 0; i < 24; i++) {
      const left = 6 + Math.random() * 88;
      const delay = (Math.random() * 0.45).toFixed(2);
      const dur = (1.35 + Math.random() * 0.85).toFixed(2);
      const color = colors[i % colors.length];
      html += `<span class="orbia-confetti" style="left:${left}%;background:${color};animation-delay:${delay}s;animation-duration:${dur}s;--drift:${Math.round((Math.random() - 0.5) * 140)}px;"></span>`;
    }
    for (let i = 0; i < 12; i++) {
      const left = 12 + Math.random() * 76;
      const delay = (Math.random() * 0.35).toFixed(2);
      const dur = (1.2 + Math.random() * 0.6).toFixed(2);
      html += `<span class="orbia-coin" style="left:${left}%;animation-delay:${delay}s;animation-duration:${dur}s;">$</span>`;
    }
    host.innerHTML = html;
    (container || document.body).appendChild(host);
    setTimeout(() => host.remove(), 2600);
  }

  // ---------------------------------------------------------------------------
  // 5. CountUp (ReactBits CountUp easeOutExpo)
  // ---------------------------------------------------------------------------
  function countUp(el, from, to, durationMs = 1300, formatter = (v) => String(Math.round(v))) {
    if (!el) return;
    if (prefersReduced()) {
      el.textContent = formatter(to);
      return;
    }
    const start = performance.now();
    function step(now) {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
      el.textContent = formatter(from + (to - from) * eased);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------------------
  // 6. Sidebar Beams (ReactBits/SolidBits inspired Diagonal Laser Streaks)
  // ---------------------------------------------------------------------------
  function mountSidebarBeams(canvas) {
    if (!canvas || prefersReduced()) return { destroy() {} };

    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
    if (!gl) {
      return mountSidebarBeams2D(canvas);
    }

    const vs = `#version 300 es
      in vec2 aPos;
      out vec2 vUv;
      void main() {
        vUv = aPos * 0.5 + 0.5;
        gl_Position = vec4(aPos, 0.0, 1.0);
      }`;

    const fs = `#version 300 es
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      uniform float uTime;
      uniform vec2 uRes;

      float hash(float n) { return fract(sin(n) * 43758.5453123); }

      void main() {
        vec2 uv = vUv;
        float aspect = uRes.x / max(uRes.y, 1.0);
        vec2 p = vec2(uv.x * aspect, uv.y);

        // Diagonal rotated coordinate for sleek scratched light streaks
        float ang = -0.58;
        float ca = cos(ang), sa = sin(ang);
        vec2 r = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);

        vec3 col = vec3(0.0);
        float alpha = 0.0;

        vec3 gold = vec3(0.96, 0.72, 0.18);
        vec3 amber = vec3(0.98, 0.52, 0.16);
        vec3 emerald = vec3(0.06, 0.73, 0.51);
        vec3 ruby = vec3(0.86, 0.15, 0.22);

        for (int i = 0; i < 12; i++) {
          float fi = float(i);
          float h1 = hash(fi * 13.7 + 1.9);
          float h2 = hash(fi * 29.3 + 5.1);
          float wave = sin(r.y * 2.2 + uTime * (0.45 + h1 * 0.45) + fi) * 0.045;
          float pos = (h1 * 1.4 - 0.3) + wave + fract(uTime * (0.04 + h2 * 0.05) + h2) * 0.25 - 0.12;
          float d = abs(r.x - pos);
          float w = 0.0025 + h2 * 0.006;
          float streak = exp(-d / w);
          float pulse = 0.45 + 0.55 * sin(uTime * (0.9 + h1) + fi * 2.1);
          float sweep = smoothstep(0.0, 0.4, fract(r.y * 0.65 - uTime * (0.18 + h2 * 0.22) + h1));
          float fadeEdge = smoothstep(0.0, 0.2, uv.y) * smoothstep(1.0, 0.75, uv.y);

          vec3 c = (i % 4 == 0) ? gold : (i % 4 == 1) ? amber : (i % 4 == 2) ? emerald : ruby;
          float intensity = streak * pulse * (0.35 + 0.65 * sweep) * (0.45 + 0.55 * fadeEdge) * 0.28;
          col += c * intensity;
          alpha += intensity;
        }

        // Subtle animated vertical edge shimmer on the right border
        float edgeGlow = exp(-(1.0 - uv.x) * 28.0) * (0.16 + 0.1 * sin(uv.y * 6.0 - uTime * 1.8));
        col += gold * edgeGlow;
        alpha = clamp(alpha + edgeGlow, 0.0, 0.68);

        fragColor = vec4(col, alpha);
      }`;

    const prog = createProgram(gl, vs, fs);
    if (!prog) return mountSidebarBeams2D(canvas);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(prog, 'aPos');
    const timeLoc = gl.getUniformLocation(prog, 'uTime');
    const resLoc = gl.getUniformLocation(prog, 'uRes');

    gl.useProgram(prog);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    let raf = 0;
    let alive = true;
    const start = performance.now();

    function resize() {
      const rect = canvas.parentElement ? canvas.parentElement.getBoundingClientRect() : canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    }

    function frame(now) {
      if (!alive) return;
      if (!document.hidden) {
        resize();
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(prog);
        gl.uniform1f(timeLoc, (now - start) * 0.001);
        gl.uniform2f(resLoc, canvas.width, canvas.height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      raf = requestAnimationFrame(frame);
    }

    resize();
    raf = requestAnimationFrame(frame);

    return {
      destroy() {
        alive = false;
        cancelAnimationFrame(raf);
      },
    };
  }

  function mountSidebarBeams2D(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return { destroy() {} };
    let raf = 0;
    let alive = true;
    const streaks = Array.from({ length: 10 }, (_, i) => ({
      x: (i / 10) * 1.1,
      speed: 0.25 + (i % 4) * 0.12,
      color: ['#f5b82e', '#fb923c', '#10b981', '#ef4444'][i % 4],
      width: 1.5 + (i % 3) * 1.2,
    }));

    function frame(now) {
      if (!alive) return;
      if (!document.hidden) {
        const rect = canvas.parentElement ? canvas.parentElement.getBoundingClientRect() : canvas.getBoundingClientRect();
        const w = (canvas.width = Math.max(1, Math.floor(rect.width)));
        const h = (canvas.height = Math.max(1, Math.floor(rect.height)));
        ctx.clearRect(0, 0, w, h);
        const t = now * 0.001;
        ctx.save();
        for (const s of streaks) {
          const offset = ((t * s.speed + s.x) % 1.4) - 0.2;
          const x1 = offset * w;
          const x2 = x1 - w * 0.55;
          const g = ctx.createLinearGradient(x1, 0, x2, h);
          g.addColorStop(0, 'transparent');
          g.addColorStop(0.5, s.color + '38');
          g.addColorStop(1, 'transparent');
          ctx.strokeStyle = g;
          ctx.lineWidth = s.width;
          ctx.beginPath();
          ctx.moveTo(x1, 0);
          ctx.lineTo(x2, h);
          ctx.stroke();
        }
        ctx.restore();
      }
      raf = requestAnimationFrame(frame);
    }

    raf = requestAnimationFrame(frame);
    return {
      destroy() {
        alive = false;
        cancelAnimationFrame(raf);
      },
    };
  }

  window.OrbiaFX = {
    mountLightfall,
    mountSidebarBeams,
    mountSnow,
    initSpotlightCards,
    celebrateWin,
    countUp,
  };
})();
