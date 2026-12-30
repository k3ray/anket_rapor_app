// Kalıp tanımları. Her kalıp, tabanı y = 0 olan bir işaretli mesafe fonksiyonudur.
import { clamp, lerp, noise3, smoothstep } from './math.js';
import { SDFGrid, smax, smin } from './sdf.js';

const TAU = Math.PI * 2;
const { abs, atan2, cos, floor, hypot, max, min, sin } = Math;
const fract = (x) => x - floor(x);

const box = (x, y, z, hx, hy, hz, r = 0.012) => {
  const a = abs(x) - hx + r, b = abs(y) - hy + r, c = abs(z) - hz + r;
  return hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - r;
};
const ellipsoid = (x, y, z, a, b, c) => {
  const k0 = hypot(x / a, y / b, z / c), k1 = hypot(x / (a * a), y / (b * b), z / (c * c));
  return k1 < 1e-6 ? -min(a, b, c) : (k0 * (k0 - 1)) / k1;
};
const arch = (u, v, half, spring) => (v < spring ? abs(u) - half : hypot(u, v - spring) - half);

/** Tuğla derzi: 0..1 oluk maskesi. u genişlik, v yükseklik yönüdür. */
function joints(u, v, w, h) {
  const row = floor(v / h), k = u / w + (row & 1) * 0.5;
  const du = (0.5 - abs(fract(k) - 0.5)) * w, dv = (0.5 - abs(fract(v / h) - 0.5)) * h;
  return 1 - smoothstep(0.004, 0.019, min(du, dv));
}
const JOINT = 0.013;

/** Yuvarlak burç dişleri. */
function crownRing(r, a, y, rIn, rOut, y0, y1, count, fill = 0.56) {
  const s = TAU / count, t = abs(a - s * Math.round(a / s)) * r - (s * fill * rOut) / 2;
  return smax(smax(abs(r - (rIn + rOut) / 2) - (rOut - rIn) / 2, abs(y - (y0 + y1) / 2) - (y1 - y0) / 2, 0.016), t, 0.016);
}

function roundTower({ r0, r1, h, lip = 0.03, crown = 0.13, teeth = 8, bricks = 14, slits = 3, slitY = 0.42, slitW = 0.036, door = 0 }) {
  return (x, y, z) => {
    const r = hypot(x, z), a = atan2(z, x);
    const R = lerp(r0, r1, clamp(y / h, 0, 1)) - (y < 0 ? 0.03 : 0);
    let d = r - R;
    d = smin(d, max(r - R - lip, abs(y - h + 0.065) - 0.065), 0.05);            // saçak
    d = smin(d, max(r - R - 0.022, abs(y - 0.03) - 0.04), 0.03);                // taban silmesi
    if (abs(d) < 0.04 && y > 0.09 && y < h - 0.15) d += JOINT * joints(a * r0, y, (TAU * r0) / bricks, 0.105);
    d = smax(d, abs(y - h / 2) - h / 2, 0.018);
    d = smax(d, -y - 0.05, 0.01);
    d = min(d, crownRing(r, a, y, r1 + lip - 0.115, r1 + lip - 0.004, h - 0.03, h + crown, teeth));
    const depth = R - 0.06 - r;
    const s = TAU / slits, u = (a - s * Math.round(a / s)) * r;
    d = smax(d, -max(arch(u, y - slitY, slitW, 0.13), slitY - y, depth), 0.012);
    if (door) d = smax(d, -max(arch(z, y, door, door * 1.7), depth, -x), 0.012);
    return d;
  };
}

/** Kare burç dişleri. */
function crownSquare(x, y, z, half, t, y0, y1, pitch) {
  const ring = max(max(abs(x), abs(z)) - half, half - t - max(abs(x), abs(z)));
  const u = abs(x) > abs(z) ? z : x, k = abs(u - pitch * Math.round(u / pitch)) - pitch * 0.29;
  return smax(smax(ring, abs(y - (y0 + y1) / 2) - (y1 - y0) / 2, 0.014), k, 0.014);
}

/** Döndürme gövdesi: (yarıçap, yükseklik) noktalarından kapalı profil mesafesi. */
function lathe(points) {
  const p = [[0, points[0][1]], ...points, [0, points[points.length - 1][1]]];
  return (r, y) => {
    let d = 1e9, s = 1;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const ex = p[j][0] - p[i][0], ey = p[j][1] - p[i][1], wx = r - p[i][0], wy = y - p[i][1];
      const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-12), 0, 1);
      if (!(p[i][0] === 0 && p[j][0] === 0)) d = min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
      const c1 = y >= p[i][1], c2 = y < p[j][1], c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}

const bigTower = roundTower({ r0: 0.47, r1: 0.37, h: 0.86, slits: 4, slitY: 0.36, slitW: 0.052, bricks: 15 });
const tallTower = roundTower({ r0: 0.27, r1: 0.225, h: 1.42, lip: 0.055, crown: 0.12, teeth: 6, bricks: 11, slits: 3, slitY: 0.84, slitW: 0.03, door: 0.075 });
const cornerTower = roundTower({ r0: 0.21, r1: 0.18, h: 0.74, lip: 0.032, crown: 0.1, teeth: 6, bricks: 8, slits: 2, slitY: 0.4, slitW: 0.026 });
const gateTower = roundTower({ r0: 0.2, r1: 0.175, h: 0.94, lip: 0.035, crown: 0.105, teeth: 6, bricks: 8, slits: 4, slitY: 0.5, slitW: 0.026 });
const keepTower = roundTower({ r0: 0.33, r1: 0.29, h: 1.2, lip: 0.04, crown: 0.12, teeth: 8, bricks: 14, slits: 4, slitY: 0.72, slitW: 0.036 });

const onion = lathe([[0.33, 0], [0.33, 0.07], [0.29, 0.1], [0.34, 0.17], [0.385, 0.28], [0.385, 0.38], [0.34, 0.5], [0.25, 0.61], [0.15, 0.71], [0.075, 0.8], [0.04, 0.88], [0.055, 0.92], [0.02, 1.0]]);
const cone = lathe([[0.47, 0], [0.475, 0.05], [0.4, 0.13], [0.29, 0.36], [0.19, 0.6], [0.09, 0.84], [0.05, 0.93], [0.062, 0.975], [0.02, 1.03]]);

const WALL = { pitch: 0.26, half: 0.115, h: 0.52, crown: 0.12 };

function wall(n) {
  const L = n * WALL.pitch;
  return (x, y, z) => {
    const batter = WALL.half + 0.035 * (1 - smoothstep(0, 0.3, y)) - (y < 0 ? 0.02 : 0);
    let d = abs(z) - batter;
    if (abs(d) < 0.04 && y > 0.05 && y < WALL.h - 0.06) d += JOINT * joints(x, y, 0.174, 0.092);
    d = smin(d, max(abs(z) - WALL.half - 0.018, abs(y - WALL.h + 0.02) - 0.024), 0.02);
    d = smax(d, max(y - WALL.h, -y - 0.05), 0.016);
    const u = x + L / 2 - WALL.pitch / 2, k = abs(u - WALL.pitch * Math.round(u / WALL.pitch)) - 0.073;
    d = min(d, smax(smax(abs(z) - WALL.half - 0.004, abs(y - WALL.h - WALL.crown / 2 + 0.02) - WALL.crown / 2 - 0.02, 0.016), k, 0.016));
    return smax(d, abs(x) - L / 2, 0.012);
  };
}

/** Kabartma: 2B şekil mesafesinden yastık biçimli hacim. */
const relief = (d2, y, height, soft) => smax(d2 + soft * (y / height) ** 2, y - height, 0.05);

const star2 = (x, z, R, inner) => {
  const s = TAU / 5, a = atan2(x, z), k = abs(a - s * Math.round(a / s)), r = hypot(x, z);
  const px = r * cos(k), py = r * sin(k), h = s / 2;
  const qx = inner * cos(h), qy = inner * sin(h), ex = qx - R, ey = qy;
  const t = clamp(((px - R) * ex + py * ey) / (ex * ex + ey * ey), 0, 1);
  const d = hypot(px - R - ex * t, py - ey * t), sgn = (px - R) * ey - py * ex;
  return sgn < 0 ? -d : d;
};

export const MOLDS = [
  {
    id: 'kova', name: 'Kova kule', color: '#e0352b', bounds: [-0.56, -0.09, -0.56, 0.56, 1.06, 0.56], radius: 0.5, sdf: bigTower,
  },
  {
    id: 'kare', name: 'Kare kule', color: '#1f7fd1', bounds: [-0.52, -0.09, -0.52, 0.52, 1.1, 0.52], radius: 0.5,
    sdf: (x, y, z) => {
      const half = lerp(0.42, 0.37, clamp(y / 0.9, 0, 1)) - (y < 0 ? 0.03 : 0), mx = max(abs(x), abs(z));
      let d = box(x, 0, z, half, 1, half, 0.03);
      d = smin(d, max(mx - half - 0.03, abs(y - 0.85) - 0.055), 0.045);
      d = smin(d, max(mx - half - 0.022, abs(y - 0.03) - 0.04), 0.03);
      if (abs(d) < 0.04 && y > 0.09 && y < 0.77) d += JOINT * joints(abs(x) > abs(z) ? z : x + 0.09, y, 0.185, 0.098);
      d = smax(d, max(y - 0.9, -y - 0.05), 0.016);
      d = min(d, crownSquare(x, y, z, 0.4, 0.105, 0.87, 1.03, 0.2));
      const u = abs(x) > abs(z) ? z : x, depth = half - 0.06 - mx;
      d = smax(d, -max(arch(u, y - 0.4, 0.055, 0.13), 0.4 - y, depth), 0.012);
      return smax(d, -max(arch(x, y, 0.095, 0.17), depth, -z), 0.012);
    },
  },
  { id: 'uzun', name: 'Uzun kule', color: '#f2a516', bounds: [-0.36, -0.09, -0.36, 0.36, 1.6, 0.36], radius: 0.3, sdf: tallTower },
  {
    id: 'kapi', name: 'Kale kapısı', color: '#8a4bc2', bounds: [-0.78, -0.09, -0.34, 0.78, 1.12, 0.34], radius: 0.5, footprint: [0.7, 0.24],
    sdf: (x, y, z) => {
      const ax = abs(x);
      let d = box(x, y - 0.3, z, 0.42, 0.42, 0.155, 0.014);
      if (abs(d) < 0.04 && abs(z) > 0.13 && y > 0.06 && y < 0.6) d += JOINT * joints(x, y, 0.174, 0.092);
      const u = x, k = abs(u - 0.18 * Math.round(u / 0.18)) - 0.052;
      d = min(d, smax(box(x, y - 0.76, z, 0.36, 0.08, 0.155, 0.01), k, 0.014));
      const frame = arch(x, y, 0.185, 0.29);
      d = smin(d, max(abs(frame - 0.028) - 0.028, abs(z) - 0.182, -y - 0.05), 0.012);
      d = min(d, gateTower(ax - 0.47, y, z));
      return smax(d, -frame, 0.014);
    },
  },
  {
    id: 'sur', name: 'Sur (sürükle)', color: '#12a08a', drag: true, radius: 0.16, unit: WALL.pitch,
    make: (n) => ({ bounds: [(-n * WALL.pitch) / 2 - 0.05, -0.09, -0.21, (n * WALL.pitch) / 2 + 0.05, 0.7, 0.21], sdf: wall(n), footprint: [(n * WALL.pitch) / 2, 0.15] }),
  },
  {
    id: 'kopru', name: 'Köprü', color: '#d9572b', bounds: [-1.0, -0.09, -0.33, 1.0, 0.68, 0.33], radius: 0.5, footprint: [0.93, 0.28], span: 0.85, bridge: true,
    sdf: (x, y, z) => {
      const top = 0.09 + 0.36 * (1 - (x / 0.94) ** 2), az = abs(z);
      let d = max((y - top) * 0.82, az - 0.265);
      if (abs(az - 0.265) < 0.03 && y > 0.03) d += JOINT * joints(atan2(y + 0.4, x) * 0.9, y, 0.15, 0.095);
      d = min(d, smax((y - top - 0.1) * 0.82, abs(az - 0.232) - 0.04, 0.014));
      d = smax(d, abs(x) - 0.93, 0.014);
      d = smax(d, -y - 0.05, 0.01);
      const hole = (hypot(x / 0.56, (y + 0.02) / 0.345) - 1) * 0.34;
      d = smin(d, max(abs(hole - 0.024) - 0.026, az - 0.285, -y - 0.05), 0.012);
      return smax(d, -hole, 0.014);
    },
  },
  {
    id: 'koni', name: 'Sivri çatı', color: '#e8467c', bounds: [-0.55, -0.06, -0.55, 0.55, 1.1, 0.55], radius: 0.44,
    sdf: (x, y, z) => {
      const r = hypot(x, z), a = atan2(z, x), d = cone(r, y);
      if (abs(d) > 0.05 || y < 0.1 || y > 0.9) return d;
      const row = floor(y / 0.085), f = fract(y / 0.085), t = fract((a / TAU) * 16 + (row & 1) * 0.5) - 0.5;
      return d - 0.016 * (1 - f) + 0.011 * smoothstep(0.38, 0.5, abs(t)) ;
    },
  },
  {
    id: 'kubbe', name: 'Kubbe', color: '#25a9c9', bounds: [-0.46, -0.06, -0.46, 0.46, 1.06, 0.46], radius: 0.36,
    sdf: (x, y, z) => {
      const r = hypot(x, z), a = atan2(z, x), k = smoothstep(0.1, 0.2, y) * (1 - smoothstep(0.55, 0.8, y));
      return onion(r * (1 + 0.05 * k * (1 - 2 * abs(cos(a * 6)))), y) * 0.93;
    },
  },
  {
    id: 'piramit', name: 'Piramit', color: '#efc02c', bounds: [-0.7, -0.09, -0.7, 0.7, 0.92, 0.7], radius: 0.6,
    sdf: (x, y, z) => {
      let d = 1e9;
      for (let i = 0; i < 5; i++) d = min(d, box(x, y - 0.075 - i * 0.15, z, 0.62 - i * 0.115, i ? 0.08 : 0.115, 0.62 - i * 0.115, 0.016));
      d = min(d, box(x, y - 0.78, z, 0.1, 0.075, 0.1, 0.016));
      for (let i = 0; i < 10; i++) d = min(d, box(x, y - 0.0375 - i * 0.075 + 0.0375, z - (0.66 - i * 0.0575) / 2, 0.095, 0.0375 + 0.0375, (0.66 - i * 0.0575) / 2, 0.006));
      return d;
    },
  },
  {
    id: 'merdiven', name: 'Merdiven', color: '#3f9b46', bounds: [-0.36, -0.09, -0.56, 0.36, 0.72, 0.56], radius: 0.4, footprint: [0.3, 0.5],
    sdf: (x, y, z) => {
      let d = 1e9;
      for (let i = 0; i < 6; i++) d = min(d, box(x, y - (i + 1) * 0.045 + 0.025, z + 0.5 - ((6 - i) * 0.1667) / 2, 0.24, (i + 1) * 0.045 + 0.025, ((6 - i) * 0.1667) / 2, 0.008));
      const slope = 0.11 + (0.54 * (0.5 - z)) / 1.0;
      return min(d, smax(smax((y - slope) * 0.88, abs(abs(x) - 0.265) - 0.035, 0.014), max(abs(z) - 0.5, -y - 0.05), 0.014));
    },
  },
  {
    id: 'buyuk', name: 'Büyük kale', color: '#c7382f', bounds: [-0.98, -0.09, -0.98, 0.98, 1.4, 0.98], radius: 0.9, coarse: 1.45, footprint: [0.88, 0.88],
    sdf: (x, y, z) => {
      const ax = abs(x), az = abs(z), m = max(ax, az), u = ax > az ? z : x;
      let d = max(m - 0.72, 0.52 - m);
      if (abs(m - 0.72) < 0.04 && y > 0.05 && y < 0.42) d += JOINT * 1.1 * joints(u, y, 0.19, 0.105);
      d = smax(d, y - 0.5, 0.016);
      d = min(d, crownSquare(x, y, z, 0.735, 0.1, 0.46, 0.62, 0.22));
      d = min(d, box(x, y - 0.05, z, 0.66, 0.11, 0.66));
      d = min(d, cornerTower(ax - 0.72, y, az - 0.72), keepTower(x, y, z));
      const door = arch(x, y - 0.0, 0.13, 0.2);
      d = smin(d, max(abs(door - 0.025) - 0.025, abs(z - 0.62) - 0.135, -y), 0.012);
      d = smax(d, -max(door, 0.4 - z), 0.014);
      return smax(d, -y - 0.05, 0.01);
    },
  },
  {
    id: 'yildiz', name: 'Deniz yıldızı', color: '#ff7a2f', bounds: [-0.7, -0.06, -0.7, 0.7, 0.32, 0.7], radius: 0.45,
    sdf: (x, y, z) => {
      const d2 = star2(x, z, 0.6, 0.24) - 0.035, r = hypot(x, z), s = TAU / 5, a = atan2(x, z), k = a - s * Math.round(a / s);
      const h = 0.26 - 0.2 * r;
      let d = relief(d2, y, h, 0.16);
      const across = abs(r * sin(k)), along = r * cos(k);
      if (y > 0.03) d -= 0.016 * (1 - smoothstep(0.012, 0.034, hypot(across, (fract(along / 0.075) - 0.5) * 0.075))) * smoothstep(0.04, 0.09, along);
      return max(d, -y - 0.04) * 0.85;
    },
  },
  {
    id: 'balik', name: 'Balık', color: '#2f6fe0', bounds: [-0.72, -0.06, -0.46, 0.72, 0.36, 0.46], radius: 0.42,
    sdf: (x, y, z) => {
      const body = ellipsoid(x + 0.12, 0, z, 0.46, 1, 0.27);
      const tx = x - 0.45, tail = max(abs(z) - 0.09 - (tx + 0.16) * 0.95, abs(tx) - 0.17, -(abs(z) * 0.5 - (tx - 0.13)) * -1);
      const fin = max(hypot((x + 0.1) / 0.24, (z + 0.2) / 0.2) - 1, -1) * 0.18;
      let d = relief(smin(smin(body, tail, 0.06), fin, 0.03), y, 0.27, 0.15);
      if (y > 0.04) {
        const eye = hypot(x + 0.4, z + 0.05);
        d -= 0.03 * (1 - smoothstep(0.02, 0.045, eye)) ;
        d += 0.014 * (1 - smoothstep(0.006, 0.018, abs(hypot(x + 0.56, z) - 0.31))) * smoothstep(0.27, 0.2, abs(z));
        if (x > -0.22 && x < 0.3) {
          const row = floor(x / 0.085), v = fract(z / 0.1 + (row & 1) * 0.5) - 0.5, q = hypot(v * 0.1, (fract(x / 0.085) - 0.15) * 0.085);
          d += 0.012 * (1 - smoothstep(0.004, 0.014, abs(q - 0.05)));
        }
        if (tx > -0.05) d += 0.012 * (0.5 + 0.5 * cos(z * 62)) * smoothstep(-0.05, 0.05, tx);
      }
      return max(d, -y - 0.04) * 0.85;
    },
  },
  {
    id: 'midye', name: 'Midye', color: '#f06a9b', bounds: [-0.78, -0.06, -0.58, 0.78, 0.38, 0.56], radius: 0.42,
    sdf: (x, y, z) => {
      const hz = z + 0.44, a = atan2(x, hz), r = hypot(x, hz), k = clamp(a / 1.05, -1, 1);
      const rim = 0.88 - 0.13 * k * k + 0.022 * cos(a * 19);
      let d2 = smax(r - rim, (abs(a) - 1.02) * max(r, 0.1), 0.12);
      d2 = smin(d2, box(x, 0, z + 0.42, 0.2, 1, 0.07, 0.03), 0.05);
      const h = 0.29 * (0.35 + 0.65 * sin(Math.PI * clamp(r / 1.1 + 0.12, 0, 1)));
      let d = relief(d2, y, h, 0.17);
      if (y > 0.01) d -= 0.017 * cos(a * 19) * smoothstep(0.12, 0.4, r);
      return max(d, -y - 0.04) * 0.8;
    },
  },
  {
    id: 'kaplumbaga', name: 'Kaplumbağa', color: '#4aa53c', bounds: [-0.6, -0.06, -0.74, 0.6, 0.48, 0.62], radius: 0.45,
    sdf: (x, y, z) => {
      const ax = abs(x);
      let d = ellipsoid(x, y, z, 0.4, 0.4, 0.45);
      if (abs(d) < 0.05 && y > 0.09) {
        // Altıgen kabuk deseni
        const s = 0.21, qx = x / s, qz = z / s, ux = qx * 1.1547, uz = qz + qx * 0.57735;
        let best = 9, second = 9;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const cx = Math.round(ux) + i, cz = Math.round(uz) + j, px = cx / 1.1547, pz = cz - px * 0.57735;
          const e = hypot(qx - px, qz - pz);
          if (e < best) { second = best; best = e; } else if (e < second) second = e;
        }
        d += 0.02 * (1 - smoothstep(0.03, 0.14, second - best));
      }
      d = smin(d, max(hypot((x) / 0.46, z / 0.51) - 1, abs(y - 0.055) / 0.5 - 0.09) * 0.45, 0.02);
      d = smin(d, ellipsoid(x, y - 0.13, z + 0.53, 0.115, 0.125, 0.15), 0.05);
      d = min(d, hypot(ax - 0.062, y - 0.2, z + 0.63) - 0.026);
      d = smin(d, ellipsoid(ax - 0.38, y - 0.05, z + 0.29, 0.17, 0.085, 0.11), 0.03);
      d = smin(d, ellipsoid(ax - 0.33, y - 0.05, z - 0.35, 0.12, 0.075, 0.11), 0.03);
      d = smin(d, ellipsoid(x, y - 0.03, z - 0.5, 0.055, 0.05, 0.1), 0.03);
      return max(d, -y - 0.04) * 0.9;
    },
  },
];

export const moldById = Object.fromEntries(MOLDS.map((m) => [m.id, m]));

/** Uzunluğu değişen kalıplarda (sur) parça sayısına göre tanımı somutlaştırır. */
export function resolveMold(id, n = 3) {
  const m = moldById[id];
  return m.make ? { ...m, ...m.make(n) } : m;
}

/** Kalıbı üretir: hacim ızgarası, üçgen ağ ve sütun haritaları. */
export function buildMold(id, voxel, n = 3) {
  const m = resolveMold(id, n), h = voxel * (m.coarse || 1);
  const rough = (x, y, z) => {
    const d = m.sdf(x, y, z);
    if (d > 0.05 || d < -0.05) return d;
    // Nemli kumun doğal pürüzü ve küçük kopmalar
    const chip = noise3(x * 7 + 3, y * 7, z * 7);
    return d + noise3(x * 15, y * 15, z * 15) * 0.0045 + noise3(x * 34, y * 34, z * 34) * 0.0026 + 0.012 * smoothstep(0.52, 0.85, chip);
  };
  const grid = new SDFGrid(m.bounds, h).fill(rough);
  return { grid, mesh: grid.mesh(), columns: grid.columns() };
}
