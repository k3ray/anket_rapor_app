// Oyun mantığı: araçlar, işaretçiyle seçim, kalıp yerleştirme ve nesne düzenleme.
import * as THREE from '../../vendor/three.module.min.js';
import { HALF } from '../core/beach.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { moldById } from '../core/molds.js';
import { decoById, makeBucket, makeDeco, makeShovel, makeTrowel, plastic } from '../render/toys.js';

const LIMIT = HALF - 1.05;              // yerleştirme sınırı
const BRUSHES = { kaz: 1, dok: 1, duzle: 1.25, su: 0.9 };
const ease = (k) => k * k * (3 - 2 * k);

/** Kum kalıbının etrafını saran plastik kabuk. */
function shellMaterial(color, opacity) {
  const m = plastic(color, { transparent: opacity < 1, opacity, side: THREE.FrontSide });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normal * 0.017;'); };
  return m;
}

export class Game {
  constructor({ field, castle, effects, history, sound, orbit, element, world, overlay, store }) {
    Object.assign(this, { field, castle, effects, history, sound, orbit, element, store });
    this.tool = 'kalip'; this.mold = 'kova'; this.deco = 'bayrak';
    this.size = { kalip: 1, kaz: 0.3, dok: 0.3, duzle: 0.3, su: 0.3, susle: 1, damlat: 1 };
    this.angle = { kalip: 0, susle: 0 };
    this.pointer = null; this.stroke = null; this.selected = null; this.listeners = new Set();
    this.ray = new THREE.Raycaster();
    this.overlay = overlay;
    this.ghost = new THREE.Mesh(undefined, shellMaterial('#fff', 0.62)); this.ghost.visible = false; overlay.add(this.ghost);
    // Önce yalnızca derinlik: saydam kalıbın arka yüzleri öne karışmaz
    this.ghostDepth = new THREE.Mesh(undefined, shellMaterial('#fff', 1)); this.ghostDepth.material.colorWrite = false; this.ghostDepth.renderOrder = -1; this.ghost.add(this.ghostDepth);
    this.preview = null;
    this.tools = { kaz: makeShovel(), dok: makeBucket('#e0352b'), su: makeBucket('#1f7fd1'), duzle: makeTrowel() };
    for (const t of Object.values(this.tools)) { t.visible = false; world.add(t); }
    this.ring = this._makeRing(); overlay.add(this.ring);
    this.dripClock = 0; this.falls = new Set();   // süren devrilmeler
    castle.onWash = (x, y, z) => { sound.splash(); for (let k = 0; k < 3; k++) effects.water.emit(x, y + 0.01, z, (Math.random() - 0.5) * 0.5, 0.3 + 0.5 * Math.random(), (Math.random() - 0.5) * 0.5, 0.006 + 0.008 * Math.random(), 0.6); effects.sand.emit(x, y + 0.03, z, 0, 0, 0, 0.012, 1); };
  }
  on(fn) { this.listeners.add(fn); }
  emit(type, detail) { for (const f of this.listeners) f(type, detail); }
  wake() { this.sound.start(); this.emit('wake'); }

  setTool(tool) { this.cancel(); this.tool = tool; this.select(null); this.hoverEnd(); this.emit('tool'); }
  setMold(id) { this.mold = id; this.store.load(id, 3); this.setTool('kalip'); }
  setDeco(id) { this.deco = id; this.preview && this.overlay.remove(this.preview); this.preview = null; this.setTool('susle'); }

  /* ---- Seçim ---- */

  pick(cx, cy, { skip = null, objects = true } = {}) {
    const r = this.element.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, 1 - ((cy - r.top) / r.height) * 2), this.orbit.camera);
    const { origin: o, direction: d } = this.ray.ray, f = this.field;
    let ground = null, t = Math.max(0.05, d.y < 0 ? (4.5 - o.y) / d.y : 0), prev = t;
    for (let k = 0; k < 420 && t < 60; k++) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y < -1.2 || (d.y >= 0 && y > 4.5)) break;
      if (Math.abs(x) < HALF - 0.05 && Math.abs(z) < HALF - 0.05) {
        const h = f.sandAt(x, z);
        if (y < h) {
          let a = prev, b = t; for (let q = 0; q < 7; q++) { const m = (a + b) / 2; if (o.y + d.y * m < f.sandAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
          ground = b; break;
        }
        prev = t; t += Math.max(0.025, (y - h) * 0.45);
      } else { prev = t; t += Math.max(0.08, Math.min(1, Math.abs(y) * 0.4)); }
    }
    const hit = objects ? this.castle.raycast(o, d, skip) : null;
    if (hit && (ground === null || hit.t < ground)) return { point: o.clone().addScaledVector(d, hit.t), normal: hit.normal, object: hit.object };
    if (ground === null) return null;
    const p = o.clone().addScaledVector(d, ground), e = 0.05;
    const normal = new THREE.Vector3(f.sandAt(p.x - e, p.z) - f.sandAt(p.x + e, p.z), 2 * e, f.sandAt(p.x, p.z - e) - f.sandAt(p.x, p.z + e)).normalize();
    return { point: p, normal, object: null };
  }
  _inside(p) { return Math.abs(p.x) <= HALF - 0.45 && Math.abs(p.z) <= HALF - 0.45; }

  /* ---- İşaretçi olayları (Input çağırır) ---- */

  hover(x, y) { if (!this.stroke) { this.pointer = { x, y, hover: true }; } }
  hoverEnd() { if (!this.stroke) { this.pointer = null; this._hide(); } }

  /** @returns {boolean} araç işe başladıysa true; false ise sürükleme kamerayı döndürür */
  press(x, y) {
    const hit = this.pick(x, y);
    if (!hit || !this._inside(hit.point)) { if (this.tool === 'duzenle') this.select(null); return false; }
    this.pointer = { x, y };
    if (this.tool === 'duzenle') {
      if (!hit.object) { this.select(null); return false; }
      this.select(hit.object); this.stroke = { kind: 'move', object: hit.object, x, y, started: false, grab: { x: hit.object.x - hit.point.x, z: hit.object.z - hit.point.z } };
      return true;
    }
    if (this.tool === 'yik') { if (!hit.object) return false; this.history.begin(); this.crumble(hit.object); this.history.close(); this.stroke = { kind: 'none' }; return true; }
    this.history.begin();
    this.stroke = { kind: this.tool, hit, last: hit.point.clone(), first: hit, level: this.field.sandAt(hit.point.x, hit.point.z), clock: 0, travel: 0, object: hit.object };
    if (this.tool === 'kalip' || this.tool === 'susle') this._preview(hit);
    return true;
  }
  drag(x, y) { if (this.stroke) this.pointer = { x, y }; }

  release() {
    const s = this.stroke; this.stroke = null; if (!s) return;
    if (s.kind === 'kalip' && this.plan) this._placeMold(this.plan);
    else if (s.kind === 'susle' && this.decoPlan) this._placeDeco(this.decoPlan);
    else if (s.kind === 'move' && s.started) this._drop(s);
    if (s.kind === 'kaz' || s.kind === 'dok') this._finishSculpt();
    this.pointer = this.pointer && { ...this.pointer, hover: true };
    this._hide(); this.emit('change');
  }
  cancel() {
    const s = this.stroke; this.stroke = null;
    if (s?.kind === 'move' && s.started) { this._restoreMove(s); }
    if (s && (s.kind === 'kaz' || s.kind === 'dok')) this._finishSculpt();
    for (const abort of this.falls) abort();
    this._hide();
  }
  _hide() { this.ghost.visible = false; if (this.preview) this.preview.visible = false; this.plan = this.decoPlan = null; this.ring.visible = false; for (const t of Object.values(this.tools)) t.visible = false; }

  /* ---- Kalıp yerleştirme ---- */

  _snap(point, object, reach = 0.55) {
    if (object?.kind === 'mold' && !object.def.drag && !object.def.bridge) {
      const d = Math.hypot(point.x - object.x, point.z - object.z), R = object.def.radius * object.scale, side = point.y < this.field.topAt(object.x, object.z) - 0.12 * object.scale;
      if (object.type !== 'buyuk' && (d < R * reach || side)) return { x: object.x, z: object.z, snapped: true };
    }
    return { x: clamp(point.x, -LIMIT, LIMIT), z: clamp(point.z, -LIMIT, LIMIT), snapped: false };
  }

  _planMold(hit) {
    const def = moldById[this.mold], scale = this.size.kalip, s = this.stroke;
    if (def.drag) {
      const near = (h) => { const p = h.point; for (const o of this.castle.objects.values()) if (o.kind === 'mold' && !o.def.drag && Math.hypot(o.x - p.x, o.z - p.z) < o.def.radius * o.scale + 0.12) return { x: o.x, z: o.z, snapped: true }; return { x: clamp(p.x, -LIMIT, LIMIT), z: clamp(p.z, -LIMIT, LIMIT) }; };
      const a = near(s ? s.first : hit), b = near(hit), len = Math.hypot(b.x - a.x, b.z - a.z), unit = def.unit * scale;
      if (len < unit * 1.2) return { type: this.mold, x: a.x, z: a.z, rot: this.angle.kalip, scale, n: 3, y: this.castle.rest(this.mold, a.x, a.z, { rot: this.angle.kalip, scale, n: 3 }), on: null };
      const n = clamp(Math.round(len / unit), 1, 26), rot = Math.atan2(-(b.z - a.z), b.x - a.x), k = Math.min(1, (n * unit) / len), x = a.x + ((b.x - a.x) * k) / 2, z = a.z + ((b.z - a.z) * k) / 2;
      const ground = a.snapped || b.snapped || (s?.first.point.y ?? 0) - this.field.sandAt(a.x, a.z) < 0.1;
      return { type: this.mold, x, z, rot, scale, n, y: this.castle.rest(this.mold, x, z, { rot, scale, n, ground }), on: ground ? null : (s?.first.object?.id ?? null) };
    }
    const p = this._snap(hit.point, hit.object), rot = this.angle.kalip;
    return { type: this.mold, x: p.x, z: p.z, rot, scale, n: 0, y: this.castle.rest(this.mold, p.x, p.z, { rot, scale }), on: hit.object?.kind === 'mold' ? hit.object.id : null };
  }

  _preview(hit) {
    if (this.tool === 'kalip') {
      const plan = this._planMold(hit), item = this.store.get(plan.type, plan.n);
      if (!item) { this.store.load(plan.type, plan.n); if (!this.plan) return; } else { this.plan = plan; this.ghost.geometry = this.ghostDepth.geometry = item.shell; }
      const g = this.ghost, p = this.plan;
      g.material.color.set(moldById[this.mold].color); g.visible = true; g.position.set(p.x, p.y + 0.02, p.z); g.rotation.y = p.rot; g.scale.setScalar(p.scale);
      return;
    }
    if (!this.preview) { this.seed = Math.random(); this.preview = makeDeco(this.deco, this.seed, this.castle.shared.uTime); this.overlay.add(this.preview); }
    const def = decoById[this.deco], up = def.upright ? null : hit.normal.toArray();
    const d = { kind: 'deco', type: this.deco, seed: this.seed, x: hit.point.x, y: hit.point.y, z: hit.point.z, rot: this.angle.susle, scale: this.size.susle, up, on: hit.object?.id ?? null };
    this.decoPlan = d; const m = this.preview; m.visible = true; m.position.set(d.x, d.y, d.z); m.scale.setScalar(d.scale);
    if (up) m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), hit.normal).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.rot)); else m.rotation.set(0, d.rot, 0);
  }

  /** Gerçek kalıp gibi: bastır, iki kez vur, kaldır. */
  _placeMold(plan) {
    const o = this.castle.add({ kind: 'mold', ...plan }, { fresh: true }), def = o.def;
    this.castle.seat(o);
    const shell = new THREE.Mesh(this.store.get(o.type, o.n).shell, shellMaterial(def.color, 1)), h = o.y, tall = (o.base.grid.ny * o.base.grid.h - 0.1) * o.scale, R = this.castle.radius(o);
    shell.rotation.y = o.rot; shell.scale.setScalar(o.scale); this.overlay.add(shell); o.mesh.visible = false;
    const stages = { tap1: false, tap2: false, open: false };
    this.sound.thud(); this.effects.burst(o.x, h, o.z, R * 0.75, 26, 0.5);
    this.effects.animate(0.92, (k) => {
      let y = 0, sq = 1, tilt = 0;
      if (k < 0.10) y = 0.16 * (1 - k / 0.10);
      else if (k < 0.46) { const q = ((k - 0.10) / 0.18) % 1, tap = Math.max(0, 1 - Math.abs(q - 0.5) * 5); sq = 1 - 0.028 * tap; tilt = 0.02 * Math.sin(k * 60) * tap; if (k > 0.18 && !stages.tap1) { stages.tap1 = true; this.sound.tap(); } if (k > 0.36 && !stages.tap2) { stages.tap2 = true; this.sound.tap(); } }
      else {
        if (!stages.open) { stages.open = true; o.mesh.visible = true; o.age = 0; this.castle.changed = true; this.sound.reveal(); shell.material.transparent = true; shell.material.needsUpdate = true; }
        const q = (k - 0.46) / 0.54; y = ease(q) * (tall * 1.05 + 0.25); tilt = 0.05 * Math.sin(q * 9) * (1 - q); shell.material.opacity = 1 - smoothstep(0.55, 1, q); shell.material.depthWrite = q < 0.6;
      }
      shell.position.set(o.x, h + y, o.z); shell.scale.set(o.scale * (2 - sq), o.scale * sq, o.scale * (2 - sq)); shell.rotation.set(tilt, o.rot, tilt * 0.6);
    }, () => { this.overlay.remove(shell); shell.material.dispose(); o.mesh.visible = true; this.effects.burst(o.x, h + tall * 0.7, o.z, R * 0.45, 8, 0.25, 0.012); });
    this.plan = null; this.emit('placed', o);
    return o;
  }
  _placeDeco(d) { const o = this.castle.add(d); this.overlay.remove(this.preview); this.preview = null; this.decoPlan = null; this.sound.click(); this.effects.burst(o.x, o.y, o.z, 0.05, 6, 0.3, 0.010); this.emit('placed', o); }

  /* ---- Düzenleme ---- */

  select(o) { this.selected = o; this.emit('select', o); }

  /** Nesneyi ve üstündekileri birlikte dönüştürür. */
  transform(o, next) {
    const c = this.castle, group = [o, ...c.dependents(o)], old = group.map((g) => ({ ...g })), dr = (next.rot ?? o.rot) - o.rot, k = (next.scale ?? o.scale) / o.scale;
    const nx = next.x ?? o.x, ny = next.y ?? o.y, nz = next.z ?? o.z, cs = Math.cos(dr), sn = Math.sin(dr), { x, y, z } = o;
    for (const g of group) {
      const dx = (g.x - x) * k, dz = (g.z - z) * k; g.x = nx + dx * cs + dz * sn; g.z = nz + dz * cs - dx * sn; g.y = ny + (g.y - y) * k; g.rot += dr; if (g === o) g.scale *= k;
      if (g.up && dr) { const [a, b, e] = g.up; g.up = [a * cs + e * sn, b, e * cs - a * sn]; }
      c.pose(g);
    }
    return { group, old };
  }
  _restamp(group, old) { const c = this.castle; for (const g of old) if (g.kind === 'mold') c.restamp(g); for (const g of group) if (g.kind === 'mold') c.stamp(g); }

  /** Seçili nesnede düğmeyle yapılan işlem. */
  act(name) {
    const o = this.selected; if (!o) return;
    this.history.begin();
    if (name === 'yik') { this.crumble(o); this.select(null); }
    else if (name === 'kopya') {
      const { id, mesh, base, own, def, age, held, ...s } = o; const r = o.kind === 'mold' ? this.castle.radius(o) * 1.25 : 0.3, x = clamp(o.x + r, -LIMIT, LIMIT);
      if (o.kind === 'mold') { const y = this.castle.rest(o.type, x, o.z, { rot: o.rot, scale: o.scale, n: o.n || 3 }); const c = this.castle.add({ ...s, x, y, on: null }, { fresh: true }); this.castle.seat(c); this.select(c); this.sound.thud(); this.effects.burst(c.x, c.y, c.z, r * 0.6, 20, 0.5); }
      else { const c = this.castle.add({ ...s, x, on: null, up: null }); this.select(c); this.sound.click(); }
    } else {
      const next = name === 'sol' ? { rot: o.rot + Math.PI / 12 } : name === 'sag' ? { rot: o.rot - Math.PI / 12 } : { scale: clamp(o.scale * (name === 'buyut' ? 1.12 : 1 / 1.12), 0.4, 2.2) };
      const { group, old } = this.transform(o, next); this._restamp(group, old); if (o.kind === 'mold' && !o.on) this.castle.seat(o); this.sound.click();
    }
    this.history.close(); this.emit('change');
  }

  _dragMove(s) {
    const { pointer: p, castle: c } = this, o = s.object;
    if (!s.started) {
      if (Math.hypot(p.x - s.x, p.y - s.y) < 7) return;
      s.started = true; this.history.begin(); s.group = new Set([o, ...c.dependents(o)]); s.origin = { x: o.x, y: o.y, z: o.z, on: o.on };
      for (const g of s.group) { g.held = true; if (g.kind === 'mold') c.restamp(g, s.group); }
    }
    const hit = this.pick(p.x, p.y, { skip: s.group }); if (!hit || !this._inside(hit.point)) return;
    const flying = o.kind === 'deco';
    const at = flying ? { x: hit.point.x, z: hit.point.z } : hit.object ? this._snap(hit.point, hit.object) : { x: clamp(hit.point.x + s.grab.x, -LIMIT, LIMIT), z: clamp(hit.point.z + s.grab.z, -LIMIT, LIMIT) };
    const y = flying ? hit.point.y : c.rest(o.type, at.x, at.z, { rot: o.rot, scale: o.scale, n: o.n || 3 });
    if (flying && !decoById[o.type].upright) o.up = hit.normal.toArray();
    o.on = hit.object?.id ?? null; s.y = y; this.transform(o, { x: at.x, y: y + 0.06, z: at.z });
  }
  _drop(s) {
    const c = this.castle, o = s.object; this.transform(o, { y: s.y ?? o.y });
    for (const g of s.group) { g.held = false; if (g.kind === 'mold') { c.stamp(g); c.litter(g); } }
    if (o.kind === 'mold') { if (!o.on) c.seat(o); this.sound.thud(); this.effects.burst(o.x, o.y, o.z, c.radius(o) * 0.7, 22, 0.45); } else this.sound.click();
    this.history.close();
  }
  _restoreMove(s) { const o = s.object; o.on = s.origin.on; this.transform(o, s.origin); for (const g of s.group) { g.held = false; if (g.kind === 'mold') this.castle.stamp(g); } this.history.close(); }

  /** Oyma bitti: kopan parça kum yığınına dönüşür, dayanağı kalmayanlar düşer. */
  _finishSculpt() {
    for (const g of this.castle.finishSculpt()) {
      const r = Math.cbrt(g.volume) * 0.62; this.sound.crumble();
      for (let k = 0; k < 4; k++) this.effects.burst(g.x, g.y + (k - 1.5) * r * 0.4, g.z, r * 0.6, 22, 0.55, 0.022);
      this._heap(g.x, g.z, r, g.volume);
      this._unsupported(g.object);
    }
  }
  /** Yıkılan kum yere nemli, gevşek bir yığın ve topaklar bırakır. */
  _heap(x, z, r, volume) {
    const reach = Math.max(0.2, r * 1.2), layers = 10, each = Math.min(0.09, (volume * 0.75) / (layers * reach * reach));
    for (let k = 0; k < layers; k++) { const a = Math.random() * 6.283, q = r * 0.7 * Math.random(); this.field.pour(x + Math.cos(a) * q, z + Math.sin(a) * q, reach * (0.6 + 0.5 * Math.random()), each, 0.4); }
    this.castle.clods.scatter(x, z, reach * 1.35, Math.min(80, Math.round(30 + 160 * r)), 0.045);
  }
  /** Altındaki yükseklik azalan nesneleri yeni zeminlerine indirir. */
  _unsupported(o) {
    const c = this.castle;
    for (const q of [...c.objects.values()].filter((p) => p.on === o.id).sort((m, n) => m.y - n.y)) {
      if (q.y - this._floor(q) > 0.12) this._fall(q);
    }
  }

  /** Dibi oyulan yapı eğilip devrilir, üstündekilerle birlikte dağılır. */
  topple({ object: o, x, z }) {
    const c = this.castle, group = [o, ...c.dependents(o)], pivot = new THREE.Group(), l = Math.hypot(x, z) || 1, axis = new THREE.Vector3(z / l, 0, -x / l), R = c.radius(o) * 0.5;
    if (this.selected && group.includes(this.selected)) this.select(null);
    for (const g of group) { g.falling = true; if (g.kind === 'mold') c.restamp(g, new Set(group)); }
    pivot.position.set(o.x + (x / l) * R, o.y, o.z + (z / l) * R); c.group.add(pivot); pivot.updateMatrixWorld(true); for (const g of group) pivot.attach(g.mesh);
    this.sound.crumble();
    let done = false;
    const land = () => { done = true; this.falls.delete(land); for (const g of group) { c.group.attach(g.mesh); g.falling = false; if (!c.objects.has(g.id)) { c.group.remove(g.mesh); continue; } c.pose(g); if (g.kind === 'mold') c.stamp(g); } c.group.remove(pivot); };
    this.falls.add(land);
    this.effects.animate(1.05, (k) => { if (done) return; pivot.quaternion.setFromAxisAngle(axis, 0.62 * k * k * k + 0.012 * Math.sin(k * 40) * (1 - k)); pivot.position.y = o.y - 0.07 * k * k; c.changed = true; }, () => {
      if (done) return;                                       // geri alma veya araç değişimi devrilmeyi kesti
      land();
      const own = !this.history.open; if (own) this.history.begin();
      const lean = (g) => (g.y - o.y) * 0.5;
      for (const g of group.reverse()) if (c.objects.has(g.id)) {
        const d = lean(g); g.x = clamp(g.x + (x / l) * d, -LIMIT, LIMIT); g.z = clamp(g.z + (z / l) * d, -LIMIT, LIMIT);
        if (g.kind === 'mold') this.crumble(g, false); else { g.on = null; if (g.up) g.up = null; g.y = this.field.topAt(g.x, g.z); c.pose(g); }
      }
      if (own) this.history.close(); this.emit('change');
    });
  }

  /** Yıkar: yapı kuma dönüşür, üstündekiler aşağı düşer. */
  crumble(o, drop = true) {
    const c = this.castle, above = drop ? [...c.objects.values()].filter((q) => q.on === o.id) : [];
    if (o.kind === 'deco') { c.remove(o); this.sound.click(); return; }
    const R = c.radius(o), tall = (o.base.grid.ny * o.base.grid.h - 0.1) * o.scale, y = o.y;
    c.remove(o); this.sound.crumble();
    for (let k = 0; k < 7; k++) this.effects.burst(o.x, y + (tall * k) / 7, o.z, R * (0.2 + 0.4 * Math.random()), 24, 0.7, 0.026);
    // Yıkılan kum yere gevşek bir yığın bırakır
    const [a, b] = o.def.footprint || [R * 0.7, R * 0.7];
    for (let k = 0; k < 14; k++) { const [x, z] = c.toWorld(o, (Math.random() * 2 - 1) * a * 0.75, (Math.random() * 2 - 1) * b * 0.75); this.field.pour(x, z, (0.16 + 0.16 * Math.random()) * Math.max(0.7, o.scale), Math.min(0.12, tall * 0.11), 0.4); }
    c.clods.scatter(o.x, o.z, R * 1.5, 60, 0.05);
    for (const q of above.sort((m, n) => m.y - n.y)) this._fall(q);
  }
  /** Nesnenin altındaki yüzeyin yüksekliği; nesnenin ve üstündekilerin kendisi sayılmaz. */
  _floor(q) {
    const c = this.castle; if (q.kind !== 'mold') return this.field.topAt(q.x, q.z);
    const own = [q, ...c.dependents(q)].filter((g) => g.kind === 'mold'), skip = new Set(own);
    for (const g of own) c.restamp(g, skip);
    const y = c.rest(q.type, q.x, q.z, { rot: q.rot, scale: q.scale, n: q.n || 3 });
    for (const g of own) c.stamp(g);
    return y;
  }
  /** Dayanağı kalmayan nesneyi (üstündekilerle) altındaki yüzeye düşürür. */
  _fall(q) {
    const c = this.castle, from = q.y, target = this._floor(q);
    q.on = null; if (q.up) q.up = null;
    const { group, old } = this.transform(q, { y: target }); this._restamp(group, old); if (q.kind === 'mold') c.seat(q);
    const start = from - target; if (start <= 0.03) return;
    this.effects.animate(Math.min(0.6, Math.sqrt(start / 5)), (k) => { for (const g of group) { g.mesh.position.y = g.y + start * (1 - k * k); } c.changed = true; }, () => { this.sound.thud(); this.effects.burst(q.x, target, q.z, 0.3, 14, 0.4); });
  }

  /* ---- Sürekli araçlar ---- */

  _makeRing() {
    const n = 72, g = new THREE.BufferGeometry(), idx = [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 6), 3));
    for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthTest: false, side: THREE.DoubleSide })); m.frustumCulled = false; m.visible = false; return m;
  }
  _drawRing(p, r) {
    const a = this.ring.geometry.attributes.position, n = 72;
    for (let i = 0; i <= n; i++) { const t = (i / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); for (let k = 0; k < 2; k++) { const q = r + k * 0.018, x = p.x + c * q, z = p.z + s * q; a.setXYZ(i * 2 + k, x, Math.max(this.field.sandAt(x, z), this.field.waterAt(x, z)) + 0.012, z); } }
    a.needsUpdate = true; this.ring.visible = true;
  }

  _strokeBrush(kind, hit, dt) {
    const s = this.stroke, f = this.field, r = this.size[kind] * BRUSHES[kind], p = hit.point;
    s.clock -= dt; const moved = Math.hypot(p.x - s.last.x, p.z - s.last.z), steps = Math.max(1, Math.ceil(moved / (r * 0.3)));
    if (hit.object?.kind === 'mold' && (kind === 'kaz' || kind === 'dok')) {
      // Kalıptan çıkan yapıyı oyma ya da üstüne kum ekleme
      const R = Math.max(0.045, r * 0.4); s.travel += p.distanceTo(s.last);
      if (s.clock <= 0 || s.travel > R * 0.5) { const q = p.clone().addScaledVector(hit.normal, kind === 'kaz' ? R * 0.42 : -R * 0.45); this.castle.sculpt(hit.object, q.x, q.y, q.z, R, kind === 'dok'); s.clock = 0.11; s.travel = 0; for (let k = 0; k < 4; k++) this.effects.sand.emit(p.x, p.y, p.z, hit.normal.x * 0.6 + Math.random() * 0.4 - 0.2, 0.4 * Math.random(), hit.normal.z * 0.6 + Math.random() * 0.4 - 0.2, 0.008 + Math.random() * 0.010, 2); }
      s.last.copy(p); return;
    }
    const travel = Math.min(moved, 1.2);
    for (let k = 1; k <= steps; k++) {
      const x = lerp(s.last.x, p.x, k / steps), z = lerp(s.last.z, p.z, k / steps);
      if (kind === 'kaz') { f.dig(x, z, r, (0.42 * dt + 0.62 * travel * (0.3 / r) * 0.8) / steps); }
      else if (kind === 'dok') f.pour(x + (Math.random() - 0.5) * r * 0.5, z + (Math.random() - 0.5) * r * 0.5, r * 0.75, (0.85 * dt + 0.10 * travel) / steps);
      else if (kind === 'duzle') f.flatten(x, z, r * 1.15, s.level, Math.min(1, (6 * dt + 1.2 * travel) / steps));
      else f.addWater(x, z, r * 0.8, (0.5 * dt) / steps);
    }
    if (kind === 'kaz') { this.castle.clearDrips(p.x, p.z, r * 0.9); if (Math.random() < 0.7) this.effects.burst(p.x, f.sandAt(p.x, p.z), p.z, r * 0.7, 2, 0.45, 0.016);
      s.crumbs = (s.crumbs || 0) + travel + 0.3 * dt; while (s.crumbs > 0.045) { s.crumbs -= 0.045; const a = Math.random() * 6.283, q = r * (0.95 + 0.55 * Math.random()), x = p.x + Math.cos(a) * q, z = p.z + Math.sin(a) * q; if (this._inside({ x, z }) && f.waterAt(x, z) < -1) this.castle.clods.add(x, z, 0.007 + 0.026 * Math.random() ** 2.5); } }
    s.last.copy(p);
  }

  _poseTool(kind, hit, dt, t) {
    const m = this.tools[kind], p = hit.point, az = this.orbit.now.az, busy = !!this.stroke, r = this.size[kind];
    m.visible = true; m.scale.setScalar(kind === 'kaz' ? 0.55 + r * 1.2 : 0.7 + r * 0.8);
    if (kind === 'kaz') { const w = busy ? Math.sin(t * 11) : 0; m.position.set(p.x, p.y - (busy ? 0.09 : -0.03) + 0.03 * w, p.z); m.rotation.set(-0.42 + 0.10 * w, az - 0.35, -0.42, 'YXZ'); }
    else if (kind === 'duzle') { m.position.set(p.x, p.y + 0.012 + (busy ? 0 : 0.10), p.z); m.rotation.set(0, az + (busy ? 0.12 * Math.sin(t * 9) : 0), 0); }
    else {
      m.position.set(p.x + Math.cos(az) * 0.34, p.y + 0.78, p.z - Math.sin(az) * 0.34); m.rotation.set(0, az, busy ? 1.95 : 0.5, 'YXZ');
      if (busy) for (let k = 0; k < 7; k++) {
        const a = Math.random() * 6.28, q = Math.random() * 0.07, x = p.x + Math.cos(a) * q, z = p.z + Math.sin(a) * q, y = p.y + 0.62 + Math.random() * 0.12;
        (kind === 'su' ? this.effects.water : this.effects.sand).emit(x, y, z, (Math.random() - 0.5) * 0.25, -0.6, (Math.random() - 0.5) * 0.25, kind === 'su' ? 0.012 + Math.random() * 0.016 : 0.008 + Math.random() * 0.012, kind === 'su' ? 1.2 : 0.8);
      }
    }
    this.castle.changed = true;
  }

  _drip(hit, dt) {
    const p = hit.point; this.dripClock -= dt;
    while (this.dripClock <= 0) {
      this.dripClock += 0.055; const k = this.size.damlat, j = 0.055 * k, x = p.x + (Math.random() + Math.random() - 1) * j, z = p.z + (Math.random() + Math.random() - 1) * j, size = (0.034 + 0.030 * Math.random()) * k, y = this.field.topAt(x, z) + 0.55;
      this.effects.sand.emit(x, y, z, 0, -1.2, 0, size * 0.5, 0.24);
      const stroke = this.stroke; setTimeout(() => { if (this.stroke === stroke || !this.stroke) { this.castle.addDrip(x, z, size); if (Math.random() < 0.4) this.sound.drop(); } }, 210);
    }
  }

  update(dt, t) {
    const p = this.pointer, kind = this.tool;
    this.activeSound = null;
    if (!p) return;
    if (this.stroke?.kind === 'move') { this._dragMove(this.stroke); return; }
    if (kind === 'duzenle' || kind === 'yik') return;
    const hit = this.pick(p.x, p.y);
    if (!hit || !this._inside(hit.point)) { if (!this.stroke) this._hide(); return; }
    if (kind === 'kalip' || kind === 'susle') { if (!this.effects.jobs.length || this.stroke) this._preview(hit); return; }
    if (kind === 'damlat') { this._drawRing(hit.point, 0.09 * this.size.damlat); if (this.stroke) { this._drip(hit, dt); this.activeSound = 'pour'; } return; }
    if (this.stroke) { this._strokeBrush(kind, hit, dt); this.activeSound = kind === 'kaz' || kind === 'duzle' ? 'dig' : kind === 'su' ? 'water' : 'pour'; }
    this._poseTool(kind, hit, dt, t);
    if (!hit.object) this._drawRing(hit.point, this.size[kind] * BRUSHES[kind]); else this.ring.visible = false;
  }
}
