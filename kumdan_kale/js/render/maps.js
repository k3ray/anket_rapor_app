// Simülasyon dizilerini GPU haritalarına çevirir: yumuşatılmış kum yüzeyi, su yüzeyi, ıslaklık ve köpük.
import * as THREE from '../../vendor/three.module.min.js';
import { SIZE } from '../core/beach.js';
import { COMMON, Pass, target } from './glsl.js';

const BSPLINE = /* glsl */`
vec4 bw(float t) { float a = 1.0 - t; return vec4(a * a * a, 3.0 * t * t * t - 6.0 * t * t + 4.0, 3.0 * a * a * a - 6.0 * a * a + 4.0, t * t * t) / 6.0; }
vec4 bd(float t) { float a = 1.0 - t; return vec4(-a * a, 3.0 * t * t - 4.0 * t, -3.0 * t * t + 2.0 * t + 1.0, t * t) * 0.5; }
`;

const SAND = /* glsl */`${BSPLINE}
uniform sampler2D uGround; uniform float uN, uDx;
void main() {
  vec2 p = vUv * uN - 0.5, f = fract(p); ivec2 b = ivec2(floor(p)) - 1; int m = int(uN) - 1;
  vec4 wx = bw(f.x), wy = bw(f.y), dx = bd(f.x), dy = bd(f.y);
  float h = 0.0, sx = 0.0, sy = 0.0, firm = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 s = texelFetch(uGround, clamp(b + ivec2(i, j), ivec2(0), ivec2(m)), 0).rg;
    h += s.r * wx[i] * wy[j]; firm += s.g * wx[i] * wy[j]; sx += s.r * dx[i] * wy[j]; sy += s.r * wx[i] * dy[j];
  }
  o = vec4(h, sx / uDx, sy / uDx, 1.0 - firm);
}`;

const SOLID = /* glsl */`uniform sampler2D uTop; uniform float uN;
void main() { ivec2 p = ivec2(gl_FragCoord.xy); float s = uN / float(textureSize(uTop, 0).x); o = vec4(texelFetch(uTop, ivec2(vec2(p) + 0.5), 0).r); }`;

const STATE = /* glsl */`
uniform sampler2D uPrev, uWater, uFoam, uMoist; uniform float uN, uDx, uDt, uTime, uInit;
vec4 W(ivec2 p) { return texelFetch(uWater, clamp(p, ivec2(0), ivec2(int(uN) - 1)), 0); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = W(p), l = W(p - ivec2(1, 0)), r = W(p + ivec2(1, 0)), u = W(p - ivec2(0, 1)), d = W(p + ivec2(0, 1));
  float px = 1.0 / uN; vec2 vel = c.gb; float D = c.r, sp = length(vel);
  // Köpük: akıntıyla taşınır; kırılan ve sığlaşan suda doğar
  vec2 back = vUv - vel * uDt / 16.0;
  float foam = texture(uPrev, back).r;
  foam = mix(foam, 0.25 * (texture(uPrev, back + vec2(px, 0)).r + texture(uPrev, back - vec2(px, 0)).r + texture(uPrev, back + vec2(0, px)).r + texture(uPrev, back - vec2(0, px)).r), 0.06);
  float conv = max(0.0, -((r.g - l.g) + (d.b - u.b)) * 0.5 / uDx);
  float eta = c.a + D; vec2 slope = vec2((r.r > 0.003 ? r.a + r.r : eta) - (l.r > 0.003 ? l.a + l.r : eta), (d.r > 0.003 ? d.a + d.r : eta) - (u.r > 0.003 ? u.a + u.r : eta)) * 0.5 / uDx;
  float shallow = smoothstep(0.002, 0.012, D) * (1.0 - smoothstep(0.10, 0.34, D));
  float src = smoothstep(0.35, 1.5, conv) * 2.6 * shallow + smoothstep(0.13, 0.32, length(slope)) * smoothstep(0.12, 0.4, sp) * 3.0 * smoothstep(0.004, 0.02, D);
  src += smoothstep(0.35, 0.9, sp) * (1.0 - smoothstep(0.01, 0.05, D)) * 1.6 * smoothstep(0.001, 0.004, D);
  foam = D > 0.0015 ? min(1.4, foam + src * uDt) * (1.0 - uDt * mix(0.34, 1.1, smoothstep(0.12, 0.4, D))) : foam * (1.0 - uDt * 0.75);
  // Islaklık: nem hesabı simülasyondadır; burada kareler arasında yumuşatılır, suyun değdiği yer hemen ıslanır
  vec4 prev = texture(uPrev, vUv); float M = texture(uMoist, vUv).r, w = max(mix(prev.g, M, min(1.0, uDt * 2.5)), smoothstep(0.0004, 0.003, D));
  // Çekilen dalganın kumda bıraktığı köpük izi
  float left = D > 0.006 ? prev.b * (1.0 - min(1.0, uDt * 5.0)) : max(prev.b * (1.0 - uDt * 0.17), min(foam, 1.0) * smoothstep(0.0001, 0.0012, D));
  if (uInit > 0.5) { foam = 0.0; left = 0.0; w = max(M, step(0.002, D)); }
  o = vec4(clamp(foam, 0.0, 1.4), clamp(w, 0.0, 1.0), clamp(left, 0.0, 1.0), 1.0);
}`;

const FILL = /* glsl */`
uniform sampler2D uWater, uGround; uniform float uN;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), m = ivec2(int(uN) - 1); vec4 c = texelFetch(uWater, p, 0);
  const float E = 0.0028;
  if (c.r > E) { o = vec4(c.a + c.r, 1.0, c.gb); return; }
  float s = 0.0, w = 0.0, g = texelFetch(uGround, p, 0).r; vec2 v = vec2(0);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec4 q = texelFetch(uWater, clamp(p + ivec2(i, j), ivec2(0), m), 0);
    if (q.r > E) { float k = 1.0 / float(i * i + j * j); s += (q.a + q.r) * k; v += q.gb * k; w += k; }
  }
  bool mold = c.a > g + 0.01;
  float eta = w > 0.0 ? s / w : g - 0.05; if (!mold) eta = min(eta, g - 0.001);
  o = vec4(eta, 0.0, w > 0.0 ? v / w : vec2(0));
}`;

const SURFACE = /* glsl */`${BSPLINE}
uniform sampler2D uFill; uniform float uN, uDx;
void main() {
  vec2 p = vUv * uN - 0.5, f = fract(p); ivec2 b = ivec2(floor(p)) - 1, m = ivec2(int(uN) - 1);
  vec4 wx = bw(f.x), wy = bw(f.y), dx = bd(f.x), dy = bd(f.y); vec4 r = vec4(0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 s = texelFetch(uFill, clamp(b + ivec2(i, j), ivec2(0), m), 0).rg;
    r += vec4(s * wx[i] * wy[j], s.r * dx[i] * wy[j] / uDx, s.r * wx[i] * dy[j] / uDx);
  }
  o = r;
}`;

const data = (n, format, channels, type = THREE.FloatType) => {
  const t = new THREE.DataTexture(new Float32Array(n * n * channels), n, n, format, type);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
};

export class FieldMaps {
  constructor(renderer, field, textures, quality) {
    this.renderer = renderer; this.field = field;
    const n = field.n, dx = SIZE / n, fine = Math.min(1024, n * 2);
    this.groundTex = data(n, THREE.RGFormat, 2);
    this.topTex = data(n, THREE.RedFormat, 1);
    this.waterTex = data(n, THREE.RGBAFormat, 4);
    this.moistTex = new THREE.DataTexture(new Uint8Array(n * n), n, n, THREE.RedFormat, THREE.UnsignedByteType); this.moistTex.minFilter = this.moistTex.magFilter = THREE.LinearFilter; this.moistTex.unpackAlignment = 1;
    this.sand = target(fine, fine);
    this.solid = target(n, n, { format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.state = [target(n, n), target(n, n)];
    this.fill = target(n, n);
    this.surface = target(quality.fineWater ? fine : n, quality.fineWater ? fine : n);
    const N = { value: n }, D = { value: dx };
    this.pSand = new Pass(SAND, { uGround: { value: this.groundTex }, uN: N, uDx: D });
    this.pSolid = new Pass(SOLID, { uTop: { value: this.topTex }, uN: N });
    this.pState = new Pass(COMMON + STATE, {
      uPrev: { value: null }, uWater: { value: this.waterTex }, uFoam: { value: textures.foam }, uMoist: { value: this.moistTex }, uN: N, uDx: D, uDt: { value: 0 }, uTime: { value: 0 }, uInit: { value: 1 },
    });
    this.pFill = new Pass(FILL, { uWater: { value: this.waterTex }, uGround: { value: this.groundTex }, uN: N });
    this.pSurface = new Pass(SURFACE, { uFill: { value: this.fill.texture }, uN: N, uDx: D });
    /** Malzemelerin paylaştığı değişkenler. */
    this.uniforms = {
      uSandMap: { value: this.sand.texture }, uSolid: { value: this.solid.texture }, uState: { value: this.state[0].texture },
      uSurface: { value: this.surface.texture }, uFlow: { value: this.fill.texture },
    };
  }

  restart() { this.pState.uniforms.uInit.value = 1; }

  /** @returns {boolean} kum yüzeyi değiştiyse true (gölge haritası yenilenmeli) */
  update(dt) {
    const { field: f, renderer: r } = this, n = f.n;
    let changed = false;
    if (f.groundDirty) {
      const a = this.groundTex.image.data;
      for (let i = 0, j = 0; i < n * n; i++, j += 2) { a[j] = f.ground[i]; a[j + 1] = f.firm[i]; }
      this.groundTex.needsUpdate = true; f.groundDirty = false; changed = true;
      this.pSand.render(r, this.sand);
    }
    if (f.solidDirty) {
      this.topTex.image.data.set(f.top); this.topTex.needsUpdate = true; f.solidDirty = false; changed = true;
      this.pSolid.render(r, this.solid);
    }
    if (f.moistDirty) { const m = this.moistTex.image.data; for (let i = 0; i < n * n; i++) m[i] = f.moist[i] * 255; this.moistTex.needsUpdate = true; f.moistDirty = false; }
    const w = this.waterTex.image.data, { depth, velX, velZ, solid } = f;
    for (let i = 0, j = 0; i < n * n; i++, j += 4) { w[j] = depth[i]; w[j + 1] = velX[i]; w[j + 2] = velZ[i]; w[j + 3] = solid[i]; }
    this.waterTex.needsUpdate = true;
    const s = this.pState.uniforms;
    s.uPrev.value = this.state[0].texture; s.uDt.value = Math.min(dt, 0.05); s.uTime.value = f.time;
    this.pState.render(r, this.state[1]); s.uInit.value = 0;
    this.state.reverse();
    this.uniforms.uState.value = this.state[0].texture;
    this.pFill.render(r, this.fill);
    this.pSurface.render(r, this.surface);
    return changed;
  }
}
