// Kum ve su alanı: kazma, dökme, düzleme, kum kayması ve sığ su akışı.
// Çizimden bağımsızdır; Node üzerinde test edilir.
import { HALF, SIZE, sandboxHeight, swell } from './beach.js';
import { clamp, lerp, noise3, smoothstep } from './math.js';

const NONE = -100;            // "bu sütunda kalıp yok" değeri
const DRY = 1e-4;             // bu derinliğin altı kuru sayılır
const GRAVITY = 4.3;
const FLOOR = -0.95;          // kazılabilecek en alt kot
const EDGE = 0.55;            // kenarda düzenlemeye kapalı şerit

export class SandField {
  constructor(n) {
    this.n = n;
    this.dx = SIZE / n;
    const c = n * n;
    this.ground = new Float32Array(c);       // kum yüksekliği
    this.firm = new Float32Array(c).fill(1); // 1: sıkışık/nemli, 0: gevşek
    this.moldTop = new Float32Array(c).fill(NONE);   // kalıbın en üst noktası
    this.moldFlow = new Float32Array(c).fill(NONE);  // suyu durduran, yere bağlı kısım
    this.drip = new Float32Array(c).fill(NONE);      // damlatılan kum
    this.solid = new Float32Array(c);        // su için zemin
    this.top = new Float32Array(c);          // her şeyin en üst yüzeyi (gölgelenme için)
    this.depth = new Float32Array(c);        // su derinliği
    this.velX = new Float32Array(c);
    this.velZ = new Float32Array(c);
    this._qx = new Float32Array(c); this._qx2 = new Float32Array(c);
    this._qz = new Float32Array(c); this._qz2 = new Float32Array(c);
    this._out = new Float32Array(c);
    this._wet = new Uint8Array(n + 2).fill(1); // satırda su var mı (kuru satırlar atlanır)
    this.time = 0;
    this.active = null;                      // kum kayması süren dikdörtgen
    this.groundDirty = true;
    this.solidDirty = true;
    this.reset();
  }

  reset() {
    const { n } = this;
    for (let z = 0, i = 0; z < n; z++) for (let x = 0; x < n; x++, i++) {
      this.ground[i] = sandboxHeight(this.pos(x), this.pos(z));
    }
    this.firm.fill(1);
    this.moldTop.fill(NONE); this.moldFlow.fill(NONE); this.drip.fill(NONE);
    this.updateSolid();
    for (let i = 0; i < n * n; i++) this.depth[i] = Math.max(0, -this.ground[i]);
    this._wet.fill(1); this._wet[n] = this._wet[n + 1] = 0;
    this._qx.fill(0); this._qz.fill(0); this.velX.fill(0); this.velZ.fill(0);
    this.active = null;
    this.groundDirty = true;
  }

  pos(i) { return -HALF + (i + 0.5) * this.dx; }
  cell(w) { return clamp(Math.floor((w + HALF) / this.dx), 0, this.n - 1); }
  index(x, z) { return this.cell(z) * this.n + this.cell(x); }

  /** Verilen dizide çift doğrusal örnekleme. */
  sample(array, x, z) {
    const { n, dx } = this;
    const fx = clamp((x + HALF) / dx - 0.5, 0, n - 1.001), fz = clamp((z + HALF) / dx - 0.5, 0, n - 1.001);
    const ix = fx | 0, iz = fz | 0, u = fx - ix, v = fz - iz, i = iz * n + ix;
    return lerp(lerp(array[i], array[i + 1], u), lerp(array[i + n], array[i + n + 1], u), v);
  }

  /** Kum, damla ve kalıpların birlikte en üst yüksekliği. */
  topAt(x, z) {
    const i = this.index(x, z);
    return Math.max(this.sample(this.ground, x, z), this.moldTop[i], this.drip[i]);
  }
  /** Kum ve damlaların yüksekliği (kalıplar hariç). */
  sandAt(x, z) { return Math.max(this.sample(this.ground, x, z), this.drip[this.index(x, z)]); }
  waterAt(x, z) { const i = this.index(x, z); return this.depth[i] > 0.004 ? this.solid[i] + this.depth[i] : NONE; }

  rect(x, z, r) {
    return { x0: this.cell(x - r), x1: this.cell(x + r), z0: this.cell(z - r), z1: this.cell(z + r) };
  }
  covered(i) { return this.moldFlow[i] > this.ground[i] + 0.01; }

  updateSolid(rect = { x0: 0, x1: this.n - 1, z0: 0, z1: this.n - 1 }) {
    const { n, ground, moldFlow, moldTop, drip, solid, top } = this;
    for (let z = rect.z0; z <= rect.z1; z++) for (let x = rect.x0, i = z * n + x; x <= rect.x1; x++, i++) {
      const sand = Math.max(ground[i], drip[i]);
      solid[i] = Math.max(sand, moldFlow[i]);
      top[i] = Math.max(sand, moldTop[i]);
    }
    this.solidDirty = true;
  }

  _touch(rect) {
    this.groundDirty = true;
    const a = this.active, pad = 6, m = this.n - 1;
    const r = { x0: Math.max(0, rect.x0 - pad), x1: Math.min(m, rect.x1 + pad), z0: Math.max(0, rect.z0 - pad), z1: Math.min(m, rect.z1 + pad) };
    this.active = a
      ? { x0: Math.min(a.x0, r.x0), x1: Math.max(a.x1, r.x1), z0: Math.min(a.z0, r.z0), z1: Math.max(a.z1, r.z1), rest: 0 }
      : { ...r, rest: 0 };
    this.updateSolid(rect);
  }

  /** Düzenlenebilir alan ağırlığı: kenarda sıfıra iner, dış arazi dikişi bozulmaz. */
  _edge(wx, wz) { return 1 - smoothstep(HALF - EDGE - 0.6, HALF - EDGE, Math.max(Math.abs(wx), Math.abs(wz))); }

  _brush(x, z, r, fn) {
    const { n } = this, rect = this.rect(x, z, r);
    for (let iz = rect.z0; iz <= rect.z1; iz++) {
      const wz = this.pos(iz);
      for (let ix = rect.x0, i = iz * n + ix; ix <= rect.x1; ix++, i++) {
        const wx = this.pos(ix), d = Math.hypot(wx - x, wz - z);
        if (d <= r) { const e = this._edge(wx, wz); if (e > 0) fn(i, d / r, e, wx, wz); }
      }
    }
    this._touch(rect);
  }

  /** Kazar. Alınan kumun bir kısmı gerçek kazıdaki gibi kenara yığılır. */
  dig(x, z, r, amount, limit = NONE) {
    let removed = 0, rim = 0;
    const outer = 1.55;
    this._brush(x, z, r * outer, (i, d, e, wx, wz) => {
      d *= outer;
      if (d >= 1) { if (!this.covered(i)) rim += (1 - (d - 1) / (outer - 1)); return; }
      if (this.covered(i)) return;
      const w = (1 - smoothstep(0.45, 1, d)) * e;
      const target = Math.max(FLOOR, limit, this.ground[i] - amount * w);
      if (target < this.ground[i]) { removed += this.ground[i] - target; this.ground[i] = target; }
      this.firm[i] = Math.min(this.firm[i], 0.72 + 0.12 * noise3(wx * 9, 2, wz * 9));
    });
    if (rim > 0 && removed > 0) {
      const add = Math.min(0.02, (removed * 0.32) / rim);
      this._brush(x, z, r * outer, (i, d, e, wx, wz) => {
        d *= outer;
        if (d < 1 || this.covered(i) || this.depth[i] > 0.02) return;
        const lump = 0.65 + 0.7 * noise3(wx * 11, 5, wz * 11);
        this.ground[i] += add * (1 - (d - 1) / (outer - 1)) * e * Math.max(0, lump);
        this.firm[i] = Math.min(this.firm[i], 0.3);
      });
    }
    return removed * this.dx * this.dx;
  }

  /** Kum döker; gevşek kum şev açısına göre koni biçiminde yayılır. */
  pour(x, z, r, amount) {
    this._brush(x, z, r, (i, d, e) => {
      const w = (1 - d * d) ** 2 * e;
      this.ground[i] += amount * w;
      this.firm[i] = lerp(this.firm[i], 0.12, Math.min(1, w * 0.5 + 0.2));
    });
  }

  /** Verilen kota doğru düzler ve sıkıştırır. */
  flatten(x, z, r, level, strength) {
    this._brush(x, z, r, (i, d, e) => {
      if (this.covered(i)) return;
      const w = (1 - smoothstep(0.55, 1, d)) * strength * e;
      this.ground[i] = lerp(this.ground[i], level, w);
      this.firm[i] = lerp(this.firm[i], 1, w);
    });
  }

  addWater(x, z, r, amount) {
    const { n } = this, rect = this.rect(x, z, r);
    for (let iz = rect.z0; iz <= rect.z1; iz++) for (let ix = rect.x0, i = iz * n + ix; ix <= rect.x1; ix++, i++) {
      this._wet[iz] = 1;
      const d = Math.hypot(this.pos(ix) - x, this.pos(iz) - z) / r;
      if (d < 1 && this.moldFlow[i] < this.ground[i] + 0.02) this.depth[i] += amount * (1 - d * d);
    }
  }

  /** Kalıbın oturacağı tabanı düzler, çevresine dökülmüş kum halkası bırakır. inside(x,z): <0 ise taban içi (mesafe). */
  seat(x, z, r, level, inside) {
    this._brush(x, z, r + 0.16, (i, d, e, wx, wz) => {
      const s = inside(wx, wz);
      if (s < 0.015) {
        this.ground[i] = level; this.firm[i] = 1;
      } else if (s < 0.15 && !this.covered(i)) {
        const k = (1 - smoothstep(0.015, 0.15, s)) * e;
        const lump = 0.02 + 0.028 * Math.max(0, noise3(wx * 10, 7, wz * 10));
        const want = level + lump * k;
        if (this.ground[i] < want) { this.ground[i] = lerp(this.ground[i], want, k); this.firm[i] = Math.min(this.firm[i], 0.35); }
        else this.ground[i] = lerp(this.ground[i], want, k * 0.6);
      }
    });
  }

  /** Kum kayması: şev açısını aşan kum alçaktaki komşuya akar. */
  relax(passes = 2) {
    const a = this.active;
    if (!a) return 0;
    const { n, ground, firm, depth, dx } = this;
    let moved = 0;
    const pair = (i, j, dist, share) => {
      let hi = i, lo = j, diff = ground[i] - ground[j];
      if (diff < 0) { hi = j; lo = i; diff = -diff; }
      let slope = 0.62 + 2.3 * firm[hi] * firm[hi];
      if (depth[hi] > 0.03) slope = Math.min(slope, 1.5);
      const excess = diff - slope * dist;
      if (excess <= 0.0004 || this.moldFlow[i] > ground[i] + 0.01 || this.moldFlow[j] > ground[j] + 0.01) return;
      const m = excess * share;
      ground[hi] -= m; ground[lo] += m; moved += m;
      firm[lo] = Math.min(firm[lo], lerp(firm[lo], firm[hi], 0.35));
    };
    const x0 = Math.max(1, a.x0), x1 = Math.min(n - 2, a.x1), z0 = Math.max(1, a.z0), z1 = Math.min(n - 2, a.z1);
    for (let p = 0; p < passes; p++) {
      const flip = p & 1;
      for (let zz = z0; zz <= z1; zz++) {
        const z = flip ? z0 + z1 - zz : zz;
        for (let xx = x0; xx <= x1; xx++) {
          const i = z * n + (flip ? x0 + x1 - xx : xx);
          pair(i, i + 1, dx, 0.22); pair(i, i + n, dx, 0.22);
          pair(i, i + n + 1, dx * 1.414, 0.12); pair(i, i + n - 1, dx * 1.414, 0.12);
        }
      }
    }
    if (moved > 0.0005) {
      this.groundDirty = true; a.rest = 0;
      this.updateSolid({ x0: a.x0, x1: a.x1, z0: a.z0, z1: a.z1 });
    } else if (++a.rest > 3) this.active = null;
    return moved;
  }

  /** Bir karelik su ilerletmesi. Kararlılık için gerekirse alt adımlara böler. */
  stepWater(dt) {
    // En derin yer ~0.75 birim; CFL sınırını %15'e kadar aşan adım bölünmez, hafif yavaşlatılır.
    const max = (0.66 * this.dx) / Math.sqrt(GRAVITY * 0.75);
    const steps = Math.min(4, Math.max(1, Math.ceil(dt / max - 0.15))), h = Math.min(dt / steps, max);
    for (let s = 0; s < steps; s++) this._step(h);
  }

  // Yerel atalet yaklaşımıyla sığ su çözümü (Bates ve ark. 2010 düzeni).
  _step(dt) {
    const { n, dx, solid: H, depth: D } = this;
    const qx = this._qx, qz = this._qz, nx = this._qx2, nz = this._qz2, out = this._out;
    this.time += dt;
    const k = (GRAVITY * dt) / dx, vmax = (0.4 * dx) / dt, theta = 0.88, side = (1 - theta) * 0.5;

    const wet = this._wet;
    for (let z = 0; z < n; z++) {
      const row = z * n;
      if (!wet[z] && !wet[z + 1]) { nx.fill(0, row, row + n); nz.fill(0, row, row + n); continue; }
      for (let x = 0; x < n; x++) {
        const i = row + x, di = D[i], hi = H[i];
        // x yönü akı
        if (x < n - 1 && (di > DRY || D[i + 1] > DRY)) {
          const j = i + 1, hj = H[j], ei = hi + di, ej = hj + D[j];
          const hf = (ei > ej ? ei : ej) - (hi > hj ? hi : hj);
          if (hf > DRY) {
            let q = theta * qx[i] + side * ((x > 0 ? qx[i - 1] : 0) + qx[i + 1]);
            q = (q - k * hf * (ej - ei)) / (1 + dt * (0.10 + 0.022 * (q < 0 ? -q : q) / (hf * hf + 1e-5)));
            const lim = hf * vmax;
            nx[i] = q > lim ? lim : q < -lim ? -lim : q;
          } else nx[i] = 0;
        } else nx[i] = 0;
        // z yönü akı
        if (z < n - 1 && (di > DRY || D[i + n] > DRY)) {
          const j = i + n, hj = H[j], ei = hi + di, ej = hj + D[j];
          const hf = (ei > ej ? ei : ej) - (hi > hj ? hi : hj);
          if (hf > DRY) {
            let q = theta * qz[i] + side * ((z > 0 ? qz[i - n] : 0) + qz[i + n]);
            q = (q - k * hf * (ej - ei)) / (1 + dt * (0.10 + 0.022 * (q < 0 ? -q : q) / (hf * hf + 1e-5)));
            const lim = hf * vmax;
            nz[i] = q > lim ? lim : q < -lim ? -lim : q;
          } else nz[i] = 0;
        } else nz[i] = 0;
      }
    }

    // Hücrede olandan fazla su çıkmasını engelleyen sınırlayıcı
    const c = dt / dx;
    const idle = (z) => !wet[z] && !wet[z + 1] && !(z > 0 && wet[z - 1]);
    for (let z = 0; z < n; z++) if (!idle(z)) for (let x = 0, i = z * n; x < n; x++, i++) {
      const l = x > 0 ? nx[i - 1] : 0, r = nx[i], u = z > 0 ? nz[i - n] : 0, d = nz[i];
      const o = (l < 0 ? -l : 0) + (r > 0 ? r : 0) + (u < 0 ? -u : 0) + (d > 0 ? d : 0);
      out[i] = o * c > D[i] ? D[i] / (o * c + 1e-12) : 1;
    }
    for (let z = 0; z < n; z++) if (!idle(z)) for (let x = 0, i = z * n; x < n; x++, i++) {
      const q = nx[i]; if (q > 0) nx[i] = q * out[i]; else if (q < 0) nx[i] = q * out[i + 1];
      const p = nz[i]; if (p > 0) nz[i] = p * out[i]; else if (p < 0) nz[i] = p * out[i + n];
    }
    const { velX, velZ } = this;
    let above = wet[0];
    for (let z = 0; z < n; z++) {
      if (!above && !wet[z] && !wet[z + 1]) continue;
      above = wet[z];
      let any = 0;
      for (let x = 0, i = z * n; x < n; x++, i++) {
      const l = x > 0 ? nx[i - 1] : 0, r = nx[i], u = z > 0 ? nz[i - n] : 0, d = nz[i];
      let h = D[i] + c * (l - r + u - d);
      if (h > 1e-6) {
        any = 1;
        h -= dt * (h < 0.012 ? 0.0085 : 0.00025);   // kuma sızma
        if (h < 0) h = 0;
        const inv = 0.5 / (h + 0.015);
        velX[i] = (l + r) * inv; velZ[i] = (u + d) * inv;
      } else { h = 0; velX[i] = 0; velZ[i] = 0; }
      D[i] = h;
      }
      wet[z] = any;
    }

    // Açık deniz sınırı: gelen dalgayı besler, dönen dalgayı söndürür
    const rows = Math.ceil(1.3 / dx);
    for (let z = 0; z < rows; z++) {
      const w = (1 - z / rows) ** 2 * Math.min(1, dt * 26), wz = this.pos(z);
      for (let x = 0, i = z * n; x < n; x++, i++) {
        const target = Math.max(0, swell(this.pos(x), wz, this.time) - H[i]);
        D[i] += (target - D[i]) * w;
      }
    }
    this._qx = nx; this._qx2 = qx; this._qz = nz; this._qz2 = qz;
  }
}

SandField.NONE = NONE;
