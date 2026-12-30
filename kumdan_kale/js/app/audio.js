// Sesler tarayıcıda sentezlenir: dalga uğultusu, kum hışırtısı, kova vuruşu, su ve martı.
export class Sound {
  constructor() { this.muted = false; this.level = { dig: 0, pour: 0, water: 0 }; }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try { this.ctx = new Ctx(); } catch { return; }
    const c = this.ctx, len = c.sampleRate * 4, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.8; this.master.connect(c.destination);
    const loop = (type, f, q, gain) => {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.9 + Math.random() * 0.2;
      const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = gain;
      s.connect(b).connect(g).connect(this.master); s.start(0, Math.random() * 3); return { b, g };
    };
    this.surf = loop('lowpass', 420, 0.2, 0.10); this.hiss = loop('bandpass', 2600, 0.4, 0.012);
    this.dig = loop('bandpass', 1500, 0.8, 0); this.pour = loop('highpass', 3200, 0.3, 0); this.water = loop('bandpass', 900, 1.1, 0);
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05); }

  update(t, active) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, swell = 0.5 + 0.5 * Math.sin(t * 1.45 - 1.2), set = (n, v, k = 0.05) => n.setTargetAtTime(v, now, k);
    set(this.surf.g.gain, 0.055 + 0.10 * swell ** 2, 0.3); set(this.surf.b.frequency, 300 + 520 * swell, 0.3); set(this.hiss.g.gain, 0.004 + 0.022 * swell ** 3, 0.35);
    set(this.dig.g.gain, active === 'dig' ? 0.15 * (0.55 + 0.45 * Math.random()) : 0, 0.03); set(this.dig.b.frequency, 900 + 900 * Math.random(), 0.05);
    set(this.pour.g.gain, active === 'pour' ? 0.05 : 0); set(this.water.g.gain, active === 'water' ? 0.16 : 0); set(this.water.b.frequency, 600 + 800 * Math.random(), 0.05);
    if (!this.nextGull) this.nextGull = now + 5;
    if (now > this.nextGull) { this.gull(); this.nextGull = now + 9 + Math.random() * 17; }
  }
  _burst(f, q, gain, dur, type = 'lowpass') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(); s.buffer = this.noise;
    const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(b).connect(g).connect(this.master); s.start(t, Math.random() * 3, dur + 0.05);
  }
  _tone(f0, f1, gain, dur, delay = 0, type = 'sine') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.03);
  }
  tap() { this._burst(900, 1.2, 0.32, 0.09); this._tone(210, 120, 0.22, 0.12); }
  thud() { this._burst(420, 0.6, 0.55, 0.20); this._tone(120, 60, 0.35, 0.18); }
  reveal() { this._burst(3400, 0.4, 0.10, 0.32, 'highpass'); }
  drop() { this._burst(1300, 2.5, 0.10, 0.06, 'bandpass'); }
  click() { this._tone(520, 700, 0.07, 0.07); }
  crumble() { for (let i = 0; i < 5; i++) setTimeout(() => this._burst(500 + Math.random() * 1200, 0.5, 0.26, 0.24), i * 45); }
  gull() { for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++) this._tone(1250 + Math.random() * 150, 780, 0.018, 0.24, i * 0.33, 'triangle'); }
}
