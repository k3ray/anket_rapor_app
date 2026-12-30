// Kalıp geometrilerinin üretimi ve önbelleği.
import * as THREE from '../../vendor/three.module.min.js';
import { SDFGrid } from '../core/sdf.js';
import { buildMold } from '../core/molds.js';

export function meshGeometry({ position, normal, ao, index }) {
  const g = new THREE.BufferGeometry(), packed = new Int8Array(normal.length);
  for (let i = 0; i < ao.length; i++) { packed[i * 4] = normal[i * 4]; packed[i * 4 + 1] = normal[i * 4 + 1]; packed[i * 4 + 2] = normal[i * 4 + 2]; packed[i * 4 + 3] = ao[i] >> 1; }
  const buffer = new THREE.InterleavedBuffer(packed, 4);
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 0, true));
  g.setAttribute('occ', new THREE.InterleavedBufferAttribute(buffer, 1, 3, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

export class MoldStore {
  constructor(voxel) {
    this.voxel = voxel;
    this.ready = new Map(); this.waiting = new Map();
    try {
      this.worker = new Worker(new URL('../core/moldWorker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => this._store(data.key, SDFGrid.from(data.grid), data.mesh, data.columns);
      // İşçi başlatılamazsa (ör. kısıtlı çerçeve) kalıplar ana iş parçacığında üretilir
      this.worker.onerror = () => { this.worker = null; for (const [key, w] of [...this.waiting]) this._local(key, w.id, w.n); };
    } catch { this.worker = null; }
  }
  key(id, n) { return id === 'sur' ? `${id}:${n}` : id; }

  _store(key, grid, mesh, columns) {
    if (this.ready.has(key)) return;
    const item = { grid, geometry: meshGeometry(mesh), columns };
    this.ready.set(key, item);
    this.waiting.get(key)?.resolve(item); this.waiting.delete(key);
  }
  _local(key, id, n) {
    setTimeout(() => { if (!this.ready.has(key)) { const r = buildMold(id, this.voxel, n); this._store(key, r.grid, r.mesh, r.columns); } }, 0);
  }
  get(id, n) { return this.ready.get(this.key(id, n)); }

  load(id, n = 3) {
    const key = this.key(id, n);
    if (this.ready.has(key)) return Promise.resolve(this.ready.get(key));
    if (!this.waiting.has(key)) {
      let resolve; const promise = new Promise((r) => { resolve = r; });
      this.waiting.set(key, { promise, resolve, id, n });
      if (this.worker) this.worker.postMessage({ key, id, voxel: this.voxel, n }); else this._local(key, id, n);
    }
    return this.waiting.get(key).promise;
  }
}
