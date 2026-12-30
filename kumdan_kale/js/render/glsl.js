// Gölgelendiriciler arasında paylaşılan GLSL parçaları ve tam ekran geçiş yardımcısı.
import * as THREE from '../../vendor/three.module.min.js';

export const COMMON = /* glsl */`
#define HALF_SIZE 8.0
float bend(float x) { float a = max(0.0, abs(x) - HALF_SIZE); return -(x < 0.0 ? 0.95 : 0.55) * a * a / (a + 38.0); }
// Dünya konumunu simülasyon dokusuna taşır; alan dışında kıyı boyunca uzatır.
vec2 fieldUV(vec2 p) { return (vec2(clamp(p.x, -7.96, 7.96), p.y - bend(p.x)) + HALF_SIZE) / (2.0 * HALF_SIZE); }
float swell(vec2 p, float t) {
  float s = p.y + HALF_SIZE, x = p.x;
  float g = 0.62 + 0.38 * sin(t * 0.21 + x * 0.05);
  float m = exp(1.15 * (sin(1.02 * s + 0.07 * x - 1.45 * t) - 1.0)) * 1.45 - 0.58;
  return 0.088 * g * m + 0.020 * sin(1.9 * s - 0.42 * x - 2.15 * t + 1.3) + 0.011 * sin(2.9 * s + 0.9 * x - 2.8 * t);
}
`;

export const NOISE = /* glsl */`
uint ihash(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; return v.x ^ (v.z >> 3u); }
float h31(vec3 p) { return float(ihash(uvec3(ivec3(p) + 100000)) & 0xffffffu) / 16777215.0; }
vec2 h32(vec3 p) { uint h = ihash(uvec3(ivec3(p) + 100000)); return vec2(h & 0xffffu, h >> 16u) / 65535.0; }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Döşenebilir 2B gürültü (per: hücre cinsinden tekrar aralığı)
float tnoise(vec2 p, float per, float seed) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define TC(o) h31(vec3(mod(i + o, per), seed))
  return mix(mix(TC(vec2(0, 0)), TC(vec2(1, 0)), f.x), mix(TC(vec2(0, 1)), TC(vec2(1, 1)), f.x), f.y);
}
float tfbm(vec2 p, float per, float seed, int oct) { float s = 0.0, a = 0.5; for (int i = 0; i < oct; i++) { s += a * tnoise(p, per, seed + float(i)); p *= 2.0; per *= 2.0; a *= 0.5; } return s; }
`;

export const TONEMAP = /* glsl */`
vec3 aces(vec3 c) {
  const mat3 a = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 b = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = a * c;
  return clamp(b * ((c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081)), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
`;

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const triangle = new THREE.BufferGeometry();
triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
triangle.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);

/** Tek üçgenle tüm hedefi kaplayan GPU geçişi. */
export class Pass {
  constructor(fragment, uniforms = {}, options = {}) {
    this.uniforms = uniforms;
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...options,
      vertexShader: 'out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; in vec2 vUv; out vec4 o;\n${fragment}`,
    });
    this.mesh = new THREE.Mesh(triangle, this.material);
    this.mesh.frustumCulled = false;
  }
  render(renderer, target) {
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, camera);
  }
}

export function target(w, h, options = {}) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: false, stencilBuffer: false, ...options,
  });
}
