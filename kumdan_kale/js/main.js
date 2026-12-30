// Kumdan Kale: kurulum, açılış ve ana döngü.
import * as THREE from '../vendor/three.module.min.js';
import { SandField } from './core/field.js';
import { MOLDS } from './core/molds.js';
import { Pass, TONEMAP } from './render/glsl.js';
import { FieldMaps } from './render/maps.js';
import { MoldStore } from './render/moldStore.js';
import { Pipeline } from './render/post.js';
import { fieldDepthMaterial, installSoftShadows, sandMaterial } from './render/sand.js';
import { buildScenery } from './render/scenery.js';
import { Sky, TIMES } from './render/sky.js';
import { Textures, loadSand } from './render/textures.js';
import { DECOS, makeDeco, plastic } from './render/toys.js';
import { Water, gridGeometry } from './render/water.js';
import { Sound } from './app/audio.js';
import { OrbitCamera } from './app/camera.js';
import { Castle } from './app/castle.js';
import { Clods } from './app/clods.js';
import { Effects } from './app/effects.js';
import { Game } from './app/game.js';
import { History } from './app/history.js';
import { Input } from './app/input.js';
import { chooseQuality } from './app/quality.js';
import { buildSample } from './app/sample.js';
import * as storage from './app/store.js';
import { UI } from './app/ui.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const remember = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* depolama kapalı */ } } };

function progress(value, text) {
  $('dolgu-kutu').setAttribute('y', 190 - 176 * value);
  if (text) $('yukleme-metin').textContent = text;
}
const breathe = () => new Promise((r) => { setTimeout(r, 0); });

class App {
  async start() {
    this.quality = chooseQuality(params.get('kalite') || remember.get('kk-kalite'));
    const q = this.quality;
    installSoftShadows(q.shadowTaps); const sandPhoto = loadSand();
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas: $('sahne'), antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
    if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) throw new Error('float-target');
    renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = false;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
    renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.save().finally(() => location.reload()); });
    progress(0.04); await breathe();

    this.textures = new Textures(renderer, q, await sandPhoto);
    this.field = new SandField(q.grid);
    this.maps = new FieldMaps(renderer, this.field, this.textures, q);
    this.sky = new Sky(renderer, q);
    this.shared = {
      ...this.maps.uniforms, uGrain: { value: this.textures.grain }, uClump: { value: this.textures.clump }, uFoam: { value: this.textures.foam }, uTint: { value: this.textures.tint || null }, uCaustic: { value: this.textures.caustic },
      uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uBounce: { value: new THREE.Color() },
    };
    progress(0.1); await breathe();

    // Sahneler: dünya (mat), su, üst katman (yarı saydam)
    this.world = new THREE.Scene(); this.overlay = new THREE.Scene();
    this.world.fog = new THREE.FogExp2('#cfe2ea', 0.0042);
    this.sun = new THREE.DirectionalLight('#fff', 5); this.sun.castShadow = true;
    const s = this.sun.shadow; s.mapSize.set(q.shadow, q.shadow); s.camera.left = s.camera.bottom = -10.5; s.camera.right = s.camera.top = 10.5; s.camera.near = 1; s.camera.far = 60; s.bias = -0.0004; s.normalBias = 0.024; s.radius = 0.062;
    this.world.add(this.sun, this.sun.target);
    this.sun2 = new THREE.DirectionalLight('#fff', 5); this.overlay.add(this.sun2, this.sun2.target);

    const n = q.grid, axis = Array.from({ length: n + 1 }, (_, i) => -8 + (16 * i) / n), geometry = gridGeometry(axis, axis);
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((n + 1) ** 2 * 3).fill(1), 3)); geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 14);
    const ground = new THREE.Mesh(geometry, sandMaterial('SAND_FIELD', this.shared)); ground.receiveShadow = ground.castShadow = true; ground.customDepthMaterial = fieldDepthMaterial(this.shared);
    this.world.add(ground);

    this.time = params.get('saat') in TIMES ? params.get('saat') : 'ikindi';
    await this.setTime(this.time, (k) => progress(0.1 + 0.5 * k, 'Bulutlar toplanıyor'));
    this.water = new Water(this.shared, this.sky, this.textures, q);
    this._light();
    this.scenery = buildScenery(this.shared, this.sky, q); this.world.add(this.scenery.group);
    progress(0.66, 'Kovalar dolduruluyor'); await breathe();

    this.store = new MoldStore(q.voxel, q.crumbs);
    this.castle = new Castle(this.field, this.store, this.shared, new Clods(this.field, this.shared, q.clods)); this.world.add(this.castle.group, this.castle.clods.mesh);
    this.effects = new Effects(this.world, this.overlay, this.shared, this.field);
    this.history = new History(this.field, this.castle);
    this.field.erosion = params.has('deniz') || remember.get('kk-deniz') === '1';
    this.sound = new Sound(); this.orbit = new OrbitCamera(); this.pipeline = new Pipeline(renderer, q);
    this.game = new Game({ ...this, element: renderer.domElement });
    this.input = new Input(renderer.domElement, this.game, this.orbit);
    this.ui = new UI(this);
    this.game.on((type) => { if (type === 'change' || type === 'placed') this.queueSave(); });

    let done = 0;
    const molds = MOLDS.map((m) => this.store.load(m.id, 3).then((item) => { progress(0.66 + (0.32 * ++done) / MOLDS.length); this.ui.setThumb(`k-${m.id}`, this._thumb(new THREE.Mesh(item.shell, plastic(m.color)))); }));
    await Promise.all(molds);
    for (const d of DECOS) this.ui.setThumb(`s-${d.id}`, this._thumb(makeDeco(d.id, 0.2, { value: 0.6 })));

    const saved = params.has('bos') || params.has('ornek') ? null : await storage.load();
    if (saved) await this.restore(saved); else if (!params.has('bos')) await buildSample(this);
    this.history.rebase();
    for (let i = 0; i < 90; i++) this.field.stepWater(1 / 60);

    this.scale = 1; this.fixed = params.has('sabit');
    addEventListener('resize', () => this.resize()); this.resize();
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); this.last = 0; });
    progress(1); $('arayuz').hidden = false; $('yukleme').classList.add('bitti');
    setTimeout(() => $('yukleme')?.remove(), 900);
    this.ui.hint(saved ? 'Kumsalın bıraktığın gibi' : 'Kalıbı seç, kuma dokun ve bırak');
    renderer.setAnimationLoop((t) => this.frame(t));
  }

  /* ---- Işık ve gün ---- */

  async setTime(name, onProgress) {
    this.time = name; const p = TIMES[name], { sun, env } = await this.sky.bake(p, onProgress);
    this.shared.uSunDir.value.copy(sun); this.shared.uSunColor.value.setRGB(...p.sun).multiplyScalar(p.power * 0.42);
    this.shared.uBounce.value.setRGB(...p.sun).multiplyScalar(p.power * 0.16);
    for (const l of [this.sun, this.sun2]) { l.position.copy(sun).multiplyScalar(30); l.color.setRGB(...p.sun); l.intensity = p.power; }
    this.world.environment = this.overlay.environment = env; this.world.fog.color.copy(this.sky.horizon);
    this._light(); this.renderer.shadowMap.needsUpdate = true;
  }
  _light() {
    if (!this.water) return;
    const p = TIMES[this.time], u = this.water.uniforms;
    u.uSunColor.value.setRGB(...p.sun).multiplyScalar(p.power * 0.42); u.uScatter.value.setRGB(...p.scatter); u.uAmbient.value.copy(this.sky.horizon).multiplyScalar(0.9); u.uHorizon.value.copy(this.sky.horizon);
  }
  async nextTime() { const k = Object.keys(TIMES), name = k[(k.indexOf(this.time) + 1) % k.length]; await this.setTime(name); this.queueSave(); return TIMES[name].name; }

  /* ---- Döngü ---- */

  resize() {
    const c = this.renderer.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight, k = Math.min(devicePixelRatio || 1, this.quality.pixels) * this.scale;
    this.renderer.setPixelRatio(k); this.renderer.setSize(w, h, false); this.pipeline.resize(w * k, h * k); const bar = document.querySelector('footer')?.offsetHeight || 0; this.orbit.resize(w / h, Math.min(0.4, bar / h));
  }

  step(dt) {
    this.clock = (this.clock || 0) + dt; const t = this.clock;
    this.game.update(dt, t); this.castle.update(dt, t); this.effects.update(dt);
    const weak = this.castle.weather(dt); if (weak) this.game.topple(weak);
    this.field.relax(2);
    this.debt = Math.min(3 / 60, (this.debt || 0) + dt); while (this.debt >= 1 / 60) { this.field.stepWater(1 / 60); this.debt -= 1 / 60; }
    this.shared.uTime.value = this.field.time; this.scenery.update(t); this.textures.update(this.renderer, t);
    const moved = this.maps.update(dt);
    if (moved || this.castle.changed || this.effects.busy) { this.renderer.shadowMap.needsUpdate = true; this.castle.changed = false; }
    this.orbit.update(dt, (x, z) => this.field.sandAt(x, z)); this.sound.update(this.field.time, this.game.activeSound);
    this.pipeline.uniforms.uTime.value = t; this.pipeline.uniforms.uExposure.value = TIMES[this.time].exposure;
  }
  draw(output = null) { this.pipeline.render(this.world, this.water, this.overlay, this.orbit.camera, output); }

  frame(now) {
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60; this.last = now;
    this.step(Math.min(dt, 0.05)); this.draw(); this._adapt(dt);
  }
  /** Kare süresi uzarsa çözünürlüğü düşürür, rahatlayınca yükseltir. */
  _adapt(dt) {
    if (this.fixed) return;
    this.samples ||= []; this.samples.push(dt); if (this.samples.length < 45) return;
    const m = this.samples.sort((a, b) => a - b)[22]; this.samples = [];
    const next = m > 1 / 42 ? Math.max(0.5, this.scale * 0.86) : m < 1 / 57 ? Math.min(1, this.scale * 1.06) : this.scale;
    if (Math.abs(next - this.scale) > 0.02) { this.scale = next; this.resize(); }
  }

  /* ---- Eylemler ---- */

  undo() { this.game.cancel(); this.game.select(null); if (this.history.undo()) this.queueSave(); }
  redo() { this.game.cancel(); this.game.select(null); if (this.history.redo()) this.queueSave(); }
  reset() { this.game.cancel(); this.game.select(null); this.castle.restore([]); this.castle.setDrips([]); this.castle.clods.clear(); this.field.reset(); this.maps.restart(); this.history.rebase(); this.queueSave(); }
  async sample() { this.reset(); await buildSample(this); this.history.rebase(); this.queueSave(); }
  setQuality(name) { remember.set('kk-kalite', name); this.save().finally(() => { if (!params.has('kalite')) { location.reload(); return; } const u = new URL(location.href); u.searchParams.delete('kalite'); location.replace(u); }); }

  async restore(data) {
    await Promise.all(data.objects.filter((o) => o.kind === 'mold').map((o) => this.store.load(o.type, o.n)));
    storage.unpackGround(data, this.field); this.castle.restore(data.objects); this.castle.setDrips(data.drips);
    for (let i = 0; i < this.field.depth.length; i++) this.field.depth[i] = Math.max(0, Math.min(this.field.depth[i], -this.field.solid[i]));
    this.field.resetMoisture();
    if (data.time in TIMES && data.time !== this.time) await this.setTime(data.time);
  }
  setErosion(on) { this.field.erosion = on; remember.set('kk-deniz', on ? '1' : '0'); }
  queueSave() { clearTimeout(this._save); this._save = setTimeout(() => this.save(), 1500); }
  save() { return storage.save(storage.pack(this.field, this.castle, this.time)); }

  /** Arayüzsüz, ekrandan daha keskin bir PNG üretir. */
  async photograph() {
    this.game.cancel(); const c = this.renderer.domElement, a = c.clientWidth / c.clientHeight, w = Math.round(a >= 1 ? 1920 : 1920 * a), h = Math.round(w / a);
    const out = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }), px = new Uint8Array(w * h * 4);
    this.pipeline.resize(w, h); this.draw(out); this.renderer.readRenderTargetPixels(out, 0, 0, w, h, px); out.dispose(); this.resize();
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; const x = canvas.getContext('2d'), img = x.createImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    x.putImageData(img, 0, 0); return new Promise((r) => { canvas.toBlob(r, 'image/png'); });
  }

  /** Tepsi için nesnenin gerçek görüntüsünden küçük resim üretir. */
  _thumb(object) {
    const S = 124;
    if (!this._thumbs) {
      const scene = new THREE.Scene(); scene.environment = this.world.environment; const key = new THREE.DirectionalLight('#fff6e6', 4.5); key.position.set(2, 4, 3); scene.add(key);
      this._thumbs = { scene, camera: new THREE.PerspectiveCamera(24, 1, 0.01, 50), rt: new THREE.WebGLRenderTarget(S * 2, S * 2, { type: THREE.HalfFloatType, samples: 4 }), out: new THREE.WebGLRenderTarget(S, S, { depthBuffer: false }) };
      this._thumbs.pass = new Pass(`${TONEMAP} uniform sampler2D uColor; void main() { vec4 c = texture(uColor, vUv); float a = max(c.a, 1e-4); o = vec4(toSRGB(aces(c.rgb / a * 0.95)), c.a); }`, { uColor: { value: null } });
    }
    const { scene, camera, rt, out, pass } = this._thumbs, r = this.renderer, box = new THREE.Box3().setFromObject(object), c = box.getCenter(new THREE.Vector3()), R = box.getSize(new THREE.Vector3()).length() / 2;
    scene.add(object); camera.position.set(0.55, 0.52, 1).normalize().multiplyScalar((R * 1.02) / Math.sin((12 * Math.PI) / 180)).add(c); camera.lookAt(c); camera.updateMatrixWorld();
    r.setClearColor(0, 0); r.setRenderTarget(rt); r.clear(); r.render(scene, camera); pass.uniforms.uColor.value = rt.texture; pass.render(r, out);
    const px = new Uint8Array(S * S * 4); r.readRenderTargetPixels(out, 0, 0, S, S, px); r.setRenderTarget(null); scene.remove(object);
    const img = new ImageData(S, S); for (let y = 0; y < S; y++) img.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
    return (canvas) => canvas.getContext('2d').putImageData(img, 0, 0);
  }
}

const app = new App();
window.kumdanKale = app;
app.start().catch((e) => {
  console.error(e);
  $('yukleme-metin').textContent = 'Bu cihazda 3B görüntü açılamadı. Tarayıcını güncelle ya da başka bir cihaz dene.';
});
