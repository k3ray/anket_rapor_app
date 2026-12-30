// Dalga, martı, su ve kum kayıtları (assets/ses); altta sentezlenen hafif bir uğultu. Kayıtlar yüklenemezse sentez tek başına sürer.
const FILES = { dalga: 4, marti: 3, kum: 5, su: 0, kaz: 0, sicrama: 0 };   // ad: kaç çeşit (0: tek dosya)
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Kaydın sonunu başına karıştırır; döngüde ek yeri duyulmaz. */
function seamless(ctx, source, fade = 0.6) {
  const n = Math.floor(fade * source.sampleRate), len = source.length - n, out = ctx.createBuffer(1, len, source.sampleRate), a = source.getChannelData(0), b = out.getChannelData(0);
  for (let i = 0; i < len; i++) { const k = i / n; b[i] = i < n ? a[i] * Math.sqrt(k) + a[len + i] * Math.sqrt(1 - k) : a[i]; }
  return out;
}
export class Sound {
  constructor() { this.muted = false; this.clips = {}; }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try { this.ctx = new Ctx(); } catch { return; }
    const c = this.ctx, len = c.sampleRate * 4, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 1.3; const guard = c.createDynamicsCompressor(); this.master.connect(guard).connect(c.destination);
    const loop = (type, f, q, gain) => {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.9 + Math.random() * 0.2;
      const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = gain;
      s.connect(b).connect(g).connect(this.master); s.start(0, Math.random() * 3); return { b, g };
    };
    this.surf = loop('lowpass', 420, 0.2, 0.10); this.hiss = loop('bandpass', 2600, 0.4, 0.012);
    this.dig = loop('bandpass', 1500, 0.8, 0); this.pour = loop('highpass', 3200, 0.3, 0); this.water = loop('bandpass', 900, 1.1, 0);
    this._load();
  }
  async _load() {
    const jobs = [];
    for (const [name, count] of Object.entries(FILES)) for (let i = 0; i < Math.max(1, count); i++) {
      const url = new URL(`../../assets/ses/${name}${count ? `-${i + 1}` : ''}.mp3`, import.meta.url);
      jobs.push(fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then((b) => this.ctx.decodeAudioData(b)).then((clip) => { (this.clips[name] ||= []).push(clip); }).catch(() => {}));
    }
    await Promise.all(jobs);
    if (this.clips.su) {
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = seamless(this.ctx, this.clips.su[0]); s.loop = true; g.gain.value = 0; s.connect(g).connect(this.master); s.start(); this.stream = g;
    }
  }
  /** Kaydı çalar. @returns {boolean} kayıt yoksa false; çağıran sentezlenmiş sese döner */
  _play(name, gain, rate = 1, { pan = 0, cut = 0, delay = 0 } = {}) {
    if (!this.ctx) return true;
    if (!this.clips[name]) return false;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = pick(this.clips[name]); s.playbackRate.value = rate; g.gain.value = gain;
    let node = s.connect(g);
    if (cut) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; node = node.connect(f); }
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(this.master); s.start(c.currentTime + delay);
    return true;
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 1.3, this.ctx.currentTime, 0.05); }

  /** @param {number} t deniz benzetiminin saati; dalga sesi kırılan dalgayla aynı anda duyulsun diye kullanılır */
  update(t, active) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, swell = 0.5 + 0.5 * Math.sin(t * 1.45 - 1.2), set = (n, v, k = 0.05) => n.setTargetAtTime(v, now, k), bed = this.clips.dalga ? 0.4 : 1;
    set(this.surf.g.gain, (0.055 + 0.10 * swell ** 2) * bed, 0.3); set(this.surf.b.frequency, 300 + 520 * swell, 0.3); set(this.hiss.g.gain, (0.004 + 0.022 * swell ** 3) * bed, 0.35);
    // Kayıtların en güçlü anı yaklaşık 1 sn sonra gelir; tepe kırılırken duyulacak biçimde erken başlatılır
    const wave = Math.floor((1.45 * (t + 1) + 3.1) / 6.2832);
    if (wave !== this.wave) { this.wave = wave; const big = 0.62 + 0.38 * Math.sin(t * 0.21); this._play('dalga', 0.20 + 0.30 * big, 0.62 + 0.22 * Math.random(), { pan: Math.random() * 0.8 - 0.4, cut: 5200 }); }
    // Kazma ve dökme sesi, üst üste binen kısa kum kayıtlarından oluşur
    if ((active === 'dig' || active === 'pour') && now > (this.nextGrain || 0)) { const dig = active === 'dig'; this._play('kum', dig ? 0.20 + 0.14 * Math.random() : 0.07, (dig ? 0.75 : 1.25) + 0.45 * Math.random()); this.nextGrain = now + (dig ? 0.13 : 0.16) + 0.09 * Math.random(); }
    if (active === 'dig' && this.last !== 'dig') this._play('kaz', 0.35, 0.9 + 0.2 * Math.random());
    this.last = active;
    set(this.dig.g.gain, active === 'dig' ? (this.clips.kum ? 0.05 : 0.15) * (0.55 + 0.45 * Math.random()) : 0, 0.03); set(this.dig.b.frequency, 900 + 900 * Math.random(), 0.05);
    set(this.pour.g.gain, active === 'pour' ? 0.05 : 0); if (this.stream) set(this.stream.gain, active === 'water' ? 0.5 : 0, 0.12);
    set(this.water.g.gain, active === 'water' && !this.stream ? 0.16 : 0); set(this.water.b.frequency, 600 + 800 * Math.random(), 0.05);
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
  reveal() { this._play('kum', 0.22, 0.8); this._burst(3400, 0.4, 0.10, 0.32, 'highpass'); }
  drop() { this._burst(1300, 2.5, 0.10, 0.06, 'bandpass'); }
  click() { this._tone(520, 700, 0.07, 0.07); }
  crumble() {
    for (let i = 0; i < 6; i++) this._play('kum', 0.45 - i * 0.05, 0.42 + 0.3 * Math.random(), { delay: i * 0.075 });
    for (let i = 0; i < 5; i++) setTimeout(() => this._burst(500 + Math.random() * 1200, 0.5, 0.26, 0.24), i * 45);
  }
  splash() { const now = this.ctx?.currentTime || 0; if (now < (this.nextSplash || 0)) return; this.nextSplash = now + 0.35; this._play('sicrama', 0.10, 0.8 + 0.4 * Math.random()); }
  gull() {
    if (this._play('marti', 0.10 + 0.10 * Math.random(), 0.9 + 0.2 * Math.random(), { pan: Math.random() * 1.6 - 0.8, cut: 3800 })) return;
    for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++) this._tone(1250 + Math.random() * 150, 780, 0.018, 0.24, i * 0.33, 'triangle');
  }
}
