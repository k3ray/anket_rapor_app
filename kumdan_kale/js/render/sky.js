// Gökyüzü: atmosfer saçılımı ve hacimli bulutlar bir kez panoramaya pişirilir; ortam ışığı da buradan çıkar.
import * as THREE from '../../vendor/three.module.min.js';
import { NOISE, Pass, target } from './glsl.js';

export const TIMES = {
  oglen: { name: 'Öğlen', azimuth: 148, elevation: 56, sun: [1.0, 0.945, 0.86], power: 5.6, exposure: 0.60, scatter: [0.020, 0.245, 0.285], cover: 0.42, sky: 1.0, warm: 0 },
  ikindi: { name: 'İkindi', azimuth: 128, elevation: 31, sun: [1.0, 0.86, 0.67], power: 5.6, exposure: 0.68, scatter: [0.022, 0.205, 0.235], cover: 0.45, sky: 1.0, warm: 0.12 },
  gunbatimi: { name: 'Gün batımı', azimuth: -38, elevation: 7.5, sun: [1.0, 0.53, 0.25], power: 4.8, exposure: 0.92, scatter: [0.030, 0.125, 0.225], cover: 0.50, sky: 1.25, warm: 0.85 },
};

export const SKY_LOOKUP = /* glsl */`
uniform sampler2D uSky;
vec2 skyUV(vec3 d) { return vec2(atan(d.x, -d.z) * 0.15915494 + 0.5, sqrt(clamp(d.y, 0.0, 1.0))); }
vec3 skyColor(vec3 d, float lod) { return textureLod(uSky, skyUV(d), lod).rgb; }
`;

const BAKE = /* glsl */`${NOISE}
uniform vec3 uSun; uniform vec3 uSunColor; uniform float uCover, uSteps, uRow0, uRows, uGain, uWarm;
const float RE = 6371e3, RA = 6471e3;
vec2 shell(vec3 p, vec3 d, float r) { float b = dot(p, d), c = dot(p, p) - r * r, k = b * b - c; if (k < 0.0) return vec2(1e9, -1e9); k = sqrt(k); return vec2(-b - k, -b + k); }
float ozone(float h) { return max(0.0, 1.0 - abs(h - 25000.0) / 15000.0); }
vec3 atmosphere(vec3 d) {
  // BO: ozonun yeşil-sarıyı soğurması; gün batımında ufkun yeşile kaçmasını önler
  const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6), BO = vec3(0.650e-6, 1.881e-6, 0.085e-6); const float BM = 11e-6;
  vec3 p = vec3(0, RE + 300.0, 0); float len = shell(p, d, RA).y / 18.0, t = 0.0, oR = 0.0, oM = 0.0, oO = 0.0;
  float mu = dot(d, uSun), g = 0.76, pR = 0.0596831 * (1.0 + mu * mu), pM = 0.1193662 * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 sR = vec3(0), sM = vec3(0);
  for (int i = 0; i < 18; i++) {
    vec3 q = p + d * (t + len * 0.5); float h = length(q) - RE, a = exp(-h / 8000.0) * len, b = exp(-h / 1200.0) * len;
    oR += a; oM += b; oO += ozone(h) * len;
    float l2 = shell(q, uSun, RA).y / 6.0, t2 = 0.0, lR = 0.0, lM = 0.0, lO = 0.0;
    for (int j = 0; j < 6; j++) { float k = length(q + uSun * (t2 + l2 * 0.5)) - RE; lR += exp(-k / 8000.0) * l2; lM += exp(-k / 1200.0) * l2; lO += ozone(k) * l2; t2 += l2; }
    vec3 T = exp(-(BR * (oR + lR) + BM * 1.1 * (oM + lM) + BO * (oO + lO)));
    sR += a * T; sM += b * T; t += len;
  }
  return 21.0 * (sR * BR * pR + sM * BM * pM);
}
// Tek saçılım ufku fazla sarı verir; çoklu saçılımın açık mavi pusunu ekler
vec3 clearSky(vec3 d) {
  vec3 c = atmosphere(normalize(vec3(d.x, max(d.y, 0.004), d.z))) * uGain; float l = dot(c, vec3(0.25, 0.6, 0.15));
  float low = exp(-max(d.y, 0.0) * 7.0); vec3 haze = l * mix(vec3(1.10, 1.30, 1.50), vec3(1.16, 0.98, 0.90), uWarm);
  c = mix(c, haze, low * (1.0 - 0.75 * uWarm));
  if (uWarm > 0.0) {
    // Gün batımı: güneş tarafında turuncu, karşı ufukta pembe, tepede mavi-mor
    float toward = pow(clamp(dot(normalize(d.xz + 1e-4), normalize(uSun.xz)) * 0.5 + 0.5, 0.0, 1.0), 1.6), high = smoothstep(0.02, 0.55, d.y);
    vec3 tint = mix(mix(vec3(1.10, 0.74, 1.22), vec3(1.28, 0.70, 0.42), toward), vec3(0.86, 0.94, 1.42), high);
    c *= mix(vec3(1.0), tint, smoothstep(0.1, 0.85, uWarm));
  }
  return max(mix(vec3(dot(c, vec3(0.25, 0.6, 0.15))), c, 1.22), 0.0) * mix(vec3(0.84, 0.98, 1.16), vec3(1.0), uWarm);
}
float cloud(vec3 p) {
  float y = (p.y - 1300.0) / 1900.0; if (y < 0.0 || y > 1.0) return 0.0;
  vec3 q = p * 0.00036; float base = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { base += a * vnoise(q); q = q * 2.03 + 7.1; a *= 0.5; }
  float shape = smoothstep(0.0, 0.10, y) * (1.0 - smoothstep(0.25, 1.0, y));
  float d = base / 0.875 - (1.0 - uCover * 0.86) + 0.13 * shape - 0.16 * y; if (d <= 0.0) return 0.0;
  for (int i = 0; i < 3; i++) { d -= a * 1.15 * vnoise(q); q = q * 2.07 + 3.7; a *= 0.5; }
  return clamp(d * 5.0 * shape, 0.0, 1.0);
}
void main() {
  float v = (uRow0 + vUv.y) / uRows;
  float y = v * v, az = (vUv.x - 0.5) * 6.2831853, c = sqrt(max(0.0, 1.0 - y * y));
  vec3 d = vec3(sin(az) * c, y, -cos(az) * c);
  vec3 col = clearSky(d);
  if (d.y > 0.012 && uSteps > 0.0) {
    float s = d.y + 0.018, t0 = 1300.0 / s, t1 = min(3200.0 / s, t0 + 16000.0), dt = (t1 - t0) / uSteps;
    float t = t0 + dt * h31(vec3(gl_FragCoord.xy, 1.0)), T = 1.0, mu = dot(d, uSun);
    vec3 sum = vec3(0), amb = clearSky(vec3(0.0, 1.0, 0.0)) * 1.5 + vec3(0.10);
    float hg = 0.55 + 0.9 * pow(max(mu, 0.0), 6.0) + 1.6 * pow(max(mu, 0.0), 40.0);
    for (float i = 0.0; i < uSteps && T > 0.02; i += 1.0) {
      vec3 p = vec3(d.x * t, s * t, d.z * t) + vec3(900.0, 0.0, 5200.0); float n = cloud(p);
      if (n > 0.0) {
        float L = 0.0, ls = 130.0; vec3 q = p; for (int j = 0; j < 4; j++) { q += uSun * ls; L += cloud(q) * ls; ls *= 1.7; }
        float beer = exp(-L * 0.0030) * 0.62 + 0.38 * exp(-L * 0.0006);
        float up = clamp((p.y - 1300.0) / 1500.0, 0.0, 1.0);
        vec3 lit = uSunColor * beer * hg * 1.75 + amb * (0.62 + 0.6 * up);
        float k = 1.0 - exp(-n * dt * 0.0062); sum += lit * k * T; T *= 1.0 - k;
      }
      t += dt;
    }
    float fade = exp(-t0 / 13000.0) * smoothstep(0.012, 0.05, d.y);
    col = mix(col, col * T + sum, fade);
  }
  o = vec4(min(col, vec3(40.0)), 1.0);
}`;

const EQUIRECT = /* glsl */`${SKY_LOOKUP}
uniform vec3 uGroundLand, uGroundSea;
void main() {
  float phi = (vUv.x - 0.5) * 6.2831853, th = (vUv.y - 0.5) * 3.14159265;
  vec3 d = vec3(cos(phi) * cos(th), sin(th), sin(phi) * cos(th));
  vec3 ground = mix(uGroundSea, uGroundLand, smoothstep(-0.75, -0.1, d.z));
  o = vec4(mix(ground, skyColor(d, 2.0), smoothstep(-0.03, 0.03, d.y)), 1.0);
}`;

export class Sky {
  constructor(renderer, quality) {
    this.renderer = renderer;
    const [w, h] = quality.sky;
    this.w = w; this.h = h; this.steps = quality.cloudSteps;
    this.map = target(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping });
    this.uniforms = {
      uSun: { value: new THREE.Vector3() }, uSunColor: { value: new THREE.Color() }, uCover: { value: 0.5 }, uGain: { value: 1 },
      uSteps: { value: this.steps }, uWarm: { value: 0 }, uRow0: { value: 0 }, uRows: { value: 1 },
    };
    this.bakePass = new Pass(BAKE, this.uniforms);
    this.equirect = target(512, 256, { wrapS: THREE.RepeatWrapping });
    this.equirectPass = new Pass(EQUIRECT, { uSky: { value: this.map.texture }, uGroundLand: { value: new THREE.Color() }, uGroundSea: { value: new THREE.Color() } });
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.env = null;
    this.horizon = new THREE.Color();
  }

  /** Panoramayı şeritler halinde üretir; telefonda GPU zaman aşımına düşmez. */
  async bake(preset, progress = () => {}, pause = () => new Promise(requestAnimationFrame)) {
    const el = THREE.MathUtils.degToRad(preset.elevation), az = THREE.MathUtils.degToRad(preset.azimuth);
    const sun = this.uniforms.uSun.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.uniforms.uSunColor.value.setRGB(...preset.sun);
    this.uniforms.uCover.value = preset.cover; this.uniforms.uWarm.value = preset.warm; this.uniforms.uGain.value = preset.sky;
    const strips = 16, rows = this.h / strips;
    this.uniforms.uRows.value = strips;
    this.map.texture.generateMipmaps = false;
    for (let i = 0; i < strips; i++) {
      this.uniforms.uRow0.value = i;
      this.map.viewport.set(0, i * rows, this.w, rows); this.map.scissor.set(0, i * rows, this.w, rows); this.map.scissorTest = true;
      if (i === strips - 1) this.map.texture.generateMipmaps = true;
      this.bakePass.render(this.renderer, this.map);
      progress((i + 1) / strips);
      if (i % 2) await pause();
    }
    this.map.viewport.set(0, 0, this.w, this.h); this.map.scissor.set(0, 0, this.w, this.h);
    this.map.scissorTest = false;
    const light = preset.power * (0.35 + 0.65 * Math.sin(el)) * 0.13;
    this.equirectPass.uniforms.uGroundLand.value.setRGB(0.74 * preset.sun[0], 0.57 * preset.sun[1], 0.39 * preset.sun[2]).multiplyScalar(light);
    this.equirectPass.uniforms.uGroundSea.value.setRGB(0.12, 0.26, 0.30).multiplyScalar(light * 1.6);
    this.equirectPass.render(this.renderer, this.equirect);
    this.equirect.texture.mapping = THREE.EquirectangularReflectionMapping;
    const env = this.pmrem.fromEquirectangular(this.equirect.texture);
    this.env?.dispose(); this.env = env;
    // Sis rengi: ufkun ortalaması
    const px = new Uint16Array(4), acc = [0, 0, 0];
    const row = Math.floor(this.h * 0.12);
    for (let i = 0; i < 16; i++) {
      this.renderer.readRenderTargetPixels(this.map, Math.floor(((i + 0.5) / 16) * this.w), row, 1, 1, px);
      for (let k = 0; k < 3; k++) acc[k] += THREE.DataUtils.fromHalfFloat(px[k]) / 16;
    }
    this.horizon.setRGB(...acc);
    this.renderer.setRenderTarget(null);
    return { sun: sun.clone(), env: env.texture };
  }
}
