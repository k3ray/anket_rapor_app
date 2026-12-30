// Oyuncaklar ve süsler: kürek, kova, mala, bayraklar, kabuklar, çakıl, yosun.
import * as THREE from '../../vendor/three.module.min.js';
import { noise3, rng, smoothstep } from '../core/math.js';
import { buildMold } from '../core/molds.js';
import { meshGeometry } from './moldStore.js';

export const plastic = (color, extra = {}) => new THREE.MeshPhysicalMaterial({
  color, roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.22, side: THREE.DoubleSide, ...extra,
});

function parametric(nu, nv, fn, color) {
  const pos = [], col = [], idx = [], p = new THREE.Vector3(), c = new THREE.Color();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    fn(i / nu, j / nv, p); pos.push(p.x, p.y, p.z);
    if (color) { color(i / nu, j / nv, c); col.push(c.r, c.g, c.b); }
    if (i < nu && j < nv) { const a = j * (nu + 1) + i, b = a + 1, d = a + nu + 1; idx.push(a, d, b, b, d, d + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; };

export function makeShovel() {
  const g = new THREE.Group(), yellow = plastic('#f6b60d'), blue = plastic('#1769c4');
  const blade = parametric(18, 22, (u, v, p) => {
    const x = (u - 0.5) * 2, taper = v < 0.35 ? Math.sqrt(1 - ((0.35 - v) / 0.35) ** 2 * 0.86) : 1, half = 0.15 * taper;
    p.set(x * half, 0.44 * v, 0.055 * (x * x) * (0.4 + v) - 0.04 * v * (1 - v));
  });
  g.add(mesh(blade, yellow));
  const ridge = new THREE.CapsuleGeometry(0.02, 0.24, 6, 10); g.add(mesh(ridge, yellow, 0, 0.36, 0.0));
  g.add(mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.62, 16), blue, 0, 0.74, 0.0));
  const grip = new THREE.TorusGeometry(0.085, 0.022, 12, 28); const t = mesh(grip, blue, 0, 1.12, 0); t.scale.set(1, 0.85, 1); g.add(t);
  return g;
}

export function makeBucket(color = '#e0352b') {
  const g = new THREE.Group(), m = plastic(color);
  const pts = [[0, 0], [0.19, 0], [0.205, 0.012], [0.27, 0.42], [0.295, 0.425], [0.298, 0.45], [0.275, 0.455], [0.262, 0.44], [0.196, 0.025], [0, 0.02]].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(pts, 48), m));
  const arc = new THREE.TorusGeometry(0.285, 0.011, 8, 40, Math.PI); const h = mesh(arc, plastic('#f5f1e6'), 0, 0.43, 0); h.rotation.x = 1.25; g.add(h);
  return g;
}

export function makeTrowel() {
  const g = new THREE.Group(), blue = plastic('#1f7fd1'), red = plastic('#e0352b');
  const s = new THREE.Shape(), w = 0.23, h = 0.13, r = 0.04;
  s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
  const p = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 3 }); p.rotateX(-Math.PI / 2);
  g.add(mesh(p, blue));
  const grip = new THREE.CapsuleGeometry(0.024, 0.2, 8, 14); grip.rotateZ(Math.PI / 2); g.add(mesh(grip, red, 0, 0.13, 0));
  for (const x of [-0.09, 0.09]) g.add(mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.12, 10), blue, x, 0.07, 0));
  return g;
}

/* ---- Süsler ---- */

function turkishFlagTexture() {
  // Türk Bayrağı Kanunu'ndaki oranlar (G = bayrak genişliği)
  const G = 340, c = document.createElement('canvas'); c.width = G * 1.5; c.height = G;
  const x = c.getContext('2d'), disc = (cx, d, color) => { x.fillStyle = color; x.beginPath(); x.arc(cx * G, G / 2, (d * G) / 2, 0, 7); x.fill(); };
  x.fillStyle = '#e30a17'; x.fillRect(0, 0, c.width, G);
  disc(0.5, 0.5, '#fff'); disc(0.5625, 0.4, '#e30a17');
  x.fillStyle = '#fff'; x.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = (i % 2 ? 0.125 * 0.381966 : 0.125) * G, a = Math.PI + (i * Math.PI) / 5;
    x.lineTo(0.8208 * G + r * Math.cos(a), G / 2 + r * Math.sin(a));
  }
  x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const PENNANTS = ['#1f7fd1', '#f6b60d', '#e8467c', '#12a08a', '#8a4bc2', '#ff7a2f'];

/** Rüzgârda dalgalanan kumaş. */
function clothMaterial(params, time) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.82, ...params });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <beginnormal_vertex>', `
        float fx = position.x, ph = uTime * 6.2 + modelMatrix[3].x * 3.0 + modelMatrix[3].z * 2.0, am = 0.042 * smoothstep(0.0, 0.30, fx);
        float wv = am * sin(fx * 17.0 - ph + position.y * 3.0) + am * 0.4 * sin(fx * 31.0 - ph * 1.6);
        float dw = am * 17.0 * cos(fx * 17.0 - ph + position.y * 3.0) + am * 12.4 * cos(fx * 31.0 - ph * 1.6);
        vec3 objectNormal = normalize(vec3(-dw, 0.0, 1.0));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position + vec3(0.0, -0.10 * fx * fx, wv);');
  };
  return m;
}

function makeFlag(kind, seed, time, cache) {
  const g = new THREE.Group();
  const wood = cache.wood ||= new THREE.MeshStandardMaterial({ color: '#d9bd8c', roughness: 0.7 });
  const pole = cache.pole ||= new THREE.CylinderGeometry(0.009, 0.011, 0.74, 10);
  g.add(mesh(pole, wood, 0, 0.30, 0));
  if (kind === 'bayrak') {
    const geo = cache.flag ||= (() => { const p = new THREE.PlaneGeometry(0.36, 0.24, 26, 6); p.translate(0.18, 0, 0); return p; })();
    cache.flagMat ||= clothMaterial({ map: turkishFlagTexture() }, time);
    g.add(mesh(geo, cache.flagMat, 0.009, 0.545, 0));
  } else {
    const geo = cache.pennant ||= parametric(24, 6, (u, v, p) => p.set(u * 0.36, (0.5 - v) * 0.2 * (1 - u * 0.97), 0));
    const color = PENNANTS[Math.floor(seed * PENNANTS.length) % PENNANTS.length];
    cache[color] ||= clothMaterial({ color }, time);
    g.add(mesh(geo, cache[color], 0.009, 0.565, 0));
  }
  return g;
}

const tinted = (cache) => (cache.shell ||= new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.4, side: THREE.DoubleSide }));

function makeScallop(cache) {
  cache.scallop ||= parametric(72, 26, (u, v, p) => {
    const a = (u - 0.5) * 2.15, k = a / 1.075, rib = Math.cos(a * 22);
    const r = v * (0.175 - 0.024 * k * k + 0.004 * rib * v), y = 0.055 * Math.sin(Math.PI * Math.min(1, v * 0.86 + 0.13)) * (1 - 0.45 * k * k) + 0.0052 * rib * smoothstep(0.1, 0.5, v);
    p.set(Math.sin(a) * r, y, 0.09 - Math.cos(a) * r);
  }, (u, v, c) => {
    const band = 0.5 + 0.5 * Math.sin(v * 21 + Math.cos((u - 0.5) * 47) * 0.6);
    c.setRGB(0.92, 0.80 - 0.22 * band * v, 0.70 - 0.30 * band * v).multiplyScalar(0.82 + 0.18 * Math.cos((u - 0.5) * 47));
  });
  return mesh(cache.scallop, tinted(cache));
}

function makeSnail(cache) {
  cache.snail ||= parametric(150, 16, (u, v, p) => {
    const t = u * Math.PI * 2 * 5.2, s = Math.exp(-u * 2.6), R = 0.052 * s, r = 0.044 * s, b = v * Math.PI * 2;
    const rr = R + r * Math.cos(b) * (1 + 0.05 * Math.cos(t * 9));
    p.set(rr * Math.cos(t), 0.045 + 0.19 * (1 - s) + r * Math.sin(b) * 1.15, rr * Math.sin(t));
  }, (u, v, c) => { const k = 0.5 + 0.5 * Math.sin(u * 120 + v * 9); c.setRGB(0.80, 0.60 - 0.20 * k, 0.42 - 0.22 * k); });
  const g = new THREE.Group(), m = mesh(cache.snail, tinted(cache)); m.rotation.z = 1.25; m.position.set(0.09, 0.05, 0); g.add(m);
  return g;
}

function makeStar(cache) {
  if (!cache.star) { cache.star = meshGeometry(buildMold('yildiz', 1 / 44).mesh); cache.starMat = new THREE.MeshStandardMaterial({ color: '#d4562a', roughness: 0.72 }); }
  const m = mesh(cache.star, cache.starMat); m.scale.setScalar(0.27); const g = new THREE.Group(); g.add(m); return g;
}

export function pebbleGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(0.06, 4), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.24 * noise3(x * 13 + seed, y * 13, z * 13) + 0.05 * noise3(x * 40, y * 40 + seed, z * 40);
    p.setXYZ(i, x * k * 1.25, y * k * 0.68, z * k);
  }
  g.computeVertexNormals(); return g;
}
const STONES = ['#8f8a84', '#b9a58c', '#6d6a6b', '#c9c1b4', '#8d6f5b', '#a8a39c'];

function makePebble(seed, cache) {
  const k = Math.floor(seed * 6) % 6;
  cache[`stone${k}`] ||= pebbleGeometry(k * 7.7); cache[`stoneMat${k}`] ||= new THREE.MeshPhysicalMaterial({ color: STONES[k], roughness: 0.55, clearcoat: 0.12 });
  const m = mesh(cache[`stone${k}`], cache[`stoneMat${k}`]); m.scale.setScalar(1.35); m.position.y = 0.03; const g = new THREE.Group(); g.add(m); return g;
}

function makeWeed(cache) {
  if (!cache.weed) {
    const r = rng(5), geos = [];
    for (let k = 0; k < 9; k++) {
      const a = r() * 6.28, len = 0.16 + r() * 0.17, bend = 0.4 + r() * 1.0, w = 0.014 + r() * 0.012, tw = r() * 3, shade = 0.7 + r() * 0.5;
      geos.push(parametric(3, 18, (u, v, p) => {
        const rad = len * v * (0.35 + bend * v * 0.65), y = len * v * (1.25 - bend * v * 0.85), s = (u - 0.5) * 2 * w * Math.sin(Math.PI * Math.min(1, v * 0.92 + 0.08)) * (1 + 0.35 * Math.sin(v * 26));
        const t = a + Math.sin(v * 5 + tw) * 0.25; p.set(Math.cos(t) * rad - Math.sin(t) * s, y + 0.01 * Math.sin(v * 22 + u * 3), Math.sin(t) * rad + Math.cos(t) * s);
      }, (u, v, c) => c.setRGB(0.055 * shade + 0.05 * v, 0.17 * shade + 0.10 * v, 0.035 * shade)));
    }
    cache.weed = geos; cache.weedMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.35, clearcoat: 0.4 });
  }
  const g = new THREE.Group(); for (const w of cache.weed) g.add(mesh(w, cache.weedMat)); return g;
}

function makeStick(cache) {
  cache.stick ||= parametric(14, 40, (u, v, p) => {
    const a = u * Math.PI * 2, r = (0.017 - 0.008 * v) * (1 + 0.18 * noise3(Math.cos(a) * 2, v * 9, Math.sin(a) * 2)), cx = 0.02 * Math.sin(v * 5), cz = 0.015 * Math.cos(v * 7);
    p.set(cx + Math.cos(a) * r, v * 0.62 - 0.07, cz + Math.sin(a) * r);
  }, (u, v, c) => { const k = 0.75 + 0.3 * noise3(u * 9, v * 40, 3); c.setRGB(0.40 * k, 0.30 * k, 0.21 * k); });
  cache.stickMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  return mesh(cache.stick, cache.stickMat);
}

export const DECOS = [
  { id: 'bayrak', name: 'Türk bayrağı', upright: true, tall: 0.67, r: 0.1 },
  { id: 'flama', name: 'Flama', upright: true, tall: 0.67, r: 0.1 },
  { id: 'istiridye', name: 'Deniz kabuğu', tall: 0.1, r: 0.15 },
  { id: 'salyangoz', name: 'Salyangoz', tall: 0.12, r: 0.12 },
  { id: 'denizyildizi', name: 'Deniz yıldızı', tall: 0.08, r: 0.15 },
  { id: 'cakil', name: 'Çakıl taşı', tall: 0.09, r: 0.09 },
  { id: 'yosun', name: 'Yosun', upright: true, tall: 0.25, r: 0.14 },
  { id: 'dal', name: 'Dal parçası', upright: true, tall: 0.55, r: 0.09 },
];
export const decoById = Object.fromEntries(DECOS.map((d) => [d.id, d]));

const cache = {};
export function makeDeco(id, seed, time) {
  switch (id) {
    case 'bayrak': case 'flama': return makeFlag(id, seed, time, cache);
    case 'istiridye': return makeScallop(cache);
    case 'salyangoz': return makeSnail(cache);
    case 'denizyildizi': return makeStar(cache);
    case 'cakil': return makePebble(seed, cache);
    case 'yosun': return makeWeed(cache);
    default: return makeStick(cache);
  }
}
