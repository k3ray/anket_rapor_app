// Çizim hattı: sahne -> su -> saydamlar -> ışıma ve uzak bulanıklık -> ton eşleme.
import * as THREE from '../../vendor/three.module.min.js';
import { Pass, TONEMAP, target } from './glsl.js';

const COPY = 'uniform sampler2D uColor, uDepth; void main() { o = texture(uColor, vUv); gl_FragDepth = texture(uDepth, vUv).r; }';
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
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  o = vec4(toSRGB(clamp(c, 0.0, 1.0)) + g / 200.0, 1.0);
}`;

export class Pipeline {
  constructor(renderer, quality) {
    this.renderer = renderer; this.quality = quality;
    this.uniforms = { uNearFar: { value: new THREE.Vector2() }, uExposure: { value: 0.7 }, uTime: { value: 0 }, uSharp: { value: 0.55 } };
    this.pCopy = new Pass(COPY, { uColor: { value: null }, uDepth: { value: null } }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    this.pDown = new Pass(DOWN, { uColor: { value: null }, uFirst: { value: 0 } });
    this.pUp = new Pass(UP, { uColor: { value: null }, uBase: { value: null }, uMix: { value: 0.6 } });
    this.pFinal = new Pass(FINAL, { uColor: { value: null }, uDepth: { value: null }, uSoft: { value: null }, uBloom: { value: null }, ...this.uniforms });
    this.w = this.h = 0;
  }

  resize(w, h) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const t of [this.scene, this.lit, ...(this.down || []), ...(this.up || [])]) t?.dispose();
    this.scene = target(w, h, { depthBuffer: true, samples: this.quality.msaa });
    this.scene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.lit = target(w, h, { depthBuffer: true }); // kendi derinliği: saydam kalıp da netlikte hesaba katılır
    this.lit.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.down = []; this.up = [];
    for (let i = 0, a = w, b = h; i < 5; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.down.push(target(a, b)); if (i < 4) this.up.push(target(a, b)); }
  }

  /** @param {THREE.WebGLRenderTarget|null} output null ise ekrana çizer */
  render(world, water, overlay, camera, output = null) {
    const r = this.renderer, u = water.uniforms;
    r.setRenderTarget(this.scene); r.clear(); r.render(world, camera);
    Object.assign(this.pCopy.uniforms.uColor, { value: this.scene.texture }); this.pCopy.uniforms.uDepth.value = this.scene.depthTexture;
    this.pCopy.render(r, this.lit);
    u.uScene.value = this.scene.texture; u.uDepth.value = this.scene.depthTexture;
    u.uNearFar.value.set(camera.near, camera.far); u.uProj.value.copy(camera.projectionMatrix); u.uView.value.copy(camera.matrixWorldInverse);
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
    this.uniforms.uNearFar.value.set(camera.near, camera.far);
    this.pFinal.render(r, output);
  }
}
