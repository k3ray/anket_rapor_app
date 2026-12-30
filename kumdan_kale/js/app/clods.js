// Kum topakları: yapı diplerinde, kazı kenarında ve yıkıntıda kalan küçük parçalar. Kaydedilmez, konumdan yeniden türetilir.
import * as THREE from '../../vendor/three.module.min.js';
import { noise3, rng } from '../core/math.js';
import { sandMaterial } from '../render/sand.js';

export class Clods {
  constructor(field, shared, max) {
    this.field = field; this.max = max; this.list = []; this.seen = -1; this.wait = 0; this.o = new THREE.Object3D();
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.42 * noise3(x * 1.9 + 4, y * 1.9, z * 1.9); p.setXYZ(i, x * k, y * k * 0.78, z * k); }
    g.computeVertexNormals();
    const m = sandMaterial('SAND_LOOSE', shared); m.userData.damp.value = 0.3;
    this.mesh = new THREE.InstancedMesh(g, m, max); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
  }
  add(x, z, size, owner = 0) {
    if (this.list.length >= this.max) { const k = this.list.findIndex((c) => !c.owner); this.list.splice(Math.max(0, k), 1); }
    this.list.push({ x, z, s: size, owner, r: x * 91.7 + z * 57.3, wet: 0 }); this.seen = -1;
  }
  /** Yapının dibine dökülmüş topaklar. inside(x, z): taban sınırına uzaklık. */
  ring(o, radius, inside) {
    this.forget(o.id); const r = rng(o.id * 7919 + 13), want = Math.min(70, Math.round(26 * radius * 1.6));
    for (let k = 0, n = 0; k < want * 14 && n < want; k++) {
      const a = r() * 6.283, q = Math.sqrt(r()) * (radius + 0.22), x = o.x + Math.cos(a) * q, z = o.z + Math.sin(a) * q, d = inside(x, z);
      if (d < 0.004 || r() < d * 5.5) continue;
      this.add(x, z, (0.006 + 0.022 * r() ** 2.6) * Math.min(1.2, o.scale), o.id); n++;
    }
  }
  scatter(x, z, radius, count, size) { for (let k = 0; k < count; k++) { const a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * radius; this.add(x + Math.cos(a) * q, z + Math.sin(a) * q, size * (0.3 + Math.random() ** 2)); } }
  forget(id) { const n = this.list.length; this.list = this.list.filter((c) => c.owner !== id); if (n !== this.list.length) this.seen = -1; }
  /** Geri alınan bölgedeki sahipsiz topakları kaldırır. */
  sweep({ x0, x1, z0, z1 }) { const f = this.field; this.list = this.list.filter((c) => { const i = f.index(c.x, c.z), x = i % f.n, z = (i / f.n) | 0; return c.owner || x < x0 || x > x1 || z < z0 || z > z1; }); this.seen = -1; }
  clear() { this.list = []; this.seen = -1; }

  /** Zemin değiştikçe topakları yeniden oturtur; suya düşenler erir, üstü kapananlar kalkar. */
  update(dt) {
    this.wait -= dt; if (this.wait > 0) return false;
    this.wait = 0.25; const f = this.field, was = this.list.length;
    this.list = this.list.filter((c) => { const i = f.index(c.x, c.z); c.wet = f.depth[i] > 0.015 ? c.wet + 0.25 : 0; return c.wet < 3 && f.moldTop[i] < f.ground[i] + 0.015; });
    if (this.seen === f.version && was === this.list.length) return false;
    this.seen = f.version; const { o } = this;
    this.list.forEach((c, i) => { o.position.set(c.x, f.sandAt(c.x, c.z) + c.s * 0.28, c.z); o.rotation.set(c.r, c.r * 1.3, c.r * 0.7); o.scale.setScalar(c.s); o.updateMatrix(); this.mesh.setMatrixAt(i, o.matrix); });
    this.mesh.count = this.list.length; this.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }
}
