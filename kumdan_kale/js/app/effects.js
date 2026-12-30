// Kum ve su parçacıkları ile kısa canlandırmalar.
import * as THREE from '../../vendor/three.module.min.js';
import { noise3 } from '../core/math.js';
import { sandMaterial } from '../render/sand.js';

class Particles {
  constructor(geometry, material, max) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max); this.mesh.frustumCulled = false; this.mesh.count = 0;
    this.max = max; this.list = []; this.o = new THREE.Object3D();
  }
  emit(x, y, z, vx, vy, vz, size, life) { if (this.list.length < this.max) this.list.push({ x, y, z, vx, vy, vz, s: size, life, r: Math.random() * 9 }); }
  update(dt, field, splash) {
    const o = this.o; let n = 0;
    for (const p of this.list) {
      p.life -= dt; if (p.life <= 0) continue;
      if (!p.still) {
        p.vy -= 9.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += dt * 7;
        const h = Math.max(field.topAt(p.x, p.z), splash ? field.waterAt(p.x, p.z) : -9);
        if (p.y < h + p.s * 0.3) { if (splash) continue; p.y = h + p.s * 0.25; p.vx *= 0.35; p.vz *= 0.35; p.vy = Math.abs(p.vy) > 1 ? -p.vy * 0.16 : 0; if (Math.hypot(p.vx, p.vy, p.vz) < 0.25) p.still = true; }
      }
      const s = p.s * Math.min(1, p.life * 3); o.position.set(p.x, p.y, p.z); o.rotation.set(p.r, p.r * 1.7, 0); o.scale.setScalar(s); o.updateMatrix(); this.mesh.setMatrixAt(n, o.matrix); this.list[n++] = p;
    }
    this.list.length = n; this.mesh.count = n; if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Effects {
  constructor(world, overlay, shared, field) {
    this.field = field; this.jobs = [];
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + 0.35 * noise3(p.getX(i) * 2, p.getY(i) * 2, p.getZ(i) * 2); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k); }
    g.computeVertexNormals();
    const m = sandMaterial('SAND_LOOSE', shared); m.userData.damp.value = 0.25;
    this.sand = new Particles(g, m, 700); world.add(this.sand.mesh);
    this.water = new Particles(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshPhysicalMaterial({ color: '#cfeef2', roughness: 0.04, transparent: true, opacity: 0.55, envMapIntensity: 1.6 }), 260); overlay.add(this.water.mesh);
  }
  /** Zamana bağlı iş: her karede fn(0..1), bitince done(). */
  animate(seconds, fn, done) { this.jobs.push({ t: 0, seconds, fn, done }); fn(0); }
  get busy() { return this.jobs.length > 0 || this.sand.list.some((p) => !p.still); }

  burst(x, y, z, radius, count, power = 1, size = 0.016) {
    for (let i = 0; i < count; i++) { const a = Math.random() * 6.283, r = radius * (0.85 + 0.25 * Math.random()), v = (0.25 + Math.random() * 0.75) * power; this.sand.emit(x + Math.cos(a) * r, y + 0.02 + Math.random() * 0.05, z + Math.sin(a) * r, Math.cos(a) * v, 0.5 + Math.random() * 1.3 * power, Math.sin(a) * v, size * (0.4 + Math.random()), 1.6 + Math.random() * 2.2); }
  }
  update(dt) {
    for (const j of [...this.jobs]) { j.t += dt; const k = Math.min(1, j.t / j.seconds); j.fn(k); if (k === 1) { this.jobs.splice(this.jobs.indexOf(j), 1); j.done?.(); } }
    this.sand.update(dt, this.field, false); this.water.update(dt, this.field, true);
  }
}
