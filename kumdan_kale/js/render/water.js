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

const VERTEX = /* glsl */`${HEIGHT}
out vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  float far = smoothstep(60.0, 260.0, length(w.xz - cameraPosition.xz));
  w.y = mix(waterHeight(w.xz), 0.0, far); vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAGMENT = /* glsl */`
precision highp float; precision highp sampler2D;
${HEIGHT}
${SKY_LOOKUP}
uniform sampler2D uScene, uDepth, uRipple, uFoam, uState, uFlow, uSandMap;
uniform vec3 uSunDir, uSunColor, uScatter, uAmbient, uHorizon; uniform vec2 uNearFar; uniform mat4 uProj, uView;
in vec3 vW; out vec4 o;
float viewDepth(vec2 uv) { float z = textureLod(uDepth, uv, 0.0).r; return uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x)); }
vec2 rip(vec2 uv) { return texture(uRipple, uv).rg * 2.0 - 1.0; }
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(uScene, 0)), p = vW.xz, b = vec2(p.x, p.y - bend(p.x));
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
  vec3 N = normalize(vec3(-slope - d, 1.0).xzy);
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
  float murk = 1.0 - exp(-thick * mix(0.30, 0.10, open)); vec3 silt = vec3(0.30, 0.245, 0.16) * (uSunColor * day * 0.16 + uAmbient * 0.35);
  vec3 body = uScatter * (uSunColor * (0.10 + 0.32 * day) + uAmbient);
  vec3 col = mix(bed, silt, murk * (1.0 - open * 0.7)) * T + body * (1.0 - T);
  // Dalga sırtından süzülen ışık
  col += uScatter * uSunColor * open * smoothstep(0.02, 0.13, vW.y) * pow(max(dot(-V, uSunDir), 0.0), 2.0) * 0.9;

  // Yansıma: gökyüzü + ekran uzayında kale yansıması
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y); vec3 refl = min(skyColor(R, 1.0 + 3.0 * farMix), vec3(6.0));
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
  float edge = box ? (1.0 - smoothstep(0.0, 0.028, column)) * smoothstep(-0.6, -1.6, b.y) * 0.55 : 0.0;
  float pat = fo.r * 0.55 + fs.r * 0.22 + fo.b * 0.62, amt = clamp(foam + edge, 0.0, 1.25);
  float cover = smoothstep(1.0 - amt * 0.92, 1.38 - amt * 0.70, pat + 0.12) * smoothstep(0.04, 0.45, amt);
  vec3 white = vec3(0.86, 0.89, 0.90) * (uSunColor * max(uSunDir.y, 0.12) * 0.30 + uAmbient * 0.85) * (0.80 + 0.28 * fs.g);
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
    const step = quality.waterStep, half = spread(HALF, step, 420, 1.13), xs = [...half.slice(1).map((v) => -v).reverse(), ...half];
    const sea = spread(HALF, step, 640, 1.10).slice(1).map((v) => -v).reverse(), land = spread(HALF, step, HALF, 1);
    const g = gridGeometry(xs, [...sea, ...land], (x, z) => Math.abs(x) < HALF || z - bend(x) < 3);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2000);
    this.mesh = new THREE.Mesh(g, material);
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);
  }
}
