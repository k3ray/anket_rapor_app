// Kum malzemesi: arazi, kalıptan çıkan kum ve damlalar aynı ışık ve ıslaklık modelini paylaşır.
import * as THREE from '../../vendor/three.module.min.js';
import { COMMON } from './glsl.js';

/** Gölgeyi temas noktasında keskin, uzakta yumuşak yapan yüzdelik gölge (PCSS). */
export function installSoftShadows(samples) {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const start = chunk.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
  const end = chunk.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', start);
  THREE.ShaderChunk.shadowmap_pars_fragment = `${chunk.slice(0, start)}#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
    {
      float px = 1.0 / shadowMapSize.x, ang = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float z = shadowCoord.z, sum = 0.0, cnt = 0.0; const float GA = 2.3999632;
      // Örnekler merkeze yığılır: ince çubukların temas gölgesi kaçmaz
      for (int i = 0; i < 10; i++) {
        float q = float(i) / 9.0, r = q * q * 0.007, a = float(i) * GA + ang;
        float d = unpackRGBAToDepth(texture2D(shadowMap, shadowCoord.xy + r * vec2(cos(a), sin(a))));
        if (d < z - 0.0009) { sum += d; cnt += 1.0; }
      }
      if (cnt > 0.5) {
        float w = clamp((z - sum / cnt) * shadowRadius, px * 1.3, 0.008); shadow = 0.0;
        for (int i = 0; i < ${samples}; i++) {
          float r = sqrt((float(i) + 0.5) / ${samples}.0) * w, a = float(i) * GA + ang;
          shadow += step(z, unpackRGBAToDepth(texture2D(shadowMap, shadowCoord.xy + r * vec2(cos(a), sin(a)))) + 0.0005 + w * 0.16);
        }
        shadow /= ${samples}.0;
      }
    }
    ${chunk.slice(end)}`;
}

const VERTEX_PARS = /* glsl */`
#include <common>
uniform sampler2D uSandMap;
varying vec3 vWP; varying vec3 vTP; varying vec3 vWN; varying float vOcc;
#ifdef SAND_OBJECT
attribute float occ, core;
varying float vCore;
#endif
`;

const FIELD_POSITION = /* glsl */`
#ifdef SAND_FIELD
  transformed.y = textureLod(uSandMap, (position.xz + 8.0) / 16.0, 0.0).r + position.y;
#endif
`;

const VERTEX_WORLD = /* glsl */`
#include <project_vertex>
vec4 sandWorld = vec4(transformed, 1.0); vec3 sandNormal = objectNormal; vec3 sandOrigin = modelMatrix[3].xyz;
#ifdef USE_INSTANCING
  sandWorld = instanceMatrix * sandWorld; sandNormal = mat3(instanceMatrix) * sandNormal;
#endif
sandWorld = modelMatrix * sandWorld; vWP = sandWorld.xyz; vTP = sandWorld.xyz - sandOrigin; vWN = normalize(mat3(modelMatrix) * sandNormal);
#ifdef SAND_OBJECT
  vOcc = occ; vCore = core;
#else
  vOcc = 1.0;
#endif
`;

const FRAGMENT_PARS = /* glsl */`
#include <common>
${COMMON}
uniform sampler2D uGrain, uClump, uFoam, uSandMap, uSolid, uState, uSurface, uCaustic;
uniform float uDamp, uTime; uniform vec3 uSunDir;
#ifdef SAND_PHOTO
uniform sampler2D uTint;
#endif
varying vec3 vWP; varying vec3 vTP; varying vec3 vWN; varying float vOcc;
#ifdef SAND_OBJECT
varying float vCore;
#endif
vec3 sN, sGeo; float sWet, sAO, sUnder, sCav, sNear, sFilm;
vec4 tri(sampler2D t, vec3 p, vec3 w, out vec3 g) {
  vec4 a = texture2D(t, p.zy), b = texture2D(t, p.xz), c = texture2D(t, p.xy + 0.37);
  a.rg = a.rg * 2.0 - 1.0; b.rg = b.rg * 2.0 - 1.0; c.rg = c.rg * 2.0 - 1.0;
  g = w.x * vec3(0.0, a.g, a.r) + w.y * vec3(b.r, 0.0, b.g) + w.z * vec3(c.r, c.g, 0.0);
  return a * w.x + b * w.y + c * w.z;
}
// Yükseklik haritasının mip düzeylerinden geniş ölçekli çevresel gölgelenme
float heightAO(vec3 p, vec3 n) {
  float o = 0.0, r = 0.075, w = 0.34, tex = float(textureSize(uSolid, 0).x) / 16.0;
  for (int i = 0; i < 5; i++) {
    vec2 q = (p.xz + n.xz * r * 1.35 + 8.0) / 16.0;
    o += w * clamp((textureLod(uSolid, q, log2(max(1.0, r * 1.7 * tex))).r - p.y - n.y * r * 0.12) / (r * 1.5), 0.0, 1.0);
    r *= 1.9; w *= 0.86;
  }
  return clamp(1.0 - o * 0.72, 0.0, 1.0);
}
`;

const FRAGMENT_ALBEDO = /* glsl */`
{
  vec2 fuv = fieldUV(vWP.xz); vec4 sm = texture2D(uSandMap, fuv);
  sN = normalize(vWN); float loose = 0.12;
  #ifdef SAND_FIELD
    sN = normalize(vec3(-sm.g, 1.0, -sm.b)); loose = sm.a;
  #endif
  sGeo = sN; 
  #ifdef SAND_FIELD
    vec3 tw = pow(abs(sN) * vec3(1.35, 1.0, 1.35), vec3(5.0));   // yamaçta üstten izdüşüm uzamasın
  #else
    vec3 tw = pow(abs(sN), vec3(5.0));
  #endif
  tw /= tw.x + tw.y + tw.z;
  vec3 gGrain, gClump, gFine;
  vec4 grain = tri(uGrain, vTP * 2.35, tw, gGrain), clump = tri(uClump, vTP * 0.57, tw, gClump), fine = tri(uClump, vTP * 1.9 + 0.31, tw, gFine);
  float dist = length(vViewPosition); sNear = 1.0 - smoothstep(4.0, 16.0, dist);

  // Islaklık ve su altı
  vec4 surf = texture2D(uSurface, fuv); float depth = surf.r - vWP.y;
  #ifdef SAND_FIELD
    float wet = texture2D(uState, fuv).g; sUnder = smoothstep(0.35, 0.6, surf.g) * smoothstep(0.0, 0.015, depth);
    sFilm = smoothstep(0.82, 1.0, wet) * (1.0 - smoothstep(0.02, 0.35, length(sm.gb)));
  #elif defined(SAND_OUTER)
    float zb = vWP.z - bend(vWP.x), inside = step(abs(zb), 7.9);
    float wet = mix(step(zb, 0.0), texture2D(uState, fuv).g, inside);
    sUnder = mix(step(zb, 0.0), smoothstep(0.35, 0.6, surf.g) * smoothstep(0.0, 0.015, depth), inside); sFilm = smoothstep(0.82, 1.0, wet) * inside; loose = 0.3;
  #else
    vec2 q = fieldUV(vWP.xz + sN.xz * 0.13); vec4 near = texture2D(uSurface, q);
    float base = texture2D(uSandMap, q).r, level = mix(base, near.r, step(0.4, near.g)), rise = vWP.y - level + (clump.b - 0.5) * 0.10;
    #ifdef SAND_OBJECT
      // Dip ve oyuk içleri nemli kalır; üst kenarlar ve çıkıntılar önce kurur
      float hold = 0.80 * (1.0 - smoothstep(0.04, 0.46, vTP.y + (clump.a - 0.5) * 0.9)) + 0.50 * (1.0 - vOcc) + 0.42 * smoothstep(0.42, 0.62, clump.a);
      float damp0 = clamp(uDamp * (0.16 + hold) + vCore * (0.30 + 0.5 * uDamp), 0.0, 1.0);
    #else
      float damp0 = uDamp * (0.62 + 0.38 * smoothstep(0.35, 0.65, clump.a));
    #endif
    float wet = max(texture2D(uState, q).g * (1.0 - smoothstep(0.0, 0.30, rise)), damp0);
    sUnder = step(0.4, near.g) * smoothstep(0.0, 0.02, near.r - vWP.y); sFilm = 0.0;
  #endif
  sWet = clamp(max(wet, sUnder) + (fine.b - 0.5) * 0.18 * wet * (1.0 - wet) * 4.0, 0.0, 1.0);

  // Renk: tane tonu, topak oyukları ve geniş lekeler
  vec3 dry = vec3(0.665, 0.492, 0.305), damp = vec3(0.285, 0.180, 0.093);
  float macro = texture2D(uClump, vWP.xz * 0.043).a * 0.6 + texture2D(uClump, vWP.xz * 0.19 + 0.4).a * 0.4;
  dry = mix(dry * vec3(0.90, 0.87, 0.84), dry * vec3(1.07, 1.08, 1.10), smoothstep(0.3, 0.7, macro));
  vec3 col = mix(dry, damp, sWet * (0.86 + 0.14 * clump.a));
  #ifdef SAND_PHOTO
    // Gerçek tanelerin rengi: kuvars, amber ve koyu mineraller kum renginin üzerine çarpan olarak biner
    vec3 tint = (texture2D(uTint, vTP.zy * 2.35).rgb * tw.x + texture2D(uTint, vTP.xz * 2.35).rgb * tw.y + texture2D(uTint, (vTP.xy * 2.35 + 0.37)).rgb * tw.z) / 0.3;
    col *= mix(vec3(1.0), tint, mix(0.62, 0.50, sWet));
  #else
    float tone = grain.a * 2.05; col *= mix(1.0, tone, mix(0.80, 0.55, sWet));
    col *= mix(vec3(1.0), vec3(1.06, 0.98, 0.88), (grain.a - 0.5) * 1.2);
  #endif
  sCav = mix(1.0, smoothstep(-0.12, 0.62, grain.b), 0.62) * mix(1.0, 0.62 + 0.76 * clump.b, 0.30 + 0.5 * loose) * mix(1.0, 0.66 + 0.68 * fine.b, 0.35);
  col *= mix(1.0, sCav, 0.62);
  #ifdef SAND_OBJECT
    // Kalıba kat kat bastırılan kumun ince tabakaları
    float bed = vTP.y * 46.0 + (clump.b - 0.5) * 7.0 + (macro - 0.5) * 9.0, seam = smoothstep(0.35, 0.75, fine.a) * (1.0 - abs(sGeo.y));
    col *= 1.0 + 0.075 * sin(bed) * seam;
  #endif
  #if defined(SAND_FIELD) || defined(SAND_OUTER)
    // Çekilen dalganın bıraktığı köpük izi
    float left = texture2D(uState, fuv).b;
    #ifdef SAND_OUTER
      left *= inside;
    #endif
    if (left > 0.01) { vec3 fp = texture2D(uFoam, vWP.xz * 0.62).rgb, fq = texture2D(uFoam, vWP.xz * 1.7 + 0.3).rgb; col = mix(col, vec3(0.80, 0.81, 0.78), smoothstep(1.02 - left * 0.75, 1.30 - left * 0.5, fp.r * 0.62 + fq.g * 0.42 + fp.b * 0.45) * 0.8); }
  #endif
  #ifdef SAND_OUTER
    float green = smoothstep(2.6, 5.5, vWP.y + 3.0 * (macro - 0.5)) * smoothstep(0.35, 0.8, sGeo.y + 0.5 * (texture2D(uClump, vWP.xz * 0.06).b - 0.4));
    col = mix(col, mix(vec3(0.055, 0.085, 0.025), vec3(0.17, 0.17, 0.065), texture2D(uClump, vWP.xz * 0.11).b), green * 0.92);
  #endif
  diffuseColor.rgb = col;

  // Ayrıntı normali
  float gs = mix(0.80, 0.50, sWet) * (1.0 - 0.75 * sFilm), cs = mix(0.17, 0.58, loose) * (1.0 - 0.7 * sFilm);
  #ifdef SAND_OBJECT
    cs = 0.46; gs *= 1.25;
  #endif
  vec3 g = gGrain * gs + gClump * cs * 0.8 + gFine * cs * 0.75;
  sN = normalize(sN - (g - sN * dot(g, sN)));
  #ifdef SAND_OBJECT
    sN = normalize(sN + vec3(0.0, 0.20 * cos(bed) * seam * sNear, 0.0));
  #endif
  sAO = heightAO(vWP, normalize(vWN)) * mix(1.0, vOcc, 0.92);
}
`;

const FRAGMENT_LIGHT = /* glsl */`
{
  float ao = sAO * mix(1.0, sCav, 0.5);
  reflectedLight.indirectDiffuse *= ao;
  // Güneşli kumdan gölgeye sıçrayan sıcak ışık
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uBounce * (1.0 - sAO) * sAO * 0.55;
  reflectedLight.indirectSpecular *= ao * mix(0.35, 1.0, sWet);
  // Geometrik olarak güneşe ters yüzler ayrıntı normaliyle aydınlanmasın
  reflectedLight.directDiffuse *= mix(1.0, ao, 0.28) * smoothstep(-0.02, 0.14, dot(sGeo, uSunDir));
  if (sUnder > 0.0) {
    vec2 w = vWP.xz + uSunDir.xz * 0.2; float d = clamp(texture2D(uSurface, fieldUV(vWP.xz)).r - vWP.y, 0.0, 1.5);
    float c = min(texture2D(uCaustic, w * 0.52).g, texture2D(uCaustic, w * 0.41 + vec2(0.37, 0.61)).r) * 2.0;
    reflectedLight.directDiffuse *= 1.0 + sUnder * (c * 2.4 - 0.18) * smoothstep(0.02, 0.16, d) * (1.0 - smoothstep(0.7, 1.6, d));
  }
  // Kuvars tanelerinin güneşte parlaması
  float visible = dot(reflectedLight.directDiffuse, vec3(0.4)) / max(0.02, dot(diffuseColor.rgb, vec3(0.4)));
  vec3 ip = floor(vTP * 190.0 + 0.5); float id = fract(sin(dot(ip, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  if (id > 0.986 && sNear > 0.0) {
    vec3 rn = normalize(fract(vec3(id * 917.0, id * 5303.0, id * 7919.0)) * 2.0 - 1.0 + sN * 1.1);
    float s = pow(max(dot(rn, normalize(uSunDir + normalize(cameraPosition - vWP))), 0.0), 90.0);
    reflectedLight.directSpecular += directionalLights[0].color * s * visible * 0.55 * sNear * (1.0 - 0.6 * sWet);
  }
}
`;

/**
 * @param {'SAND_FIELD'|'SAND_OUTER'|'SAND_OBJECT'|'SAND_LOOSE'} kind
 * @param {object} shared Haritaların ve güneşin ortak değişkenleri
 */
export function sandMaterial(kind, shared) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.defines = { ...m.defines, [kind]: 1, ...(shared.uTint.value && { SAND_PHOTO: 1 }) };
  m.userData.damp = { value: 0 };
  m.customProgramCacheKey = () => kind;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uDamp: m.userData.damp });
    s.vertexShader = s.vertexShader.replace('#include <common>', VERTEX_PARS)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FIELD_POSITION}`)
      .replace('#include <project_vertex>', VERTEX_WORLD);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAGMENT_PARS + 'uniform vec3 uBounce;')
      .replace('#include <map_fragment>', FRAGMENT_ALBEDO)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.97, 0.50, sWet * sWet), 0.13, sFilm * 0.9);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(sN, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', FRAGMENT_LIGHT);
  };
  return m;
}

/** Arazinin gölge haritasına kabartılmış haliyle yazılması için derinlik malzemesi. */
export function fieldDepthMaterial(shared) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSandMap = shared.uSandMap;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform sampler2D uSandMap;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y = textureLod(uSandMap, (position.xz + 8.0) / 16.0, 0.0).r + position.y;');
  };
  return m;
}
