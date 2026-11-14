/* Syntetiserat ljud: borstlös motor, regn och dunsar. Inga ljudfiler. */
(function (RC) {
  'use strict';

  function Audio() { this.ctx = null; this.muted = false; }

  Audio.prototype.start = function () {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 1; this.master.connect(c.destination);

    // Motor: två oscillatorer genom lågpass
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = c.createOscillator(); this.o2.type = 'square';
    this.mf = c.createBiquadFilter(); this.mf.type = 'lowpass'; this.mf.frequency.value = 900; this.mf.Q.value = 2;
    this.mg = c.createGain(); this.mg.gain.value = 0;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    this.o1.connect(this.mf); this.o2.connect(g2); g2.connect(this.mf); this.mf.connect(this.mg); this.mg.connect(this.master);
    this.o1.start(); this.o2.start();

    // Brus (regn, däck, dunsar)
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const mk = (type, freq, q) => {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      s.connect(f); f.connect(g); g.connect(this.master); s.start();
      return g;
    };
    this.rainG = mk('highpass', 3500, 0.5);
    this.skidG = mk('bandpass', 700, 0.8);
  };

  Audio.prototype.setMuted = function (m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 1;
  };

  Audio.prototype.update = function (speedFrac, throttle, slip, rain, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 70 + speedFrac * 520 + throttle * 60;
    this.o1.frequency.setTargetAtTime(f, t, 0.04);
    this.o2.frequency.setTargetAtTime(f * 2.01, t, 0.04);
    this.mf.frequency.setTargetAtTime(500 + speedFrac * 2200 + throttle * 800, t, 0.05);
    this.mg.gain.setTargetAtTime(active ? 0.018 + throttle * 0.045 + speedFrac * 0.02 : 0, t, 0.06);
    this.rainG.gain.setTargetAtTime(rain * 0.05, t, 0.4);
    this.skidG.gain.setTargetAtTime(active ? Math.min(0.06, slip * 0.07) : 0, t, 0.05);
  };

  Audio.prototype.thud = function (strength) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = c.createGain();
    g.gain.setValueAtTime(Math.min(0.5, 0.15 + strength * 0.25), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t, Math.random()); s.stop(t + 0.2);
  };

  Audio.prototype.beep = function (freq, dur) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + (dur || 0.15));
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + (dur || 0.15) + 0.02);
  };

  RC.Audio = Audio;
})(globalThis.RC = globalThis.RC || {});
