// İşaretli mesafe alanı (SDF) ızgarası: kalıp hacmini saklar, oyar, ekler ve üçgen ağa çevirir.
import { clamp, noise3 } from './math.js';

export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a, b, k) => -smin(-a, -b, k);

const B = 8;

export class SDFGrid {
  constructor(bounds, h) {
    const [x0, y0, z0, x1, y1, z1] = bounds;
    this.h = h;
    this.ox = x0; this.oy = y0; this.oz = z0;
    this.nx = Math.ceil((x1 - x0) / h) + 1;
    this.ny = Math.ceil((y1 - y0) / h) + 1;
    this.nz = Math.ceil((z1 - z0) / h) + 1;
    this.data = new Float32Array(this.nx * this.ny * this.nz);
    this.bx = Math.ceil(this.nx / B); this.by = Math.ceil(this.ny / B); this.bz = Math.ceil(this.nz / B);
    this.busy = new Uint8Array(this.bx * this.by * this.bz);   // yüzey geçebilecek 8x8x8 bloklar
  }

  static from(raw) { return Object.assign(Object.create(SDFGrid.prototype), raw); }
  clone() { return SDFGrid.from({ ...this, data: this.data.slice(), busy: this.busy.slice() }); }

  /** Alanı doldurur. Yüzeyden uzak bloklar tek örnekle geçilir. */
  fill(sdf) {
    const { nx, ny, nz, h, ox, oy, oz, data } = this;
    const far = B * 0.5 * Math.sqrt(3) * h * 1.4 + 0.045;
    for (let bz = 0; bz < nz; bz += B) for (let by = 0; by < ny; by += B) for (let bx = 0; bx < nx; bx += B) {
      const ex = Math.min(nx, bx + B), ey = Math.min(ny, by + B), ez = Math.min(nz, bz + B);
      const c = sdf(ox + (bx + (B - 1) / 2) * h, oy + (by + (B - 1) / 2) * h, oz + (bz + (B - 1) / 2) * h);
      const skip = Math.abs(c) > far;
      this.busy[((bz / B) * this.by + by / B) * this.bx + bx / B] = skip ? 0 : 1;
      for (let z = bz; z < ez; z++) for (let y = by; y < ey; y++) for (let x = bx, i = (z * ny + y) * nx + x; x < ex; x++, i++) {
        data[i] = skip ? c : sdf(ox + x * h, oy + y * h, oz + z * h);
      }
    }
    this.seal();
    return this;
  }

  /** Izgara sınırını dışarıda bırakır; ağ her zaman kapalı çıkar. */
  seal() {
    const { nx, ny, nz, data } = this, e = this.h * 0.5;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      if (x && y && z && x < nx - 1 && y < ny - 1 && z < nz - 1) { x = nx - 2; continue; }
      const i = (z * ny + y) * nx + x;
      if (data[i] < e) data[i] = e;
    }
  }

  sample(x, y, z) {
    const { nx, ny, nz, h, data } = this;
    const fx = clamp((x - this.ox) / h, 0, nx - 1.001), fy = clamp((y - this.oy) / h, 0, ny - 1.001), fz = clamp((z - this.oz) / h, 0, nz - 1.001);
    const ix = fx | 0, iy = fy | 0, iz = fz | 0, u = fx - ix, v = fy - iy, w = fz - iz;
    const i = (iz * ny + iy) * nx + ix, j = i + nx * ny;
    const a = data[i] + (data[i + 1] - data[i]) * u, b = data[i + nx] + (data[i + nx + 1] - data[i + nx]) * u;
    const c = data[j] + (data[j + 1] - data[j]) * u, d = data[j + nx] + (data[j + nx + 1] - data[j + nx]) * u;
    const p = a + (b - a) * v, q = c + (d - c) * v;
    return p + (q - p) * w;
  }

  /** Küre biçiminde oyar (add=false) ya da kum ekler (add=true). */
  sculpt(cx, cy, cz, r, add) {
    const { nx, ny, nz, h, ox, oy, oz, data } = this, R = r + 0.14;
    const lo = (c, o) => Math.max(1, Math.floor((c - R - o) / h)), hi = (c, o, n) => Math.min(n - 2, Math.ceil((c + R - o) / h));
    for (let z = lo(cz, oz), z1 = hi(cz, oz, nz); z <= z1; z++) for (let y = lo(cy, oy), y1 = hi(cy, oy, ny); y <= y1; y++) {
      for (let x = lo(cx, ox), x1 = hi(cx, ox, nx), i = (z * ny + y) * nx + x; x <= x1; x++, i++) {
        const px = ox + x * h, py = oy + y * h, pz = oz + z * h;
        const s = Math.hypot(px - cx, py - cy, pz - cz) - r + noise3(px * 16, py * 16, pz * 16) * 0.007;
        this.busy[((z >> 3) * this.by + (y >> 3)) * this.bx + (x >> 3)] = 1;
        data[i] = add ? smin(data[i], s, 0.03) : smax(data[i], -s, 0.014);
      }
    }
  }

  /** Zemine bağlı olmayan parçaları siler. @returns {{x,y,z,volume}|null} düşen parçanın ağırlık merkezi ve hacmi */
  settle() {
    const { nx, ny, nz, h, oy, data } = this, sz = nx * ny, seen = new Uint8Array(data.length), stack = [];
    const floor = clamp(Math.round((0.05 - oy) / h), 1, ny - 2);
    for (let z = 1; z < nz - 1; z++) for (let y = 1; y <= floor; y++) for (let x = 1, i = z * sz + y * nx + 1; x < nx - 1; x++, i++) if (data[i] < 0 && !seen[i]) { seen[i] = 1; stack.push(i); }
    while (stack.length) {
      const i = stack.pop();
      for (const j of [i - 1, i + 1, i - nx, i + nx, i - sz, i + sz]) if (data[j] < 0 && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
    return this._drop((i) => !seen[i]);
  }
  /** Verilen yüksekliğin üstünü siler. */
  cut(level) { const { nx, ny, h, oy } = this; return this._drop((i) => oy + (((i / nx) | 0) % ny) * h > level); }
  _drop(gone) {
    const { nx, ny, nz, h, data } = this; let c = 0, sx = 0, sy = 0, s = 0;
    for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) if (data[i] < 0 && gone(i)) { data[i] = Math.max(h * 0.6, -data[i]); c++; sx += x; sy += y; s += z; }
    return c > 3 ? { x: this.ox + (sx / c) * h, y: this.oy + (sy / c) * h, z: this.oz + (s / c) * h, volume: c * h ** 3 } : null;
  }

  /** Verilen yükseklikteki yatay kesit: alan ve ağırlık merkezi. */
  slice(level) {
    const { nx, ny, nz, h, ox, oy, oz, data } = this, y = clamp(Math.round((level - oy) / h), 0, ny - 1); let c = 0, sx = 0, s = 0;
    for (let z = 0; z < nz; z++) for (let x = 0, i = (z * ny + y) * nx; x < nx; x++, i++) if (data[i] < 0) { c++; sx += x; s += z; }
    return { area: c * h * h, x: c ? ox + (sx / c) * h : 0, z: c ? oz + (s / c) * h : 0 };
  }

  /** Taban çevresinde yaklaşık eşit aralıklı noktalar; nx, nz dışarı bakar. */
  rim(level, gap) {
    const { nx, ny, nz, h, ox, oy, oz, data } = this, y = clamp(Math.round((level - oy) / h), 0, ny - 1), out = [];
    for (let z = 1; z < nz - 1; z++) for (let x = 1, i = (z * ny + y) * nx + 1; x < nx - 1; x++, i++) {
      if (data[i] >= 0) continue;
      const gx = data[i + 1] - data[i - 1], gz = data[i + nx * ny] - data[i - nx * ny];
      if (data[i + 1] < 0 && data[i - 1] < 0 && data[i + nx * ny] < 0 && data[i - nx * ny] < 0) continue;
      const px = ox + x * h, pz = oz + z * h, l = Math.hypot(gx, gz) || 1;
      if (out.every((p) => Math.hypot(p.x - px, p.z - pz) > gap)) out.push({ x: px, z: pz, nx: gx / l, nz: gz / l, wear: 0 });
    }
    return out;
  }

  /** Kum eklenebilmesi için çevresinde boşluk açılmış kopya üretir. */
  grown(pad) {
    const g = new SDFGrid([this.ox - pad, this.oy, this.oz - pad, this.ox + (this.nx - 1) * this.h + pad, this.oy + (this.ny - 1) * this.h + pad, this.oz + (this.nz - 1) * this.h + pad], this.h);
    const s = Math.round(pad / this.h);
    g.ox = this.ox - s * this.h; g.oz = this.oz - s * this.h;
    for (let z = 0, i = 0; z < g.nz; z++) for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++, i++) {
      const a = x - s, b = y, c = z - s;
      const ia = clamp(a, 0, this.nx - 1), ib = clamp(b, 0, this.ny - 1), ic = clamp(c, 0, this.nz - 1);
      const out = Math.hypot(a - ia, b - ib, c - ic) * this.h;
      g.data[i] = Math.max(this.data[(ic * this.ny + ib) * this.nx + ia], 0) * (out > 0 ? 1 : 0) + (out > 0 ? out : this.data[(ic * this.ny + ib) * this.nx + ia]);
    }
    g.seal();
    for (let z = 0, i = 0; z < g.nz; z++) for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++, i++) {
      if (Math.abs(g.data[i]) < 3 * g.h) g.busy[((z >> 3) * g.by + (y >> 3)) * g.bx + (x >> 3)] = 1;
    }
    return g;
  }

  /** Işının yüzeyi ilk kestiği uzaklık; kesişmezse -1. Koordinatlar yereldir, (dx,dy,dz) birim vektördür. */
  raycast(px, py, pz, dx, dy, dz) {
    let t0 = 0, t1 = 1e9;
    const lim = [[px, dx, this.ox, this.nx], [py, dy, this.oy, this.ny], [pz, dz, this.oz, this.nz]];
    for (const [p, d, o, n] of lim) {
      const e = o + (n - 1) * this.h;
      if (Math.abs(d) < 1e-9) { if (p < o || p > e) return -1; continue; }
      const a = (o - p) / d, b = (e - p) / d;
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 >= t1) return -1;
    let prev = t0;
    for (let t = t0, k = 0; t < t1 && k < 400; k++) {
      const d = this.sample(px + dx * t, py + dy * t, pz + dz * t);
      if (d < 0) {
        let a = prev, b = t;
        for (let q = 0; q < 6; q++) { const m = (a + b) / 2; if (this.sample(px + dx * m, py + dy * m, pz + dz * m) < 0) b = m; else a = m; }
        return b;
      }
      prev = t;
      t += Math.max(this.h * 0.6, d * 0.7);
    }
    return -1;
  }

  /** Sütun haritaları: top = en üst dolu nokta, flow = zeminden kesintisiz yükselen kısmın üstü. */
  columns() {
    const { nx, ny, nz, h, oy, data } = this;
    const top = new Float32Array(nx * nz).fill(-100), flow = new Float32Array(nx * nz).fill(-100);
    const base = clamp(Math.round((0.03 - oy) / h), 0, ny - 2);
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
      const at = (y) => data[(z * ny + y) * nx + x];
      const cross = (y) => { const a = at(y), b = at(y + 1); return oy + (y + a / (a - b)) * h; };
      for (let y = ny - 2; y >= base; y--) if (at(y) < 0) { top[z * nx + x] = cross(y); break; }
      if (at(base) < 0) { let y = base; while (y < ny - 2 && at(y + 1) < 0) y++; flow[z * nx + x] = cross(y); }
    }
    return { top, flow };
  }

  /** Yüzey ağı (naive surface nets). Köşe başına konum, normal ve SDF'ten çevresel gölgelenme üretir. */
  mesh() {
    const { nx, ny, nz, h, ox, oy, oz, data } = this;
    const pos = [], idx = [], sy = nx, sz = nx * ny;
    let prev = new Int32Array(nx * ny).fill(-1), cur = new Int32Array(nx * ny).fill(-1);
    const quad = (a, b, c, d, flip) => { if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
    for (let z = 0; z < nz - 1; z++) {
      cur.fill(-1);
      for (let y = 0; y < ny - 1; y++) for (let x = 0, i = z * sz + y * sy; x < nx - 1; x++, i++) {
        if (!(x & 7) && !this.busy[((z >> 3) * this.by + (y >> 3)) * this.bx + (x >> 3)]) { x += 7; i += 7; continue; }
        const a = data[i], b = data[i + 1], c = data[i + sy], d = data[i + sy + 1];
        const e = data[i + sz], f = data[i + sz + 1], g = data[i + sz + sy], k = data[i + sz + sy + 1];
        const mask = (a < 0) + (b < 0) + (c < 0) + (d < 0) + (e < 0) + (f < 0) + (g < 0) + (k < 0);
        if (mask === 0 || mask === 8) continue;
        let px = 0, py = 0, pz = 0, m = 0, t;
        if (a < 0 !== b < 0) { t = a / (a - b); px += t; m++; }
        if (c < 0 !== d < 0) { t = c / (c - d); px += t; py++; m++; }
        if (e < 0 !== f < 0) { t = e / (e - f); px += t; pz++; m++; }
        if (g < 0 !== k < 0) { t = g / (g - k); px += t; py++; pz++; m++; }
        if (a < 0 !== c < 0) { t = a / (a - c); py += t; m++; }
        if (b < 0 !== d < 0) { t = b / (b - d); py += t; px++; m++; }
        if (e < 0 !== g < 0) { t = e / (e - g); py += t; pz++; m++; }
        if (f < 0 !== k < 0) { t = f / (f - k); py += t; px++; pz++; m++; }
        if (a < 0 !== e < 0) { t = a / (a - e); pz += t; m++; }
        if (b < 0 !== f < 0) { t = b / (b - f); pz += t; px++; m++; }
        if (c < 0 !== g < 0) { t = c / (c - g); pz += t; py++; m++; }
        if (d < 0 !== k < 0) { t = d / (d - k); pz += t; px++; py++; m++; }
        const v = pos.length / 3, q = y * nx + x;
        cur[q] = v;
        pos.push(ox + (x + px / m) * h, oy + (y + py / m) * h, oz + (z + pz / m) * h);
        if (y > 0 && z > 0 && (a < 0) !== (b < 0)) quad(cur[q], cur[q - nx], prev[q - nx], prev[q], a >= 0);
        if (x > 0 && z > 0 && (a < 0) !== (c < 0)) quad(cur[q], prev[q], prev[q - 1], cur[q - 1], a >= 0);
        if (x > 0 && y > 0 && (a < 0) !== (e < 0)) quad(cur[q], cur[q - 1], cur[q - nx - 1], cur[q - nx], a >= 0);
      }
      [prev, cur] = [cur, prev];
    }
    const count = pos.length / 3, position = new Float32Array(pos), normal = new Int8Array(count * 4), ao = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2], e = h * 0.9;
      let gx = this.sample(x + e, y, z) - this.sample(x - e, y, z);
      let gy = this.sample(x, y + e, z) - this.sample(x, y - e, z);
      let gz = this.sample(x, y, z + e) - this.sample(x, y, z - e);
      const l = 1 / (Math.hypot(gx, gy, gz) + 1e-9); gx *= l; gy *= l; gz *= l;
      normal[i * 4] = gx * 127; normal[i * 4 + 1] = gy * 127; normal[i * 4 + 2] = gz * 127;
      let occ = 0, w = 0.36;
      for (let s = 0.028; s < 0.3; s *= 1.9) {
        occ += w * clamp((s - this.sample(x + gx * s, y + gy * s, z + gz * s)) / s, 0, 1);
        w *= 0.8;
      }
      ao[i] = 255 * clamp(1 - occ, 0.12, 1);
    }
    return { position, normal, ao, index: count < 65536 ? new Uint16Array(idx) : new Uint32Array(idx) };
  }
}
