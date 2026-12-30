// Yüzeye tutunmuş iri kum taneleri: yapıların kenar çizgisini pürüzlendirir.
import { rng } from './math.js';

const CORNERS = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];
const FACES = [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5];
const hash = (x, y, z) => {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
};

/**
 * Ağa tane ekler. Konumdan türetilen seçim sayesinde yapı oyulunca değişmeyen yerdeki taneler yerinde kalır.
 * @param {number} density birim alandaki tane sayısı; 0 ise ağ olduğu gibi döner
 * @returns ağ ve tanesiz bölümün dizin sayısı (solid)
 */
export function addCrumbs(mesh, h, density) {
  const { position: p, normal: n, ao, index } = mesh, solid = index.length, limit = density * h * h * 4294967296, picks = [];
  if (density > 0) for (let i = 0; i < ao.length; i++) {
    if (n[i * 4 + 1] < -60 || p[i * 3 + 1] < 0.02) continue;
    const id = hash(Math.round(p[i * 3] / h), Math.round(p[i * 3 + 1] / h), Math.round(p[i * 3 + 2] / h));
    if (id < limit) picks.push(i, id);
  }
  if (!picks.length) return { ...mesh, solid };
  const count = picks.length / 2, v0 = ao.length, total = v0 + count * 6;
  const position = new Float32Array(total * 3), normal = new Int8Array(total * 4), light = new Uint8Array(total);
  const idx = total < 65536 ? new Uint16Array(solid + count * 24) : new Uint32Array(solid + count * 24);
  position.set(p); normal.set(n); light.set(ao); idx.set(index);
  for (let k = 0; k < count; k++) {
    const i = picks[k * 2], r = rng(picks[k * 2 + 1]), size = 0.0028 + 0.0062 * r() ** 3, a = r() * 6.283, c = Math.cos(a), s = Math.sin(a), v = v0 + k * 6;
    const nx = n[i * 4] / 127, ny = n[i * 4 + 1] / 127, nz = n[i * 4 + 2] / 127, sink = size * (0.45 * r() - 0.35);
    for (let q = 0; q < 6; q++) {
      const g = size * (0.85 + 0.35 * r()), x = CORNERS[q * 3], y = CORNERS[q * 3 + 1], z = CORNERS[q * 3 + 2], X = x * c + z * s, Z = z * c - x * s, j = v + q;
      position[j * 3] = p[i * 3] + nx * sink + X * g; position[j * 3 + 1] = p[i * 3 + 1] + ny * sink + y * g; position[j * 3 + 2] = p[i * 3 + 2] + nz * sink + Z * g;
      normal[j * 4] = X * 62 + nx * 64; normal[j * 4 + 1] = y * 62 + ny * 64; normal[j * 4 + 2] = Z * 62 + nz * 64; light[j] = ao[i];
    }
    for (let q = 0; q < 24; q++) idx[solid + k * 24 + q] = v + FACES[q];
  }
  return { position, normal, ao: light, index: idx, solid };
}
