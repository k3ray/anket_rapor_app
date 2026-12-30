// Çizim hattı: sahne -> su -> saydamlar -> ışıma ve uzak bulanıklık -> ton eşleme.
import * as THREE from '../../vendor/three.module.min.js';
import { Pass, TONEMAP, target } from './glsl.js';

const VIEW = /* glsl */`uniform vec2 uNearFar;
float linear(float z) { return uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x)); }
`;
// Ekran uzayı köşe gölgesi (SSAO): girinti ve temas yerlerinde yakın çevrenin ışığı ne kadar kestiğini ölçer
const OCCLUSION = /* glsl */`${VIEW}
uniform sampler2D uDepth; uniform vec2 uTan, uShift;   // uShift: kaydırılmış izdüşüm merkezi
vec3 at(vec2 uv) { return vec3((uv * 2.0 - 1.0 + uShift) * uTan, -1.0) * linear(textureLod(uDepth, uv, 0.0).r); }
void main() {
  vec2 px = 1.0 / vec2(textureSize(uDepth, 0)), c = (floor(gl_FragCoord.xy) * 2.0 + 0.5) * px;
  vec3 p = at(c); float far = -p.z; if (far > 24.0) { o = vec4(1.0, far, 0.0, 1.0); return; }
  vec3 l = p - at(c - vec2(px.x, 0)), r = at(c + vec2(px.x, 0)) - p, d = p - at(c - vec2(0, px.y)), u = at(c + vec2(0, px.y)) - p;
  vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
  float R = 0.20, spin = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 0.0; vec2 reach = R / far / uTan * 0.5;
  for (int i = 0; i < 12; i++) {
    float q = (float(i) + 0.5) / 12.0, a = float(i) * 2.3999632 + spin; vec3 v = at(c + reach * q * vec2(cos(a), sin(a))) - p; float vv = dot(v, v);
    sum += max(0.0, dot(v, n) - 0.012 - 0.0012 * far) / (vv + 0.0008) * pow(max(0.0, 1.0 - vv / (R * R)), 2.0) * R;
  }
  o = vec4(clamp(1.0 - sum / 12.0 * 1.5, 0.0, 1.0), far, 0.0, 1.0);
}`;
const COPY = /* glsl */`${VIEW}
uniform sampler2D uColor, uDepth, uShade; uniform float uAmount;
void main() {
  float z = texture(uDepth, vUv).r, ao = 1.0; o = texture(uColor, vUv); gl_FragDepth = z;
  if (uAmount > 0.0) {
    float d = linear(z), s = 0.0, w = 0.0; vec2 px = 1.0 / vec2(textureSize(uShade, 0));
    for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) { vec2 q = texture(uShade, vUv + (vec2(i, j) - 1.5) * px).rg; float k = max(0.0001, 1.0 - abs(q.g - d) / (0.03 + 0.02 * d)); s += q.r * k; w += k; }
    ao = mix(1.0, s / w, uAmount * smoothstep(22.0, 12.0, d));
  }
  o.rgb *= mix(vec3(ao), vec3(1.0), (1.0 - ao) * vec3(0.30, 0.16, 0.06));   // kum gölgesi tümüyle griye dönmez
}`;
const DOWN = /* glsl */`uniform sampler2D uColor; uniform float uFirst;
void main() {
  vec2 p = 1.0 / vec2(textureSize(uColor, 0)); vec3 s = vec3(0); float w = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 c = texture(uColor, vUv + vec2(i, j) * p * 1.5).rgb; float k = (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0);
    if (uFirst > 0.5) k /= 1.0 + max(c.r, max(c.g, c.b)) * 0.6;
    s += c * k; w += k;
  }
  o = vec4(min(s / w, vec3(30.0)), 1.0);
}`;
const UP = /* glsl */`uniform sampler2D uColor, uBase; uniform float uMix;
void main() {
  vec2 p = 1.0 / vec2(textureSize(uColor, 0)); vec3 s = vec3(0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) s += texture(uColor, vUv + vec2(i, j) * p).rgb * (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0);
  o = vec4(mix(texture(uBase, vUv).rgb, s / 16.0, uMix), 1.0);
}`;
const FINAL = /* glsl */`${TONEMAP}
uniform sampler2D uColor, uDepth, uSoft, uBloom; uniform vec2 uNearFar; uniform float uExposure, uTime, uSharp;
void main() {
  vec3 c = texture(uColor, vUv).rgb;
  vec2 px = 1.0 / vec2(textureSize(uColor, 0));
  float z = texture(uDepth, vUv).r, d = uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x));
  // Kısık diyafram: ufuk hafifçe yumuşar
  float coc = smoothstep(16.0, 90.0, d) * 0.72; c = mix(c, texture(uSoft, vUv).rgb, coc);
  vec3 n = (texture(uColor, vUv + vec2(px.x, 0)).rgb + texture(uColor, vUv - vec2(px.x, 0)).rgb + texture(uColor, vUv + vec2(0, px.y)).rgb + texture(uColor, vUv - vec2(0, px.y)).rgb) * 0.25;
  vec3 hi = c - n; c = max(c + clamp(hi, -c * 0.25, c * 0.25) * uSharp * (1.0 - coc), 0.0);
  c = mix(c, texture(uBloom, vUv).rgb, 0.075);
  vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.34;
  c = aces(c * uExposure * 1.75);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = max(mix(vec3(l), c, 1.10), 0.0);
  c = toSRGB(clamp(c, 0.0, 1.0)); o = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}`;
// Kenar yumuşatma (FXAA, T. Lottes): kenar yönünde ortalama alır; film greni en sona eklenir
const SMOOTH = /* glsl */`
uniform sampler2D uColor; uniform float uTime;
void main() {
  vec2 px = 1.0 / vec2(textureSize(uColor, 0)); vec4 m = texture(uColor, vUv);
  float nw = texture(uColor, vUv + vec2(-1, 1) * px).a, ne = texture(uColor, vUv + px).a, sw = texture(uColor, vUv - px).a, se = texture(uColor, vUv + vec2(1, -1) * px).a;
  float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se))); vec3 c = m.rgb;
  if (hi - lo > max(0.045, hi * 0.11)) {
    vec2 d = vec2((nw + ne) - (sw + se), (nw + sw) - (ne + se));
    float k = 1.0 / (min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se) * 0.03125, 0.0078)); d = clamp(d * k, -8.0, 8.0) * px;
    vec4 a = 0.5 * (texture(uColor, vUv - d / 6.0) + texture(uColor, vUv + d / 6.0)), b = a * 0.5 + 0.25 * (texture(uColor, vUv - d * 0.5) + texture(uColor, vUv + d * 0.5));
    c = b.a < lo || b.a > hi ? a.rgb : b.rgb;
  }
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  o = vec4(c + g / 200.0, 1.0);
}`;

export class Pipeline {
  constructor(renderer, quality) {
    this.renderer = renderer; this.quality = quality;
    this.uniforms = { uNearFar: { value: new THREE.Vector2() }, uExposure: { value: 0.7 }, uTime: { value: 0 }, uSharp: { value: 0.55 } };
    this.pCopy = new Pass(COPY, { uColor: { value: null }, uDepth: { value: null }, uShade: { value: null }, uAmount: { value: quality.occlusion }, uNearFar: this.uniforms.uNearFar }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    this.pDown = new Pass(DOWN, { uColor: { value: null }, uFirst: { value: 0 } });
    this.pUp = new Pass(UP, { uColor: { value: null }, uBase: { value: null }, uMix: { value: 0.6 } });
    this.pFinal = new Pass(FINAL, { uColor: { value: null }, uDepth: { value: null }, uSoft: { value: null }, uBloom: { value: null }, ...this.uniforms });
    this.pShade = new Pass(OCCLUSION, { uDepth: { value: null }, uTan: { value: new THREE.Vector2() }, uShift: { value: new THREE.Vector2() }, uNearFar: this.uniforms.uNearFar });
    this.pSmooth = new Pass(SMOOTH, { uColor: { value: null }, uTime: this.uniforms.uTime });
    this.w = this.h = 0;
  }

  resize(w, h) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const t of [this.scene, this.lit, this.shade, this.flat, ...(this.down || []), ...(this.up || [])]) t?.dispose();
    this.scene = target(w, h, { depthBuffer: true, samples: this.quality.msaa });
    this.scene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.lit = target(w, h, { depthBuffer: true }); // kendi derinliği: saydam kalıp da netlikte hesaba katılır
    this.lit.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.shade = this.quality.occlusion ? target(w >> 1, h >> 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }) : null;
    this.flat = target(w, h, { type: THREE.UnsignedByteType });
    this.down = []; this.up = [];
    for (let i = 0, a = w, b = h; i < 5; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.down.push(target(a, b)); if (i < 4) this.up.push(target(a, b)); }
  }

  /** @param {THREE.WebGLRenderTarget|null} output null ise ekrana çizer */
  render(world, water, overlay, camera, output = null) {
    const r = this.renderer, u = water.uniforms;
    r.setRenderTarget(this.scene); r.clear(); r.render(world, camera);
    this.uniforms.uNearFar.value.set(camera.near, camera.far);
    if (this.shade) {
      const e = camera.projectionMatrix.elements; this.pShade.uniforms.uTan.value.set(1 / e[0], 1 / e[5]); this.pShade.uniforms.uShift.value.set(e[8], e[9]); this.pShade.uniforms.uDepth.value = this.scene.depthTexture;
      this.pShade.render(r, this.shade); this.pCopy.uniforms.uShade.value = this.shade.texture;
    }
    this.pCopy.uniforms.uColor.value = this.scene.texture; this.pCopy.uniforms.uDepth.value = this.scene.depthTexture;
    this.pCopy.render(r, this.lit);
    u.uScene.value = this.scene.texture; u.uDepth.value = this.scene.depthTexture;
    u.uNearFar.value.set(camera.near, camera.far); u.uProj.value.copy(camera.projectionMatrix); u.uPixels.value = this.scene.height; u.uView.value.copy(camera.matrixWorldInverse);
    r.render(water.scene, camera);
    r.render(overlay, camera);

    let src = this.lit;
    this.down.forEach((t, i) => { this.pDown.uniforms.uColor.value = src.texture; this.pDown.uniforms.uFirst.value = i ? 0 : 1; this.pDown.render(r, t); src = t; });
    for (let i = 3; i >= 0; i--) {
      this.pUp.uniforms.uColor.value = src.texture; this.pUp.uniforms.uBase.value = this.down[i].texture;
      this.pUp.render(r, this.up[i]); src = this.up[i];
    }
    const f = this.pFinal.uniforms;
    f.uColor.value = this.lit.texture; f.uDepth.value = this.lit.depthTexture; f.uSoft.value = this.down[1].texture; f.uBloom.value = this.up[0].texture;
    this.pFinal.render(r, this.flat);
    this.pSmooth.uniforms.uColor.value = this.flat.texture; this.pSmooth.render(r, output);
  }
}
