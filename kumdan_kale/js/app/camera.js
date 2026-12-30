// Yörünge kamerası: döndürme, yakınlaştırma ve kaydırma; kuma girmez, alandan çıkmaz.
import * as THREE from '../../vendor/three.module.min.js';
import { clamp } from '../core/math.js';

export class OrbitCamera {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.12, 900);
    this.goal = { x: 0, y: 0.6, z: 0.4, r: 10, az: 0.36, el: 0.25 };
    this.now = { ...this.goal };
    this.zoom = 1;
  }
  /** @param {number} inset alttaki araç çubuğunun kapladığı oran; görüntü merkezi yukarı kayar */
  resize(aspect, inset = 0) {
    this.camera.aspect = aspect;
    // Dikey ekranda yatay görüş daralmasın
    this.camera.fov = aspect >= 1 ? 38 : 38 + (1 - aspect) * 26;
    this.zoom = aspect >= 1 ? 1 : 1 + (1 - aspect) * 0.38;
    this.camera.setViewOffset(1000 * aspect, 1000, 0, 500 * inset * 0.8, 1000 * aspect, 1000);
    this.camera.updateProjectionMatrix();
  }
  orbit(dx, dy) { this.goal.az -= dx * 0.0052; this.goal.el = clamp(this.goal.el + dy * 0.0042, 0.05, 1.42); }
  dolly(k) { this.goal.r = clamp(this.goal.r * k, 1.7, 17); }
  twist(a) { this.goal.az += a; }
  pan(dx, dy, height) {
    const k = (2 * Math.tan((this.camera.fov * Math.PI) / 360) * this.now.r * this.zoom) / height, s = Math.sin(this.goal.az), c = Math.cos(this.goal.az), f = 1 / Math.max(0.35, Math.sin(this.goal.el));
    this.goal.x = clamp(this.goal.x - dx * k * c - dy * k * f * s, -6, 6);
    this.goal.z = clamp(this.goal.z + dx * k * s - dy * k * f * c, -6, 6);
  }
  update(dt, heightAt) {
    const { goal: g, now: n } = this, k = 1 - Math.exp(-dt * 11);
    g.y += (clamp(heightAt(g.x, g.z), 0, 1.2) + 0.42 - g.y) * Math.min(1, dt * 2);
    for (const key in g) n[key] += (g[key] - n[key]) * k;
    const r = n.r * this.zoom, c = this.camera.position;
    c.set(n.x + Math.sin(n.az) * Math.cos(n.el) * r, n.y + Math.sin(n.el) * r, n.z + Math.cos(n.az) * Math.cos(n.el) * r);
    c.y = Math.max(c.y, heightAt(c.x, c.z) + 0.28);
    this.camera.lookAt(n.x, n.y, n.z);
    this.camera.updateMatrixWorld();
  }
}
