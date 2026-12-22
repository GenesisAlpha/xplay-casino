/* WebAudio synthesizer for Orbia Casino — lightweight, zero audio files needed */
(function () {
  'use strict';

  const MUTE_KEY = 'orbia_muted';
  let ctx = null;
  let muted = localStorage.getItem(MUTE_KEY) === '1';

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, duration, { type = 'sine', gain = 0.08, endFreq = null, delay = 0 } = {}) {
    const ac = ensureCtx();
    if (!ac) return;
    const now = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  window.OrbiaSound = {
    isMuted() { return muted; },
    toggleMute() {
      muted = !muted;
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
      if (!muted) this.click();
      return muted;
    },
    click() { tone(520, 0.055, { type: 'triangle', gain: 0.05 }); },
    bet() { tone(360, 0.09, { type: 'sine', gain: 0.07, endFreq: 540 }); },
    gem(step = 0) {
      const f = 520 + Math.min(step, 12) * 55;
      tone(f, 0.14, { type: 'triangle', gain: 0.09 });
      tone(f * 1.5, 0.18, { type: 'sine', gain: 0.06, delay: 0.04 });
    },
    boom() {
      tone(140, 0.35, { type: 'sawtooth', gain: 0.11, endFreq: 38 });
      tone(90, 0.28, { type: 'square', gain: 0.06, endFreq: 30, delay: 0.05 });
    },
    spin() { tone(260, 0.12, { type: 'sine', gain: 0.05, endFreq: 420 }); },
    tick() { tone(780, 0.03, { type: 'triangle', gain: 0.04 }); },
    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        tone(freq, 0.22, { type: 'triangle', gain: 0.08, delay: i * 0.07 });
      });
    },
    cashout() {
      tone(587.33, 0.16, { type: 'sine', gain: 0.09 });
      tone(880, 0.28, { type: 'triangle', gain: 0.09, delay: 0.06 });
    },
  };
})();
