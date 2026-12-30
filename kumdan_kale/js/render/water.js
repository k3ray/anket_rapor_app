// Su yüzeyi: simülasyonla kabaran kıyı ve kanallar ile ufka uzanan deniz tek ağda çizilir.
import * as THREE from '../../vendor/three.module.min.js';
import { HALF, bend } from '../core/beach.js';
import { COMMON } from './glsl.js';
import { SKY_LOOKUP } from './sky.js';

const HEIGHT = /* glsl */`${COMMON}
uniform sampler2D uSurface; uniform float uTime;
float waterHeight(vec2 p) {
  vec2 b = vec2(p.x, p.y - bend(p.x)); float sea = swell(b, uTime);
  if (b.y > 7.9) return -3.0;
  if (b.y < -7.9) return sea;
  return mix(textureLod(uSurface, fieldUV(p), 0.0).r, sea, smoothstep(-6.9, -7.8, b.y));
}
`;

// Kıyı açığında kırılan dalga. swell() ile aynı fazda ilerler, dikleşir, öne devrilir ve oyun alanına girmeden söner.
const BREAKER = /* glsl */`
// Dalga tepesinin boyu, yaşı (0: devrilmeye başlar, ~2: çökmüş) ve sönümü. s: tepenin kıyıya dik konumu, id: dalganın sırası
vec2 crest(float s, float x, float id) {
  float power = 0.62 + 0.38 * sin(x * 0.31 + id * 2.4) * sin(x * 0.13 - id * 1.3), age = s + 3.4 + 0.9 * sin(x * 0.19 + id * 1.7);
  float A = 0.50 * power * smoothstep(-7.5, -0.4, age) * (1.0 - 0.72 * smoothstep(0.5, 2.6, age)) * (1.0 - smoothstep(-1.4, 0.5, s));
  return vec2(A, age);
}
// x: yükseklik, y: kıyıya doğru kayma, z: köpük, w: ince ve ışık geçiren tepe
vec4 breaker(vec2 b, float t) {
  float s = b.y + 8.0; if (s > 1.4 || s < -13.0) return vec4(0.0);
  float P = 1.02 * s + 0.07 * b.x - 1.45 * t - 1.5708, id = floor(P / 6.2832 + 0.5), d = (P - id * 6.2832) / 1.02;
  vec2 c = crest(s - d, b.x, id); float A = c.x, age = c.y, steep = smoothstep(-2.6, 0.2, age);
  float w = d > 0.0 ? mix(0.95, 0.36, steep) : mix(1.15, 0.80, steep), k = exp(-d * d / (w * w));
  float lean = 1.75 * smoothstep(-1.5, 0.5, age) * (1.0 - smoothstep(1.3, 2.8, age));
  float h = A * (k - 0.16 * exp(-(d - 1.0) * (d - 1.0) * 2.5));
  float torn = 0.5 + 0.5 * sin(b.x * 3.1 + id * 5.0) * sin(b.x * 1.27 - id);
  float roll = smoothstep(0.2, 1.3, age + 0.5 * torn), lip = smoothstep(0.55, 0.95, k) * smoothstep(-0.9, 0.3, age) * 0.75;
  float trail = d < 0.0 ? exp(d * 0.85) : 0.0, front = d > 0.0 ? smoothstep(0.03, 0.4, k) : 0.0;
  float foam = max(lip, roll * max(front, trail * 0.95)) * smoothstep(0.02, 0.10, A);
  return vec4(h, A * lean * k * sqrt(k), foam * (1.0 - smoothstep(0.2, 1.4, s)), k * steep * smoothstep(0.05, 0.3, A) * (1.0 - 0.8 * roll));
}
`;

const VERTEX = /* glsl */`${HEIGHT}
${BREAKER}
out vec3 vW, vBreakN; out vec2 vP; out vec3 vBreak;   // vP: kaymadan önceki yatay konum; doku ve harita okumaları bununla yapılır
uniform sampler2D uFoam;
float boil(vec2 p) { vec2 q = vec2(p.x, p.y - uTime * 1.1); return textureLod(uFoam, q * 0.31 + uTime * 0.05, 2.0).b * 1.3 + textureLod(uFoam, q * 0.83 - uTime * 0.07, 2.0).b * 0.6 - 0.55; }   // çöken suyun kabarması
vec3 lifted(vec2 p) { vec4 k = breaker(vec2(p.x, p.y - bend(p.x)), uTime); return vec3(p.x, waterHeight(p) + k.x, p.y + k.y); }
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xz;
  float far = smoothstep(60.0, 260.0, length(w.xz - cameraPosition.xz)), z = w.z - bend(w.x);
  w.y = mix(waterHeight(w.xz), 0.0, far); vBreak = vec3(0.0); vBreakN = vec3(0.0, 1.0, 0.0);
  if (z < -6.6 && z > -21.0 && far < 1.0) {
    vec4 k = breaker(vec2(w.x, z), uTime) * (1.0 - far); const float E = 0.05;
    vec3 here = vec3(w.x, w.y + k.x, w.z + k.y);
    vBreakN = normalize(cross(lifted(vP + vec2(0.0, E)) - here, lifted(vP + vec2(E, 0.0)) - here));
    if (k.z > 0.0) here += vBreakN * 0.15 * k.z * boil(vP);
    w.xyz = here; vBreak = vec3(smoothstep(0.004, 0.05, abs(k.x)), k.z, k.w);
  }
  vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
}`;

// Kırılan tepeden savrulan serpinti: her damlanın yolu zamandan hesaplanır, işlemciye yük bindirmez.
const SPRAY_VERTEX = /* glsl */`${COMMON}
${BREAKER}
uniform float uTime, uPixels; in vec4 seed; out float vA; out float vD;
void main() {
  float life = 0.55 + 0.5 * seed.y, n = floor(uTime / life + seed.x), age = fract(uTime / life + seed.x) * life, t0 = uTime - age;
  vec4 r = fract(seed.zwxy * vec4(1.0, 7.13, 13.7, 5.31) + n * vec4(0.6180, 0.7549, 0.5698, 0.3247));
  float x = (r.x * 2.0 - 1.0) * 24.0, limit = -0.8;
  float id = floor((1.02 * limit + 0.07 * x - 1.45 * t0 - 1.5708) / 6.2832), s = (id * 6.2832 + 1.5708 + 1.45 * t0 - 0.07 * x) / 1.02;
  vec2 c = crest(s, x, id); float on = smoothstep(-0.3, 0.3, c.y) * (1.0 - smoothstep(1.6, 2.6, c.y)) * smoothstep(0.08, 0.3, c.x);
  vec4 k = breaker(vec2(x, s - 8.0), t0); float mist = step(0.80, r.w);
  vec3 p = vec3(x + (r.y - 0.5) * 0.3, swell(vec2(x, s - 8.0), t0) + k.x * (0.75 + 0.35 * r.z), s - 8.0 + k.y * (0.6 + 0.6 * r.y) + bend(x));
  vec3 v = vec3((r.y - 0.5) * 0.7, 0.35 + 1.25 * r.z * r.z, 0.9 + 1.0 * r.w); v = mix(v, v * vec3(1.0, 0.45, 0.35), mist);
  p += v * age; p.y -= mix(4.9, 0.8, mist) * age * age;
  vec4 e = viewMatrix * vec4(p, 1.0); vD = -e.z; gl_Position = projectionMatrix * e;
  float q = age / life; vA = on * mix(0.7, 0.10, mist) * smoothstep(0.0, 0.1, q) * (1.0 - smoothstep(0.55, 1.0, q));
  gl_PointSize = clamp(uPixels * mix(0.0035 + 0.0065 * r.y * r.y, 0.16 + 0.30 * q, mist) * projectionMatrix[1][1] / vD, 1.0, 90.0);
  if (on < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const SPRAY_FRAGMENT = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D uDepth; uniform vec3 uSunDir, uSunColor, uAmbient; uniform vec2 uNearFar; in float vA, vD; out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float a = vA * smoothstep(1.0, 0.1, dot(q, q));
  float z = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r, here = uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x));
  if (a < 0.004 || here < vD) discard;
  o = vec4(uSunColor * max(uSunDir.y, 0.12) * 0.34 + uAmbient * 0.9, a);
}`;

const FRAGMENT = /* glsl */`
precision highp float; precision highp sampler2D;
${HEIGHT}
${SKY_LOOKUP}
uniform sampler2D uScene, uDepth, uRipple, uFoam, uState, uFlow, uSandMap;
uniform vec3 uSunDir, uSunColor, uScatter, uAmbient, uHorizon; uniform vec2 uNearFar; uniform mat4 uProj, uView;
in vec3 vW, vBreakN, vBreak; in vec2 vP; out vec4 o;
float viewDepth(vec2 uv) { float z = textureLod(uDepth, uv, 0.0).r; return uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x)); }
vec2 rip(vec2 uv) { return texture(uRipple, uv).rg * 2.0 - 1.0; }
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(uScene, 0)), p = vP, b = vec2(p.x, p.y - bend(p.x));
  bool box = abs(b.y) < 7.9; vec2 fuv = fieldUV(p);
  vec3 toEye = cameraPosition - vW; float dist = length(toEye); vec3 V = toEye / dist;
  float seaBlend = box ? smoothstep(-6.9, -7.8, b.y) : 1.0;
  vec4 surf = texture(uSurface, fuv), st = texture(uState, fuv); vec2 flow = box ? texture(uFlow, fuv).ba : vec2(0.0);

  // Sığ kenarda alt doku çözünürlüğünde temiz kıyı çizgisi
  float column = 1.0, ground = texture(uSandMap, fuv).r;
  if (box && seaBlend < 1.0) { column = surf.r - ground; if (surf.g < 0.06 || column < 0.0008) discard; }

  // Normal: dalga eğimi + akıntıyla sürüklenen dalgacıklar
  vec2 slope = surf.ba;
  if (seaBlend > 0.0) { float e = 0.12, h = swell(b, uTime); vec2 s = vec2(swell(b + vec2(e, 0), uTime) - h, swell(b + vec2(0, e), uTime) - h) / e; slope = mix(slope, s, seaBlend); }
  slope *= 1.0 - smoothstep(40.0, 160.0, dist);
  float sp = length(flow), open = smoothstep(-2.4, -6.0, b.y);
  float amp = mix(0.035 + 0.16 * smoothstep(0.05, 0.6, sp), 0.30, open) * smoothstep(0.0, 0.10, column);
  float t = uTime, k0 = fract(t * 0.42), k1 = fract(t * 0.42 + 0.5), m = abs(1.0 - 2.0 * k0);
  vec2 dr = vec2(0.03, 0.10) * t;
  vec2 r1 = mix(rip(p * 0.55 - flow * k0 * 1.0 - dr * 0.7), rip(p * 0.55 + 0.4 - flow * k1 * 1.0 - dr * 0.7), m);
  vec2 r2 = mix(rip(p.yx * vec2(-1, 1) * 1.45 - flow.yx * vec2(-1, 1) * k0 * 2.2 - dr.yx), rip(p.yx * vec2(-1, 1) * 1.45 + 0.7 - flow.yx * vec2(-1, 1) * k1 * 2.2 - dr.yx), m).yx * vec2(1, -1);
  vec2 r3 = rip(p * 0.11 - dr * 0.12) , r4 = rip(p * 0.028 + dr * 0.02);
  float farMix = smoothstep(8.0, 60.0, dist);
  vec2 d = (r1 * 0.85 + r2 * 0.55) * amp * mix(1.0, 0.45, farMix) + (r3 * 0.8 + r4 * 0.6) * open * mix(0.10, 0.34, farMix);
  vec3 N = normalize(vec3(-slope - d, 1.0).xzy), Nb = normalize(vBreakN);
  if (vBreak.x > 0.0) {
    // Dalga yüzünde yukarı çekilen suyun ince, dikey çizgileri
    vec2 pull = rip(vec2(p.x * 1.3, vW.y * 0.5 + t * 0.25)) * 0.34 + rip(vec2(p.x * 3.7, vW.y * 1.4 + t * 0.6)) * 0.22;
    N = normalize(mix(N, normalize(Nb + vec3(-d.x * 0.8 - pull.x, pull.y * 0.35, -d.y * 0.8)), vBreak.x));
  }
  if (dot(N, V) < 0.02) N = normalize(N + V * (0.03 - dot(N, V)));

  // Kırılma
  float here = viewDepth(uv), vz = -(uView * vec4(vW, 1.0)).z;
  if (here < vz - 0.002) discard;
  float thick0 = (here - vz) * dist / vz;
  vec2 off = (uView * vec4(N.x - 0.0, 0.0, N.z, 0.0)).xy * vec2(uProj[0][0], uProj[1][1]) * 0.22 * min(thick0, 0.9) / max(dist, 1.0);
  vec2 ruv = clamp(uv + off, 0.001, 0.999); float rz = viewDepth(ruv);
  if (rz < vz) { ruv = uv; rz = here; }
  float thick = max(0.0, (rz - vz) * dist / vz);
  vec3 bed = textureLod(uScene, ruv, 0.0).rgb;
  float day = clamp(uSunDir.y * 1.4 + 0.15, 0.0, 1.0);
  vec3 ext = vec3(1.05, 0.27, 0.215) * 1.15, T = exp(-ext * thick);
  // Kıyıya yakın hafif bulanıklık: havada asılı kum
  float murk = 1.0 - exp(-thick * mix(mix(0.05, 0.42, smoothstep(0.10, 0.75, sp)), 0.10, open)); vec3 silt = vec3(0.30, 0.245, 0.16) * (uSunColor * day * 0.16 + uAmbient * 0.35);
  vec3 body = uScatter * (uSunColor * (0.10 + 0.32 * day) + uAmbient);
  vec3 col = mix(bed, silt, murk * (1.0 - open * 0.7)) * T + body * (1.0 - T);
  // Dalga sırtından süzülen ışık
  col += uScatter * uSunColor * open * smoothstep(0.02, 0.13, vW.y) * pow(max(dot(-V, uSunDir), 0.0), 2.0) * 0.9;
  // Kırılan dalganın ince tepesi ışığı geçirir
  col = mix(col, uScatter * (uSunColor * (0.30 + 0.75 * max(dot(-V, uSunDir), 0.0)) * (0.25 + 0.75 * day) + uAmbient * 0.9) * 1.5, vBreak.z * vBreak.z * 0.8);

  // Yansıma: gökyüzü + ekran uzayında kale yansıması
  // Uzakta tek piksele birçok dalgacık düşer: Fresnel yüzey pürüzüne göre ortalanır (Bruneton 2010)
  float rough = mix(0.0, 0.16, farMix), F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0 * exp(-2.69 * rough)) / (1.0 + 22.7 * pow(rough, 1.5));
  vec3 R = reflect(-V, N); R.y = abs(R.y); vec3 refl = min(skyColor(R, mix(1.5, 4.6, open) + 1.2 * farMix), vec3(6.0));
  #if SSR_STEPS > 0
  if (dist < 26.0) {
    vec3 q = vW + vec3(0.0, 0.01, 0.0), dir = R; float st0 = 0.05 + dist * 0.006, prev = 0.0, tt = st0;
    for (int i = 0; i < SSR_STEPS; i++) {
      vec4 c = uProj * uView * vec4(q + dir * tt, 1.0); vec2 s = c.xy / c.w * 0.5 + 0.5;
      if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) break;
      float zz = viewDepth(s), diff = c.w - zz;
      if (diff > 0.0 && diff < 0.18 + (tt - prev) * 1.5) {
        float a = prev, e = tt;
        for (int j = 0; j < 4; j++) { float mid = 0.5 * (a + e); vec4 c2 = uProj * uView * vec4(q + dir * mid, 1.0); s = c2.xy / c2.w * 0.5 + 0.5; if (c2.w > viewDepth(s)) e = mid; else a = mid; }
        vec2 g = smoothstep(vec2(0.0), vec2(0.08), s) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - s);
        refl = mix(refl, textureLod(uScene, s, 0.0).rgb, g.x * g.y * smoothstep(26.0, 16.0, dist)); break;
      }
      prev = tt; tt = tt * 1.22 + st0;
    }
  }
  #endif
  col = mix(col, refl, F);

  // Güneş parıltısı (GGX)
  vec3 H = normalize(V + uSunDir); float nh = max(dot(N, H), 0.0), a = mix(0.045, 0.19, farMix) ; a = a * a + mix(0.004, 0.012, farMix);
  float den = nh * nh * (a * a - 1.0) + 1.0, D = a * a / (3.14159 * den * den);
  col += uSunColor * min(D * 0.25 * (0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0)), 60.0) * max(uSunDir.y, 0.0) * smoothstep(0.002, 0.03, column);

  // Köpük
  float foam = box ? st.r * (1.0 - seaBlend) : 0.0;
  vec2 fp = p * 0.36 - flow * k0 * 0.5, fq = p * 0.36 + 0.31 - flow * k1 * 0.5; vec3 fo = mix(texture(uFoam, fp).rgb, texture(uFoam, fq).rgb, m), fs = texture(uFoam, p * 1.1).rgb;
  float edge = box ? (1.0 - smoothstep(0.0, 0.028, column)) * smoothstep(-0.6, -1.6, b.y) * 0.55 * smoothstep(0.03, 0.22, sp) : 0.0;
  float pat = fo.r * 0.55 + fs.r * 0.22 + fo.b * 0.62, amt = clamp(foam + edge + vBreak.y * 1.25, 0.0, 1.25);
  // Çöken tepenin beyaz suyu: ağ deseni yerine sık, kabarık köpük
  if (vBreak.y > 0.0) { vec3 fz = texture(uFoam, vec2(p.x, p.y * 0.6 + vW.y * 1.2 - t * 0.5) * 2.3).rgb; pat = mix(pat, 0.42 + 0.5 * fz.r + 0.45 * fz.b, smoothstep(0.35, 0.9, vBreak.y)); }
  float cover = smoothstep(1.0 - amt * 0.92, 1.38 - amt * 0.70, pat + 0.12) * smoothstep(0.04, 0.45, amt);
  float lit = max(uSunDir.y, 0.12), shade = 1.0;
  if (vBreak.y > 0.05) {
    // Kabaran köpük topakları: yüzey eğimi köpük dokusundan türetilir
    vec2 fq = vec2(p.x, p.y - t * 1.1) * 0.83; const float E = 0.02; float h0 = texture(uFoam, fq).b;
    vec3 Nf = normalize(Nb + vec3(h0 - texture(uFoam, fq + vec2(E, 0.0)).b, 0.0, h0 - texture(uFoam, fq + vec2(0.0, E)).b) * 1.8);
    float k = smoothstep(0.05, 0.5, vBreak.y); lit = mix(lit, max(dot(Nf, uSunDir), 0.0) * 0.85 + 0.26, k); shade = mix(1.0, 0.82 + 0.26 * Nf.y + 0.25 * (h0 - 0.5), k);   // köpük ışığı içinde dağıtır, altı bütünüyle kararmaz
  }
  vec3 white = vec3(0.86, 0.89, 0.90) * (uSunColor * lit * 0.30 + uAmbient * 0.85 * shade) * (0.80 + 0.28 * fs.g);
  col = mix(col, white, clamp(cover, 0.0, 0.96));

  float film = box && seaBlend < 1.0 ? smoothstep(0.0008, 0.010, column) : smoothstep(0.0, 0.05, thick0);
  col = mix(textureLod(uScene, uv, 0.0).rgb, col, max(film, cover * 0.9));
  float haze = 1.0 - exp(-pow(dist / 330.0, 1.35)); col = mix(col, uHorizon, haze);
  o = vec4(col, 1.0);
}`;

function gridGeometry(xs, zs, keep = () => true) {
  const pos = new Float32Array(xs.length * zs.length * 3), idx = [];
  zs.forEach((z, j) => xs.forEach((x, i) => { const k = (j * xs.length + i) * 3; pos[k] = x; pos[k + 2] = z; }));
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    if (!keep((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2)) continue;
    const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx.length && pos.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
  return g;
}
export { gridGeometry };

/** Merkezde sık, uzağa doğru seyrekleşen eksen değerleri. */
export function spread(inner, step, outer, growth) {
  const a = [];
  for (let v = 0; v <= inner + 1e-6; v += step) a.push(Math.min(v, inner));
  for (let v = inner, s = step; v < outer; s *= growth) { v = Math.min(outer, v + s); a.push(v); }
  return a;
}

export class Water {
  constructor(shared, sky, textures, quality) {
    this.uniforms = {
      ...shared, uSky: { value: sky.map.texture }, uScene: { value: null }, uDepth: { value: null },
      uRipple: { value: textures.ripple }, uFoam: { value: textures.foam },
      uSunColor: { value: new THREE.Color() }, uScatter: { value: new THREE.Color() }, uAmbient: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
      uNearFar: { value: new THREE.Vector2() }, uProj: { value: new THREE.Matrix4() }, uView: { value: new THREE.Matrix4() },
    };
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { SSR_STEPS: quality.ssr },
    });
    const step = quality.waterStep, surf = Math.max(step, 0.09), half = spread(HALF, step, 420, 1.13), xs = [...half.slice(1).map((v) => -v).reverse(), ...half];
    // Dalganın kırıldığı şerit (z ≈ -8 … -14) devrilen tepeyi taşıyacak kadar sık örülür
    const sea = [...spread(HALF, step, HALF, 1), ...spread(6, surf, 632, 1.10).slice(1).map((v) => v + HALF)].slice(1).map((v) => -v).reverse(), land = spread(HALF, step, HALF, 1);
    const g = gridGeometry(xs, [...sea, ...land], (x, z) => Math.abs(x) < HALF || z - bend(x) < 3);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2000);
    this.mesh = new THREE.Mesh(g, material);
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);
    const count = quality.spray, seed = new Float32Array(count * 4).map(() => Math.random()), drops = new THREE.BufferGeometry();
    drops.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); drops.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.uniforms.uPixels = { value: 1 };
    this.spray = new THREE.Points(drops, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.uniforms, vertexShader: SPRAY_VERTEX, fragmentShader: SPRAY_FRAGMENT, transparent: true, depthWrite: false }));
    this.spray.frustumCulled = false; this.spray.renderOrder = 1; this.scene.add(this.spray);
  }
}
