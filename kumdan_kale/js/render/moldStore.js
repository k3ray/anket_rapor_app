// Kalıp geometrilerinin üretimi ve önbelleği.
import * as THREE from '../../vendor/three.module.min.js';
import { addCrumbs } from '../core/crumbs.js';
import { SDFGrid } from '../core/sdf.js';
import { buildMold } from '../core/molds.js';

/** @param {SDFGrid} [origin] oyulmamış hacim; verilirse her köşenin ne kadar içeride kaldığı (nem için) hesaplanır */
export function meshGeometry({ position, normal, ao, index }, origin) {
  const g = new THREE.BufferGeometry(), packed = new Int8Array(normal.length);
  for (let i = 0; i < ao.length; i++) { packed[i * 4] = normal[i * 4]; packed[i * 4 + 1] = normal[i * 4 + 1]; packed[i * 4 + 2] = normal[i * 4 + 2]; packed[i * 4 + 3] = ao[i] >> 1; }
  const buffer = new THREE.InterleavedBuffer(packed, 4);
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 0, true));
  g.setAttribute('occ', new THREE.InterleavedBufferAttribute(buffer, 1, 3, true));
  if (origin) {
    const core = new Uint8Array(ao.length);
    for (let i = 0; i < ao.length; i++) core[i] = 255 * Math.min(1, Math.max(0, -origin.sample(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]) - 0.012) * 9);
    g.setAttribute('core', new THREE.BufferAttribute(core, 1, true));
  }
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Aynı ağın tanesiz hali: plastik kalıbın kendisi. */
function smoothShell(geometry, solid) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', geometry.attributes.position); g.setAttribute('normal', geometry.attributes.normal);
  g.setIndex(geometry.index); g.setDrawRange(0, solid); g.boundingSphere = geometry.boundingSphere;
  return g;
}

export class MoldStore {
  constructor(voxel, density = 0) {
    this.voxel = voxel; this.density = density;
    this.ready = new Map(); this.waiting = new Map(); this.tickets = new Map(); this.ticket = 0;
    try {
      this.worker = new Worker(new URL('../core/moldWorker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        if (data.ticket) { this.tickets.get(data.ticket)?.(data.mesh); this.tickets.delete(data.ticket); } else this._store(data.key, SDFGrid.from(data.grid), data.mesh, data.columns);
      };
      // İşçi başlatılamazsa (ör. kısıtlı çerçeve) kalıplar ana iş parçacığında üretilir
      this.worker.onerror = () => { this.worker = null; for (const done of this.tickets.values()) done(null); this.tickets.clear(); for (const [key, w] of [...this.waiting]) this._local(key, w.id, w.n); };
    } catch { this.worker = null; }
  }
  key(id, n) { return id === 'sur' ? `${id}:${n}` : id; }

  _store(key, grid, mesh, columns) {
    if (this.ready.has(key)) return;
    const geometry = meshGeometry(mesh), item = { grid, geometry, shell: smoothShell(geometry, mesh.solid), columns };
    this.ready.set(key, item);
    this.waiting.get(key)?.resolve(item); this.waiting.delete(key);
  }
  _local(key, id, n) {
    setTimeout(() => { if (!this.ready.has(key)) { const r = buildMold(id, this.voxel, n); this._store(key, r.grid, addCrumbs(r.mesh, r.grid.h, this.density), r.columns); } }, 0);
  }
  /** Hacmi hemen ağa çevirir (oyma sırasında). */
  mesh(grid, origin) { return meshGeometry(addCrumbs(grid.mesh(), grid.h, this.density), origin); }
  /** Hacmi arka planda ağa çevirir; işçi yoksa null döner. */
  meshLater(grid, origin) {
    if (!this.worker) return null;
    const ticket = ++this.ticket, copy = { ...grid, data: grid.data.slice(), busy: grid.busy.slice() };
    return new Promise((done) => {
      this.tickets.set(ticket, (mesh) => done(mesh && meshGeometry(mesh, origin)));
      this.worker.postMessage({ ticket, grid: copy, density: this.density }, [copy.data.buffer, copy.busy.buffer]);
    });
  }
  get(id, n) { return this.ready.get(this.key(id, n)); }

  load(id, n = 3) {
    const key = this.key(id, n);
    if (this.ready.has(key)) return Promise.resolve(this.ready.get(key));
    if (!this.waiting.has(key)) {
      let resolve; const promise = new Promise((r) => { resolve = r; });
      this.waiting.set(key, { promise, resolve, id, n });
      if (this.worker) this.worker.postMessage({ key, id, voxel: this.voxel, n, density: this.density }); else this._local(key, id, n);
    }
    return this.waiting.get(key).promise;
  }
}
