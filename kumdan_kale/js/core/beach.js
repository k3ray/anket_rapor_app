// Kumsalın başlangıç biçimi. +z kara, -z deniz yönüdür; deniz seviyesi y = 0.
import { clamp, fbm2, noise3, rng, smoothstep } from './math.js';

export const HALF = 8;          // oyun alanının yarı genişliği (dünya birimi)
export const SIZE = HALF * 2;

const KEYS = [
  [-200, -14], [-60, -7], [-30, -4], [-14, -1.6], [-8, -0.66], [-5.2, -0.22], [-3.6, 0], [-2.2, 0.14],
  [0, 0.23], [3, 0.29], [8, 0.46], [14, 0.95], [24, 1.7], [60, 2.8], [200, 4],
];
const SLOPES = KEYS.map((_, i) => {
  // Monoton kübik (Fritsch-Carlson) eğimleri: profilde istenmeyen tümsek oluşmaz.
  if (i === 0 || i === KEYS.length - 1) return 0;
  const [x0, y0] = KEYS[i - 1], [x1, y1] = KEYS[i], [x2, y2] = KEYS[i + 1];
  const d0 = (y1 - y0) / (x1 - x0), d1 = (y2 - y1) / (x2 - x1);
  return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1);
});

/** Kıyıya dik kesit: verilen z için kum yüksekliği. */
export function profile(z) {
  z = clamp(z, KEYS[0][0], KEYS[KEYS.length - 1][0]);
  let i = 0;
  while (i < KEYS.length - 2 && z > KEYS[i + 1][0]) i++;
  const [x0, y0] = KEYS[i], [x1, y1] = KEYS[i + 1];
  const h = x1 - x0, t = (z - x0) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * SLOPES[i]
    + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * SLOPES[i + 1];
}

/** Oyun alanı dışında kıyıyı koy biçiminde büken kaydırma. GLSL karşılığı render/glsl.js içindedir. */
export function bend(x) {
  const a = Math.max(0, Math.abs(x) - HALF);
  const k = x < 0 ? 0.95 : 0.55;
  return (-k * a * a) / (a + 38);
}

const footprints = (() => {
  const r = rng(7), list = [];
  let x = 5.9, z = 6.6, dir = -2.0;
  for (let i = 0; i < 17; i++) {
    const side = i % 2 ? 1 : -1;
    const px = Math.cos(dir + Math.PI / 2) * 0.19 * side, pz = Math.sin(dir + Math.PI / 2) * 0.19 * side;
    list.push({ x: x + px, z: z + pz, dir: dir + side * 0.12, side });
    x += Math.cos(dir) * 0.62; z += Math.sin(dir) * 0.62;
    dir += (r() - 0.42) * 0.12;
  }
  return list;
})();

function footprintDepth(x, z) {
  let h = 0;
  for (const f of footprints) {
    const dx = x - f.x, dz = z - f.z;
    if (dx * dx + dz * dz > 0.25) continue;
    const c = Math.cos(f.dir), s = Math.sin(f.dir);
    const u = dx * c + dz * s, v = -dx * s + dz * c;
    const width = 0.082 + 0.028 * smoothstep(-0.1, 0.16, u) - 0.02 * Math.exp(-((u + 0.02) ** 2) / 0.006);
    const e = Math.max(Math.hypot(Math.max(0, Math.abs(u) - 0.14), v) - width, -0.08);
    h += -0.05 * (1 - smoothstep(-0.05, 0.02, e)) + 0.016 * Math.exp(-((e - 0.045) ** 2) / 0.0012);
  }
  return h;
}

/** Oyun alanındaki başlangıç yüksekliği. Kenarlarda yalnızca z'ye bağlıdır; dış arazi dikişsiz birleşir. */
export function sandboxHeight(x, z) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const fade = 1 - smoothstep(6.3, 7.5, edge);
  let h = profile(z);
  if (fade > 0) {
    const dry = smoothstep(-2.6, 0.2, z);
    let d = fbm2(x * 0.32 + 3, z * 0.32, 3) * 0.075 * (0.35 + 0.65 * dry);
    d += fbm2(x * 1.7, z * 1.7 + 9, 3) * 0.022 * (0.25 + 0.75 * dry);
    // Rüzgâr kırışıkları
    const warp = noise3(x * 0.5, 3.1, z * 0.5) * 1.6 + noise3(x * 1.3, 8.1, z * 1.3) * 0.5;
    d += Math.sin((z * 0.92 + x * 0.32) * 13 + warp * 2.4) * 0.0055 * dry * (0.5 + 0.5 * noise3(x * 0.4, 1.7, z * 0.4));
    d += footprintDepth(x, z);
    h += d * fade;
  }
  return h;
}

/** Oyun alanı dışındaki manzara arazisi. */
export function outerHeight(x, z) {
  const zp = z - bend(x);
  let h = profile(zp);
  const away = smoothstep(HALF, HALF + 5, Math.max(Math.abs(x), z, -z));
  const land = smoothstep(6.5, 15, zp);
  h += away * land * (fbm2(x * 0.09, zp * 0.13, 4) * 1.7 + 0.45 + fbm2(x * 0.5, zp * 0.5, 3) * 0.22);
  h += away * smoothstep(-2, 2, zp) * fbm2(x * 0.7, z * 0.7, 3) * 0.05;
  // Uzaktaki burun ve tepeler
  const far = smoothstep(55, 125, Math.abs(x)) * smoothstep(2, 34, zp);
  if (far > 0) h += far * (9 + 13 * (0.5 + 0.5 * noise3(x * 0.021, 4.2, zp * 0.026)) + fbm2(x * 0.07, zp * 0.07, 5) * 7);
  return h;
}

/** Açık denizde ilerleyen dalganın yüzey yüksekliği. GLSL karşılığı render/glsl.js içindedir. */
export function swell(x, z, t) {
  const s = z + HALF;
  const group = 0.62 + 0.38 * Math.sin(t * 0.21 + x * 0.05);
  const p = 1.02 * s + 0.07 * x - 1.45 * t;
  const main = Math.exp(1.15 * (Math.sin(p) - 1)) * 1.45 - 0.58;
  return 0.088 * group * main
    + 0.020 * Math.sin(1.9 * s - 0.42 * x - 2.15 * t + 1.3)
    + 0.011 * Math.sin(2.9 * s + 0.9 * x - 2.8 * t);
}
