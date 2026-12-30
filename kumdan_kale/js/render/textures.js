// Kum tanesi, pürüz, köpük, dalgacık ve ışık ağı (caustic) dokuları. Tane dokusu gerçek kum fotoğrafından gelir
// (assets/doku); o yüklenemezse o da diğerleri gibi açılışta GPU'da üretilir.
import * as THREE from '../../vendor/three.module.min.js';
import { NOISE, Pass, target } from './glsl.js';

const GRAIN = /* glsl */`${NOISE}
uniform float uCells;
vec3 grains(vec2 p, float per, float seed) {          // yükseklik, ton, sınır
  vec2 c = floor(p); float best = -1.0, tone = 0.5;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = c + vec2(i, j); vec3 k = vec3(mod(g, per), seed);
    vec2 r = h32(k), q = h32(k + vec3(0, 0, 31));
    float a = q.x * 6.283, rad = 0.52 + 0.30 * q.y;
    vec2 d = p - (g + 0.12 + 0.76 * r); d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d; d.x *= 1.0 + 0.45 * r.x;
    float h = 1.0 - dot(d, d) / (rad * rad); h = h > 0.0 ? sqrt(h) * rad * 0.8 + 0.5 * r.y : -1.0;
    if (h > best) { best = h; tone = h31(k + vec3(0, 0, 57)); }
  }
  return vec3(max(best, 0.0), tone, best);
}
float height(vec2 uv) { return grains(uv * uCells, uCells, 3.0).x * 0.62 + tfbm(uv * 32.0, 32.0, 9.0, 4) * 1.5; }
void main() {
  float e = 0.6 / 1024.0;
  float h = height(vUv), hx = height(vUv + vec2(e, 0)) - height(vUv - vec2(e, 0)), hy = height(vUv + vec2(0, e)) - height(vUv - vec2(0, e));
  vec3 g = grains(vUv * uCells, uCells, 3.0);
  float t = g.y;                                       // kuvars, amber ve koyu mineral taneleri
  float tone = 0.40 + 0.22 * t; if (t > 0.955) tone = 0.88; if (t < 0.018) tone = 0.14;
  o = vec4(clamp(vec2(hx, hy) / (2.0 * e * uCells) * 0.27 + 0.5, 0.0, 1.0), clamp(h * 0.75, 0.0, 1.0), tone);
}`;

// Fotoğraftan türetilen tane rengi ve yüksekliği, üretilen dokuyla aynı düzene getirilir: eğim (rg), yükseklik (b), ton (a)
const PHOTO = /* glsl */`
uniform sampler2D uColor, uHeight;
float height(vec2 uv) { return texture(uHeight, uv).r; }
void main() {
  float e = 1.0 / 1024.0, hx = height(vUv + vec2(e, 0)) - height(vUv - vec2(e, 0)), hy = height(vUv + vec2(0, e)) - height(vUv - vec2(0, e));
  vec3 c = texture(uColor, vUv).rgb; c *= c;
  o = vec4(clamp(vec2(hx, hy) * 1.25 + 0.5, 0.0, 1.0), clamp(height(vUv) * 0.62 + 0.06, 0.0, 1.0), clamp(mix(1.0, dot(c, vec3(0.2126, 0.7152, 0.0722)) / 0.3, 0.6) * 0.49, 0.0, 1.0));
}`;

const CLUMP = /* glsl */`${NOISE}
float height(vec2 uv) {
  float a = tfbm(uv * 5.0, 5.0, 1.0, 6);
  float b = 1.0 - abs(tfbm(uv * 11.0 + 0.3, 11.0, 5.0, 4) * 2.0 - 1.0);
  float pits = 1.0 - smoothstep(0.0, 0.42, tnoise(uv * 38.0, 38.0, 21.0));
  float lumps = smoothstep(0.6, 0.95, tnoise(uv * 46.0, 46.0, 33.0));
  return a * 1.1 + b * 0.16 - pits * 0.055 + lumps * 0.07;
}
void main() {
  float e = 0.75 / 1024.0, h = height(vUv);
  float hx = height(vUv + vec2(e, 0)) - height(vUv - vec2(e, 0)), hy = height(vUv + vec2(0, e)) - height(vUv - vec2(0, e));
  o = vec4(clamp(vec2(hx, hy) / (2.0 * e) * 0.055 + 0.5, 0.0, 1.0), clamp(h * 0.9, 0.0, 1.0), tfbm(vUv * 3.0, 3.0, 71.0, 5));
}`;

const FOAM = /* glsl */`${NOISE}
vec2 cells(vec2 p, float per, float seed) {
  vec2 c = floor(p); float a = 9.0, b = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = c + vec2(i, j), d = p - g - 0.08 - 0.84 * h32(vec3(mod(g, per), seed)); float e = length(d);
    if (e < a) { b = a; a = e; } else if (e < b) b = e;
  }
  return vec2(a, b);
}
void main() {
  vec2 w = vec2(tfbm(vUv * 7.0, 7.0, 2.0, 4), tfbm(vUv * 7.0, 7.0, 8.0, 4)) - 0.5;
  vec2 u = vUv + w * 0.11;
  vec2 A = cells(u * 7.0, 7.0, 1.0), B = cells(u * 17.0, 17.0, 4.0), C = cells(vUv * 44.0, 44.0, 6.0);
  float web = (1.0 - smoothstep(0.0, 0.20, A.y - A.x)) * 0.75 + (1.0 - smoothstep(0.0, 0.26, B.y - B.x)) * 0.5;
  float bubbles = 1.0 - smoothstep(0.0, 0.3, C.y - C.x);
  float body = tfbm(vUv * 6.0, 6.0, 12.0, 5);
  o = vec4(clamp(web, 0.0, 1.0), bubbles, body, 1.0);
}`;

const RIPPLE = /* glsl */`${NOISE}
void main() {
  vec2 slope = vec2(0); float h = 0.0;
  for (int i = 0; i < 56; i++) {
    vec2 r = h32(vec3(i, 3, 7)), s = h32(vec3(i, 9, 2));
    float m = 2.0 + 30.0 * pow(float(i) / 55.0, 1.35), a = (r.x - 0.5) * 2.7 + 1.5708;
    vec2 k = floor(vec2(cos(a), sin(a)) * m + 0.5); float l = max(length(k), 1.0), amp = 0.9 / pow(l, 1.12);
    float ph = 6.28318 * (dot(k, vUv) + s.x);
    h += amp * sin(ph) / l; slope += amp * cos(ph) * k / l;
  }
  o = vec4(clamp(slope * 0.21 + 0.5, 0.0, 1.0), clamp(h * 0.5 + 0.5, 0.0, 1.0), 1.0);
}`;

const CAUSTIC = /* glsl */`
uniform float uTime;
float net(vec2 uv, float time) {
  vec2 p = mod(uv * 6.28318530718, 6.28318530718) - 250.0, i = p; float c = 1.0;
  for (int n = 0; n < 5; n++) {
    float t = time * (1.0 - 3.5 / float(n + 1));
    i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + t) / 0.005), p.y / (cos(i.y + t) / 0.005)));
  }
  c = 1.17 - pow(c / 5.0, 1.4); return pow(abs(c), 8.0);
}
void main() { float t = uTime * 0.55 + 23.0; o = vec4(clamp(vec3(net(vUv, t), net(vUv + 0.004, t), net(vUv + 0.008, t)) * 0.5, 0.0, 1.0), 1.0); }`;

/** Kum fotoğrafını indirir. Ağ yoksa veya yavaşsa null döner; oyun açılışı buna takılmaz. */
export async function loadSand(patience = 9000) {
  const get = async (name) => {
    const r = await fetch(new URL(`../../assets/doku/${name}.webp`, import.meta.url)); if (!r.ok) throw new Error(r.status);
    return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' });
  };
  const late = new Promise((done) => { setTimeout(done, patience, null); });
  try { return await Promise.race([Promise.all([get('kum-renk'), get('kum-yukseklik')]), late]); } catch { return null; }
}

export class Textures {
  /** @param {ImageBitmap[]|null} sand loadSand() sonucu: tane rengi ve yüksekliği */
  constructor(renderer, quality, sand) {
    const aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), quality.anisotropy);
    const make = (fragment, size, uniforms) => {
      const t = target(size, size, {
        type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
        wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: aniso,
      });
      const pass = new Pass(fragment, uniforms);
      pass.render(renderer, t);
      return { t, pass };
    };
    if (sand) {
      const [color, height] = sand.map((image) => { const t = new THREE.Texture(image); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; });
      this.grain = make(PHOTO, 1024, { uColor: { value: color }, uHeight: { value: height } }).t.texture; height.dispose();
      if (quality.tint) { color.colorSpace = THREE.SRGBColorSpace; color.minFilter = THREE.LinearMipmapLinearFilter; color.generateMipmaps = true; color.anisotropy = aniso; color.dispose(); color.needsUpdate = true; this.tint = color; } else color.dispose();
    } else this.grain = make(GRAIN, 1024, { uCells: { value: 148 } }).t.texture;
    this.clump = make(CLUMP, 1024).t.texture;
    this.foam = make(FOAM, 1024).t.texture;
    this.ripple = make(RIPPLE, 512).t.texture;
    this._caustic = make(CAUSTIC, 256, { uTime: { value: 0 } });
    this.caustic = this._caustic.t.texture;
  }
  update(renderer, time) {
    this._caustic.pass.uniforms.uTime.value = time;
    this._caustic.pass.render(renderer, this._caustic.t);
  }
}
