(function () {
  'use strict';

  const NP = (window.NP = window.NP || {});

  // All sounds are synthesized with the Web Audio API. No audio files are used.
  class SoundEngine {
    constructor(enabled) {
      this.enabled = enabled !== false;
      this.ctx = null;
      this.master = null;
      this.noiseBuffer = null;
    }

    ensure() {
      if (!this.enabled) return null;
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          this.ctx = new AC();
          this.master = this.ctx.createGain();
          this.master.gain.value = 0.34;
          this.master.connect(this.ctx.destination);

          const len = Math.floor(this.ctx.sampleRate * 0.8);
          const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
          this.noiseBuffer = buf;
        }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return this.ctx;
      } catch (err) {
        return null;
      }
    }

    setEnabled(enabled) {
      this.enabled = !!enabled;
      if (this.master) {
        try {
          this.master.gain.setTargetAtTime(this.enabled ? 0.34 : 0, this.ctx.currentTime, 0.02);
        } catch (err) { /* ignore */ }
      }
      if (this.enabled) this.ensure();
    }

    tone(freq, endFreq, dur, type, vol, delay, attack) {
      const ctx = this.ensure();
      if (!ctx) return;
      try {
        const t0 = ctx.currentTime + (delay || 0);
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(Math.max(20, freq), t0);
        if (endFreq && endFreq !== freq) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
        }
        const a = Math.max(0.004, attack || 0.008);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol || 0.1), t0 + a);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain);
        gain.connect(this.master);
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
      } catch (err) { /* audio must never break gameplay */ }
    }

    noise(dur, vol, delay, f0, f1, q) {
      const ctx = this.ensure();
      if (!ctx || !this.noiseBuffer) return;
      try {
        const t0 = ctx.currentTime + (delay || 0);
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = q || 0.8;
        filter.frequency.setValueAtTime(f0 || 900, t0);
        if (f1) filter.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol || 0.08), t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.master);
        src.start(t0);
        src.stop(t0 + dur + 0.03);
      } catch (err) { /* ignore */ }
    }

    click() {
      this.tone(620, 820, 0.065, 'sine', 0.11, 0, 0.004);
      this.tone(1240, 1500, 0.04, 'triangle', 0.04, 0.012, 0.004);
    }

    error() {
      this.tone(190, 150, 0.11, 'square', 0.06, 0, 0.005);
      this.tone(150, 110, 0.16, 'square', 0.06, 0.13, 0.005);
    }

    start() {
      const notes = [392, 523.25, 659.25, 783.99];
      notes.forEach((f, i) => {
        this.tone(f, f, 0.3, 'triangle', 0.095, i * 0.065, 0.01);
        this.tone(f * 2, f * 2, 0.2, 'sine', 0.03, i * 0.065, 0.01);
      });
      this.noise(0.35, 0.035, 0.04, 600, 2600, 0.6);
    }

    capture(cells) {
      const size = Math.max(0, Number(cells) || 0);
      const notes = size >= 90
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568]
        : [523.25, 659.25, 783.99, 1046.5];
      const step = size >= 90 ? 0.052 : 0.066;
      notes.forEach((f, i) => {
        this.tone(f, f, 0.24, 'triangle', 0.09, i * step, 0.008);
        this.tone(f * 0.5, f * 0.5, 0.26, 'sine', 0.045, i * step, 0.008);
      });
      this.noise(0.22, 0.04 + Math.min(0.05, size / 2500), 0.01, 500, 2400 + Math.min(2000, size * 20), 0.7);
      this.tone(196, 261.6, 0.34, 'sine', 0.06, 0.02, 0.02);
    }

    kill() {
      this.tone(160, 42, 0.3, 'sine', 0.22, 0, 0.004);
      this.tone(920, 170, 0.24, 'sawtooth', 0.09, 0.01, 0.004);
      this.noise(0.26, 0.14, 0, 3800, 320, 0.7);
      this.tone(392, 523.25, 0.2, 'triangle', 0.07, 0.12, 0.01);
      this.tone(523.25, 783.99, 0.22, 'triangle', 0.07, 0.2, 0.01);
    }

    death() {
      this.tone(330, 82, 0.46, 'sawtooth', 0.1, 0, 0.008);
      this.tone(220, 55, 0.5, 'triangle', 0.1, 0.05, 0.01);
      this.noise(0.35, 0.08, 0, 900, 140, 0.6);
    }

    respawn() {
      this.tone(440, 880, 0.24, 'sine', 0.085, 0, 0.015);
      this.tone(660, 1320, 0.26, 'triangle', 0.05, 0.08, 0.015);
      this.noise(0.18, 0.025, 0, 800, 3200, 0.5);
    }

    rankUp() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568];
      notes.forEach((f, i) => {
        this.tone(f, f, 0.42, 'triangle', 0.1, i * 0.075, 0.008);
        this.tone(f * 2, f * 2, 0.3, 'sine', 0.035, i * 0.075, 0.008);
      });
      this.noise(0.5, 0.045, 0.05, 1200, 5000, 0.5);
      this.tone(130.8, 261.6, 0.55, 'sine', 0.08, 0, 0.03);
    }

    unlockSkin() {
      this.tone(1046.5, 1046.5, 0.35, 'sine', 0.075, 0, 0.006);
      this.tone(1568, 1568, 0.45, 'sine', 0.055, 0.09, 0.006);
      this.tone(2093, 2093, 0.5, 'triangle', 0.03, 0.17, 0.006);
    }
  }

  NP.SoundEngine = SoundEngine;
})();
