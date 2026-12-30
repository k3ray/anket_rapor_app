// Kumsaldaki nesneler: kalıptan çıkan yapılar, süsler ve damlatılan kum.
import * as THREE from '../../vendor/three.module.min.js';
import { SandField } from '../core/field.js';
import { clamp, noise3 } from '../core/math.js';
import { resolveMold } from '../core/molds.js';
import { sandMaterial } from '../render/sand.js';
import { decoById, makeDeco } from '../render/toys.js';

const { NONE } = SandField;
const MAX_DRIPS = 5000;
const DRY_SECONDS = 100;   // kalıptan çıkan nemli kumun renginin açılma süresi
const OYMA = 0, EKLEME = 1, KOPMA = 2, KESME = 3;   // yapıya sırayla uygulanan işlem türleri (kayıtta saklanır)
const WEAK = 0.7;          // tabanın bu oranı kalınca yapı devrilir

export class Castle {
  constructor(field, store, shared, clods) {
    this.field = field; this.store = store; this.shared = shared; this.clods = clods;
    this.group = new THREE.Group();
    this.objects = new Map(); this.nextId = 1;
    this.drips = []; this.sculpting = new Set();
    const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.16 * noise3(x * 1.7, y * 1.7, z * 1.7) + 0.05 * noise3(x * 6, y * 6, z * 6);
      p.setXYZ(i, x * k, y * k * 0.72, z * k);
    }
    g.computeVertexNormals();
    const m = sandMaterial('SAND_LOOSE', shared); m.userData.damp.value = 0.82;
    this.dripMesh = new THREE.InstancedMesh(g, m, MAX_DRIPS);
    this.dripMesh.count = 0; this.dripMesh.frustumCulled = false; this.dripMesh.castShadow = this.dripMesh.receiveShadow = true;
    this.group.add(this.dripMesh);
    this.changed = true;      // gölge haritası yenilensin
  }

  /* ---- Nesne yaşam döngüsü ---- */

  /** Kaydedilebilir düz durum listesi. */
  snapshot() {
    return [...this.objects.values()].map(({ id, kind, type, x, y, z, rot, scale, n, ops, seed, on, up }) => ({ id, kind, type, x, y, z, rot, scale, n, ops, seed, on, up }));
  }

  add(state, { fresh = false } = {}) {
    const o = { kind: 'mold', rot: 0, scale: 1, n: 0, ops: [], seed: 0.5, on: null, up: null, ...state };
    o.id ??= this.nextId; this.nextId = Math.max(this.nextId, o.id + 1);
    o.age = fresh ? 0 : DRY_SECONDS;
    if (o.kind === 'mold') {
      o.def = resolveMold(o.type, o.n || 3); o.base = this.store.get(o.type, o.n);
      if (!o.base) throw new Error(`Kalıp hazır değil: ${o.type}`);
      o.mesh = new THREE.Mesh(o.base.geometry, sandMaterial('SAND_OBJECT', this.shared));
      o.mesh.castShadow = o.mesh.receiveShadow = true;
      if (o.ops.length) this._rebuild(o);
    } else o.mesh = makeDeco(o.type, o.seed, this.shared.uTime);
    this.objects.set(o.id, o); this.group.add(o.mesh);
    this.pose(o); if (o.kind === 'mold') { this.stamp(o); this.litter(o); }
    return o;
  }

  remove(o) {
    this.group.remove(o.mesh); this.objects.delete(o.id); this.sculpting.delete(o); this.clods.forget(o.id);
    if (o.kind === 'mold') { o.mesh.material.dispose(); o.own?.geometry?.dispose(); this.restamp(o); }
    this.changed = true;
  }

  /** Geri al / yinele ve kayıt yükleme: sahneyi verilen duruma getirir. */
  restore(list) {
    const keep = new Map(list.map((s) => [s.id, s]));
    for (const o of [...this.objects.values()]) {
      const s = keep.get(o.id);
      if (!s) { this.remove(o); continue; }
      const moved = ['x', 'y', 'z', 'rot', 'scale', 'on'].some((k) => o[k] !== s[k]), carved = o.ops !== s.ops;
      if (moved || carved) {
        const old = { ...o }; Object.assign(o, s);
        if (carved) this._rebuild(o);
        this.pose(o); if (o.kind === 'mold') { this.restamp(old); this.stamp(o); this.litter(o); }
      }
      keep.delete(o.id);
    }
    for (const s of keep.values()) this.add(s);
    this.changed = true;
  }

  pose(o) {
    const lift = o.kind === 'deco' ? 0 : -0.004;
    o.mesh.position.set(o.x, o.y + lift, o.z); o.mesh.scale.setScalar(o.scale);
    if (o.up) {
      o.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...o.up)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.rot));
    } else o.mesh.rotation.set(0, o.rot, 0);
    this.changed = true;
  }

  /* ---- Simülasyon alanına işleme ---- */

  toLocal(o, x, z) { const c = Math.cos(o.rot), s = Math.sin(o.rot), dx = (x - o.x) / o.scale, dz = (z - o.z) / o.scale; return [dx * c - dz * s, dx * s + dz * c]; }
  toWorld(o, x, z) { const c = Math.cos(o.rot), s = Math.sin(o.rot); return [o.x + (x * c + z * s) * o.scale, o.z + (z * c - x * s) * o.scale]; }
  volume(o) { return o.own || o.base; }

  _bounds(o) {
    const g = this.volume(o).grid, w = Math.max(Math.abs(g.ox), Math.abs(g.ox + g.nx * g.h)), d = Math.max(Math.abs(g.oz), Math.abs(g.oz + g.nz * g.h));
    const c = Math.abs(Math.cos(o.rot)), s = Math.abs(Math.sin(o.rot)), ex = (w * c + d * s) * o.scale, ez = (w * s + d * c) * o.scale, f = this.field;
    return { x0: f.cell(o.x - ex), x1: f.cell(o.x + ex), z0: f.cell(o.z - ez), z1: f.cell(o.z + ez) };
  }
  _write(o, r) {
    const f = this.field, { grid: g, columns } = this.volume(o), c = Math.cos(o.rot), s = Math.sin(o.rot);
    for (let iz = r.z0; iz <= r.z1; iz++) for (let ix = r.x0, i = iz * f.n + ix; ix <= r.x1; ix++, i++) {
      const dx = (f.pos(ix) - o.x) / o.scale, dz = (f.pos(iz) - o.z) / o.scale;
      const a = Math.round((dx * c - dz * s - g.ox) / g.h), b = Math.round((dx * s + dz * c - g.oz) / g.h);
      if (a < 0 || b < 0 || a >= g.nx || b >= g.nz) continue;
      const k = b * g.nx + a, top = columns.top[k], flow = columns.flow[k];
      if (top > -50) f.moldTop[i] = Math.max(f.moldTop[i], o.y + top * o.scale);
      if (flow > -50) f.moldFlow[i] = Math.max(f.moldFlow[i], o.y + flow * o.scale);
    }
  }
  stamp(o) { const r = this._bounds(o); this._write(o, r); this.field.updateSolid(r); }
  /** Bir nesnenin kapladığı bölgeyi kalan nesnelerle yeniden hesaplar. */
  restamp(old, skip = null) {
    const f = this.field, r = this._bounds(old);
    for (let z = r.z0; z <= r.z1; z++) { const a = z * f.n; f.moldTop.fill(NONE, a + r.x0, a + r.x1 + 1); f.moldFlow.fill(NONE, a + r.x0, a + r.x1 + 1); }
    for (const o of this.objects.values()) {
      if (o.kind !== 'mold' || o === old || skip?.has(o)) continue;
      const b = this._bounds(o), q = { x0: Math.max(r.x0, b.x0), x1: Math.min(r.x1, b.x1), z0: Math.max(r.z0, b.z0), z1: Math.min(r.z1, b.z1) };
      if (q.x0 <= q.x1 && q.z0 <= q.z1) this._write(o, q);
    }
    f.updateSolid(r);
  }

  /** Taban sınırına işaretli uzaklık (içeride negatif). */
  footprint(o) {
    const g = this.volume(o).grid, x1 = g.ox + (g.nx - 1) * g.h, z1 = g.oz + (g.nz - 1) * g.h;
    return (wx, wz) => {
      const [x, z] = this.toLocal(o, wx, wz), cx = clamp(x, g.ox, x1), cz = clamp(z, g.oz, z1);
      return (g.sample(cx, 0.03, cz) + Math.hypot(x - cx, z - cz)) * o.scale;
    };
  }
  radius(o) { const [a, b] = o.def.footprint || [o.def.radius * 1.15, o.def.radius * 1.15]; return Math.hypot(a, b) * o.scale; }

  /** Kalıbın oturacağı yükseklik ve altındaki nesne. */
  rest(type, x, z, { rot = 0, scale = 1, n = 3, ground = false } = {}) {
    const f = this.field, def = resolveMold(type, n), probe = { x, z, rot, scale }, at = ground ? (a, b) => f.sandAt(a, b) : (a, b) => f.topAt(a, b), v = [];
    if (def.bridge) {
      const end = (s) => { let m = 0; for (const e of [-0.12, 0, 0.12]) m += at(...this.toWorld(probe, s * def.span, e)) / 3; return m; };
      return Math.max(end(-1), end(1)) - 0.03 * scale;
    }
    if (def.drag) {
      const L = def.footprint[0] * 0.96; for (let k = 0; k <= 12; k++) v.push(at(...this.toWorld(probe, (k / 6 - 1) * L, 0)));
    } else for (let k = 0; k < 9; k++) { const a = k * 0.785, r = k ? def.radius * 0.36 : 0; v.push(at(...this.toWorld(probe, Math.cos(a) * r, Math.sin(a) * r))); }
    v.sort((a, b) => a - b);
    return v[v.length >> 1];
  }

  /** Kuma oturtur: tabanı düzler, çevresine dökülen kumu yığar. */
  seat(o) {
    const f = this.field;
    if (Math.abs(o.y - f.sandAt(o.x, o.z)) < 0.12 || o.def.bridge || (o.def.drag && !o.on)) f.seat(o.x, o.z, this.radius(o) + 0.05, o.y + 0.004, this.footprint(o));
  }

  /** Kuma oturan yapının dibine dökülmüş topaklar serper. */
  litter(o) { if (o.on === null && !o.def.bridge) this.clods.ring(o, this.radius(o), this.footprint(o)); }

  /** Bir nesneye dayanan her şey (zincirleme). */
  dependents(o) {
    const out = [];
    for (let i = 0, queue = [o]; i < queue.length; i++) for (const c of this.objects.values()) if (c.on === queue[i].id && c !== o && !out.includes(c)) { out.push(c); queue.push(c); }
    return out;
  }

  /* ---- Oyma ve ekleme ---- */

  sculpt(o, wx, wy, wz, r, add) {
    const [x, z] = this.toLocal(o, wx, wz), y = (wy - o.y) / o.scale;
    this._own(o, add); this._op(o, [x, y, z, r / o.scale, add ? EKLEME : OYMA]); this.sculpting.add(o);
  }
  /** İşlemi hacme uygular ve listeye ekler; liste baştan oynatılınca aynı yapı çıkar. */
  _op(o, op) {
    op = op.map((v) => Math.round(v * 1e4) / 1e4); const cut = this._apply(o.own.grid, op);
    if (op[4] === KOPMA && !cut) return null;
    o.ops = [...o.ops, op]; o.own.dirty = true; o.own.version++;
    return cut;
  }
  _apply(grid, [x, y, z, r, kind]) { return kind === KOPMA ? grid.settle() : kind === KESME ? grid.cut(y) : grid.sculpt(x, y, z, r, kind === EKLEME); }
  _own(o, grow) {
    if (!o.own) o.own = { grid: o.base.grid.clone(), columns: o.base.columns, geometry: null, grown: false, version: 0 };
    if (grow && !o.own.grown) { o.own.grid = o.own.grid.grown(0.34); o.own.grown = true; }
  }
  _rebuild(o) {
    o.own?.geometry?.dispose(); o.own = null; o.rim = null;
    if (!o.ops.length) { o.mesh.geometry = o.base.geometry; return; }
    this._own(o, o.ops.some((p) => p[4] === EKLEME));
    for (const op of o.ops) this._apply(o.own.grid, op);
    this._remesh(o); o.own.columns = o.own.grid.columns();
  }
  _remesh(o) { this._show(o, this.store.mesh(o.own.grid, o.base.grid)); o.own.dirty = false; }
  _show(o, geometry) { const old = o.own.geometry; o.own.geometry = o.mesh.geometry = geometry; old?.dispose(); this.changed = true; }

  /* ---- Aşınma ve yıkılma ---- */

  /** Desteksiz kalan parçaları düşürür. Zayıf boyun yalnızca "Gerçek deniz" açıkken kopar. @returns {{x,y,z,volume}|null} dünya konumunda düşen parça */
  settle(o) {
    let gone = this._op(o, [0, 0, 0, 0, KOPMA]);
    if (this.field.erosion) {
      const g = o.own.grid, tall = g.oy + g.ny * g.h, areas = []; for (let y = 0.04; y < tall; y += 0.03) areas.push([y, g.slice(y).area]);
      let above = 0, neck = null; for (let k = areas.length - 1; k >= 0; k--) { const [y, a] = areas[k]; if (a > 0 && a < above * 0.13) neck = y; above = Math.max(above, a); }
      if (neck !== null) gone = this._op(o, [0, neck, 0, 0, KESME]) || gone;
    }
    if (!gone) return null;
    const [x, z] = this.toWorld(o, gone.x, gone.z);
    return { x, y: o.y + gone.y * o.scale, z, volume: gone.volume * o.scale ** 3 };
  }

  /** "Gerçek deniz": suya değen yapı dipten oyulur. @returns {{object, x, z}|null} tabanı tükenen yapı ve devrileceği yön */
  weather(dt) {
    this._weather = (this._weather || 0) + dt;
    if (!this.field.erosion || this._weather < 0.25) return null;
    const step = this._weather; this._weather = 0;
    for (const o of this.objects.values()) if (o.kind === 'mold' && !o.held && !o.falling && !this.sculpting.has(o) && o.mesh.visible && this._wash(o, step)) {
      const now = o.own.grid.slice(0.05), was = o.base.grid.slice(0.05), [x, z] = this.toWorld({ ...o, x: 0, z: 0 }, was.x - now.x, was.z - now.z);
      return { object: o, x, z };
    }
    return null;
  }
  _wash(o, dt) {
    const f = this.field; let bitten = false;
    o.rim ||= this.volume(o).grid.rim(0.05, 0.15);
    for (const p of o.rim) {
      const gap = 0.05 / o.scale, [x, z] = this.toWorld(o, p.x + p.nx * gap, p.z + p.nz * gap), i = f.index(x, z), level = (f.waterAt(x, z) - o.y) / o.scale;
      // Su tabana değmese de hemen altındaki kıyıyı yalıyorsa yapının dibi yavaşça boşalır
      const under = level < 0.008 && level > -0.3 && f.depth[i] > 0.01;
      if (level > 0.6 || (level < 0.008 && !under)) continue;
      p.wear += dt * (0.02 + 1.3 * Math.min(1, Math.hypot(f.velX[i], f.velZ[i]))) * (under ? 0.5 : 1) * (0.5 + Math.random());
      if (p.wear < 1) continue;
      const r = 0.075 + 0.045 * Math.random(); p.wear = 0; this._own(o, false);
      this._op(o, [p.x + p.nx * r * 0.6, Math.max(0.02, level * 0.7), p.z + p.nz * r * 0.6, r, OYMA]);
      p.x -= p.nx * 0.034; p.z -= p.nz * 0.034; bitten = true;
      this.onWash?.(x, f.waterAt(x, z), z);
    }
    if (!bitten) return false;
    for (const y of [0.03, 0.08, 0.14, 0.2]) if (o.own.grid.slice(y).area < WEAK * o.base.grid.slice(y).area) return true;
    return false;
  }

  /* ---- Damlatma ---- */

  addDrip(x, z, size) {
    if (this.drips.length >= MAX_DRIPS) return null;
    const f = this.field;
    // Damla dik yamaçta tutunamaz, alçak tarafa kayar
    for (let k = 0; k < 6; k++) {
      const h = f.topAt(x, z); let best = h, bx = x, bz = z; const step = size * 0.9;
      for (let a = 0; a < 6.2; a += 1.047) { const nx = x + Math.cos(a + k) * step, nz = z + Math.sin(a + k) * step, q = f.topAt(nx, nz); if (q < best) { best = q; bx = nx; bz = nz; } }
      if (h - best < step * 2.9 || Math.random() < 0.22) break;
      x = bx; z = bz;
    }
    const d = { x, y: f.topAt(x, z) + size * 0.22, z, s: size, r: Math.random() * 6.28 };
    this.drips.push(d); this._placeDrip(this.drips.length - 1); this.dripMesh.count = this.drips.length; this._stampDrip(d, true); this.changed = true;
    return d;
  }
  _placeDrip(i) {
    const d = this.drips[i], o = this._tmp ||= new THREE.Object3D();
    o.position.set(d.x, d.y, d.z); o.rotation.set(0.25 * Math.sin(d.r * 7), d.r, 0.25 * Math.cos(d.r * 5)); o.scale.set(d.s, d.s * (0.85 + 0.3 * Math.abs(Math.sin(d.r * 3))), d.s); o.updateMatrix();
    this.dripMesh.setMatrixAt(i, o.matrix); this.dripMesh.instanceMatrix.needsUpdate = true;
  }
  _stampDrip(d, sync) {
    const f = this.field, r = f.rect(d.x, d.z, d.s * 1.05);
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0, i = z * f.n + x; x <= r.x1; x++, i++) {
      const q = Math.hypot(f.pos(x) - d.x, f.pos(z) - d.z) / (d.s * 1.05); if (q < 1) f.drip[i] = Math.max(f.drip[i], d.y + d.s * 0.7 * Math.sqrt(1 - q * q));
    }
    if (sync) f.updateSolid(r);
  }
  setDrips(list) {
    this.drips = list.slice(0, MAX_DRIPS); this.field.drip.fill(NONE);
    this.drips.forEach((d, i) => { this._placeDrip(i); this._stampDrip(d, false); });
    this.dripMesh.count = this.drips.length; this.field.updateSolid(); this.changed = true;
  }
  clearDrips(x, z, r) {
    const left = this.drips.filter((d) => Math.hypot(d.x - x, d.z - z) > r);
    const gone = this.drips.length - left.length; if (gone) this.setDrips(left); return gone;
  }

  /* ---- Kare güncellemesi ---- */

  update(dt, now) {
    for (const o of this.objects.values()) {
      if (o.kind === 'mold') { if (o.age <= DRY_SECONDS) { o.age += dt; o.mesh.material.userData.damp.value = 0.58 + 0.42 * Math.exp((-3 * o.age) / DRY_SECONDS); } }
      else if (o.on === null && !o.held) { const y = this.field.sandAt(o.x, o.z); if (Math.abs(y - o.y) > 0.002) { o.y += (y - o.y) * Math.min(1, dt * 14); this.pose(o); } }
    }
    if (this.clods.update(dt)) this.changed = true;
    if (!this._meshing) for (const o of this.objects.values()) if (o.own?.dirty && !this.sculpting.has(o)) { this._meshLater(o); break; }
    for (const o of this.sculpting) {
      if (!o.own?.dirty || now < (this._nextMesh || 0)) continue;
      const t = performance.now(); this._remesh(o); this._nextMesh = now + ((performance.now() - t) / 1000) * 2;
      break;
    }
  }
  /** Aşınan yapının ağını arka planda yeniler. */
  _meshLater(o) {
    const { own } = o, version = own.version, job = this.store.meshLater(own.grid, o.base.grid);
    if (!job) { this._remesh(o); this._columns(o); return; }
    this._meshing = true;
    job.then((geometry) => {
      this._meshing = false; if (!geometry) return;
      if (o.own !== own || !this.objects.has(o.id)) { geometry.dispose(); return; }
      this._show(o, geometry); own.dirty = own.version !== version; if (!o.held) this._columns(o);
    });
  }
  _columns(o) { o.own.columns = o.own.grid.columns(); this.restamp(o); this.stamp(o); }

  /** Oyma bitince kopan parçaları düşürür, su ve istifleme haritalarını yeniler. @returns {{object, x, y, z, volume}[]} */
  finishSculpt() {
    const fallen = [];
    for (const o of this.sculpting) {
      if (!o.own) continue;
      const gone = this.settle(o); if (gone) fallen.push({ object: o, ...gone });
      if (o.own.dirty) this._remesh(o); this._columns(o); o.rim = null;
    }
    this.sculpting.clear();
    return fallen;
  }

  /** Işına en yakın kalıp veya süs. */
  raycast(origin, dir, skip) {
    let best = null;
    for (const o of this.objects.values()) {
      if (skip?.has(o) || !o.mesh.visible) continue;
      if (o.kind === 'mold') {
        const g = this.volume(o).grid, c = Math.cos(o.rot), s = Math.sin(o.rot), [px, pz] = this.toLocal(o, origin.x, origin.z), py = (origin.y - o.y) / o.scale;
        const dx = dir.x * c - dir.z * s, dz = dir.x * s + dir.z * c, t = g.raycast(px, py, pz, dx, dir.y, dz) * o.scale;
        if (t > 0 && (!best || t < best.t)) {
          const k = t / o.scale, x = px + dx * k, y = py + dir.y * k, z = pz + dz * k, e = g.h;
          const a = g.sample(x + e, y, z) - g.sample(x - e, y, z), b = g.sample(x, y + e, z) - g.sample(x, y - e, z), w = g.sample(x, y, z + e) - g.sample(x, y, z - e);
          best = { t, object: o, normal: new THREE.Vector3(a * c + w * s, b, w * c - a * s).normalize() };
        }
      } else {
        const d = decoById[o.type], h = (d.upright ? d.tall : d.tall * 0.5) * o.scale, r = d.r * o.scale, up = o.up || [0, 1, 0];
        for (let k = 0; k <= 4; k++) {
          const cx = o.x + (up[0] * h * k) / 4 - origin.x, cy = o.y + (up[1] * h * k) / 4 - origin.y, cz = o.z + (up[2] * h * k) / 4 - origin.z, b = cx * dir.x + cy * dir.y + cz * dir.z, q = cx * cx + cy * cy + cz * cz - b * b;
          if (q < r * r && b > 0) { const t = b - Math.sqrt(r * r - q); if (!best || t < best.t) best = { t, object: o, normal: new THREE.Vector3(0, 1, 0) }; }
        }
      }
    }
    return best;
  }
}
