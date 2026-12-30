// Manzara: dış arazi, gök kubbe, kayalar, kumul otları, şemsiye, yelkenliler, martılar.
import * as THREE from '../../vendor/three.module.min.js';
import { HALF, bend, outerHeight } from '../core/beach.js';
import { fbm2, noise3, rng, smoothstep } from '../core/math.js';
import { sandMaterial } from './sand.js';
import { SKY_LOOKUP } from './sky.js';
import { gridGeometry, spread } from './water.js';
import { makeBucket, makeDeco, makeShovel, pebbleGeometry, plastic } from './toys.js';

function skyDome(sky, shared) {
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.BackSide, depthWrite: false,
    uniforms: { uSky: { value: sky.map.texture }, uSunDir: shared.uSunDir, uSunColor: shared.uSunColor },
    vertexShader: 'out vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `precision highp float; ${SKY_LOOKUP} uniform vec3 uSunDir, uSunColor; in vec3 vD; out vec4 o;
      void main() { vec3 d = normalize(vD); vec3 c = skyColor(vec3(d.x, max(d.y, 0.0), d.z), 0.0); float m = dot(d, uSunDir);
        c += uSunColor * (smoothstep(0.99985, 0.99995, m) * 24.0 + pow(max(m, 0.0), 900.0) * 1.6); o = vec4(c, 1.0); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), m);
  dome.frustumCulled = false; dome.renderOrder = 10;
  return dome;
}

function outerLand(shared, quality) {
  const step = quality.outerStep, sx = spread(HALF, step, 260, 1.14), xs = [...sx.slice(1).map((v) => -v).reverse(), ...sx];
  const g = gridGeometry(xs, [...spread(HALF, step, 70, 1.13).slice(1).map((v) => -v).reverse(), ...spread(HALF, step, 170, 1.12)],
    (x, z) => Math.max(Math.abs(x), Math.abs(z)) > HALF);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, outerHeight(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, sandMaterial('SAND_OUTER', shared));
  m.receiveShadow = true;
  return m;
}

function rocks() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), group = new THREE.Group();
  const spots = [[-13.5, -7.4, 1.5], [-15.6, -8.6, 2.1], [-12.1, -9.0, 0.9], [-17.5, -7.2, 1.3], [-14.4, -11.0, 1.1], [15.8, -7.6, 1.2], [17.6, -8.8, 1.7], [-11.3, -6.6, 0.45], [14.2, -6.9, 0.5]];
  spots.forEach(([x, z, s], n) => {
    const g = new THREE.IcosahedronGeometry(1, 24), p = g.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      let a = p.getX(i), b = p.getY(i), c = p.getZ(i);
      const q = n * 13.7, ridge = 1 - Math.abs(noise3(a * 1.7 + q, b * 2.4, c * 1.7)), crack = 1 - smoothstep(0.0, 0.09, Math.abs(noise3(a * 2.6, b * 1.6 + q, c * 2.6)));
      const k = 0.72 + 0.34 * ridge + 0.10 * noise3(a * 5, b * 7 + q, c * 5) + 0.035 * noise3(a * 14, b * 19, c * 14 + q) - 0.07 * crack;
      a *= k * 1.25; b *= k * 0.78; c *= k; p.setXYZ(i, a, b, c);
      const t = 0.5 + 0.5 * noise3(a * 3, b * 6, c * 3 + q), wy = b * s, dark = smoothstep(0.42, 0.05, wy), v = (0.75 + 0.35 * ridge) * (1 - 0.45 * crack);
      col[i * 3] = (0.30 + 0.10 * t) * v * (1 - 0.68 * dark); col[i * 3 + 1] = (0.255 + 0.085 * t) * v * (1 - 0.60 * dark); col[i * 3 + 2] = (0.205 + 0.07 * t) * v * (1 - 0.66 * dark);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.position.set(x, 0.02, z); m.scale.setScalar(s); m.rotation.y = n * 1.9; m.castShadow = m.receiveShadow = true; group.add(m);
  });
  return group;
}

function grass(time, count) {
  const blade = new THREE.PlaneGeometry(1, 1, 1, 5); blade.translate(0, 0.5, 0);
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * 0.024 * (1 - p.getY(i) ** 1.6));
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vH;')
      .replace('#include <begin_vertex>', `vec3 transformed = position; vH = position.y; float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.9;
        float lean = 0.34 + 0.12 * sin(uTime * 1.7 + ph) + 0.05 * sin(uTime * 4.1 + ph * 3.0); transformed.z += lean * position.y * position.y; transformed.y -= 0.18 * lean * position.y * position.y;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <map_fragment>', 'diffuseColor.rgb = mix(vec3(0.16, 0.19, 0.055), vec3(0.50, 0.47, 0.20), vH) * mix(0.55, 1.0, vH);');
  };
  const mesh = new THREE.InstancedMesh(blade, mat, count), r = rng(21), o = new THREE.Object3D();
  let placed = 0;
  for (let guard = 0; placed < count && guard < count * 6; guard++) {
    const cx = (r() - 0.5) * 95, cz = 11.5 + r() * r() * 34, zp = cz;
    if (fbm2(cx * 0.16 + 5, cz * 0.16, 3) + smoothstep(11, 20, cz) * 0.35 < 0.17) continue;
    const n = 7 + Math.floor(r() * 9);
    for (let k = 0; k < n && placed < count; k++) {
      const x = cx + (r() - 0.5) * 0.5, z = zp + bend(cx) + (r() - 0.5) * 0.5, h = 0.5 + r() * 0.75;
      o.position.set(x, outerHeight(x, z) - 0.04, z); o.rotation.set((r() - 0.5) * 0.35, r() * 6.28, (r() - 0.5) * 0.35); o.scale.set(1 + r() * 0.6, h, h); o.updateMatrix(); mesh.setMatrixAt(placed++, o.matrix);
    }
  }
  mesh.count = placed; mesh.frustumCulled = false;
  return mesh;
}

function umbrella() {
  const g = new THREE.Group(), N = 10, R = 1.55, pos = [], col = [], idx = [], red = new THREE.Color('#d8362c'), white = new THREE.Color('#f6f1e4');
  for (let s = 0; s < N; s++) for (let j = 0; j <= 10; j++) for (let i = 0; i <= 8; i++) {
    const u = i / 8, v = j / 10, a = ((s + u) / N) * Math.PI * 2, sag = Math.sin(u * Math.PI) * v * v, r = R * v * (1 - 0.055 * sag);
    pos.push(Math.cos(a) * r, 0.62 * (1 - v ** 2.1) - 0.075 * sag, Math.sin(a) * r); const c = s % 2 ? red : white; col.push(c.r, c.g, c.b);
    if (i < 8 && j < 10) { const k = s * 99 + j * 9 + i; idx.push(k, k + 1, k + 9, k + 1, k + 10, k + 9); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const canopy = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 })); canopy.position.y = 2.25;
  const steel = new THREE.MeshStandardMaterial({ color: '#e8e4da', roughness: 0.35, metalness: 0.2 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 3.2, 14), steel); pole.position.y = 1.4;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), plastic('#d8362c')); knob.position.y = 2.93;
  g.add(canopy, pole, knob); g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
  return g;
}

function towel(x0, z0, rot) {
  const g = new THREE.PlaneGeometry(1.3, 2.5, 30, 56); g.rotateX(-Math.PI / 2); g.rotateY(rot);
  const p = g.attributes.position, uv = g.attributes.uv, col = [], c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + x0, z = p.getZ(i) + z0; p.setXYZ(i, x, outerHeight(x, z) + 0.022 + 0.012 * noise3(x * 3, 1, z * 3), z);
    const v = uv.getY(i), s = Math.floor(v * 14); c.set(s % 4 === 0 ? '#f7f3e8' : s % 4 === 2 ? '#f2b233' : '#1c8fb5'); col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide })); m.receiveShadow = true;
  return m;
}

function beachBall() {
  const g = new THREE.SphereGeometry(0.34, 60, 36), p = g.attributes.position, col = [], c = new THREE.Color(), tones = ['#e0352b', '#f7f3e8', '#1f7fd1', '#f7f3e8', '#f6b60d', '#f7f3e8'];
  for (let i = 0; i < p.count; i++) { const a = (Math.atan2(p.getZ(i), p.getX(i)) / (Math.PI * 2) + 1.0001) % 1; c.set(Math.abs(p.getY(i)) > 0.325 ? '#f7f3e8' : tones[Math.floor(a * 6)]); col.push(c.r, c.g, c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, plastic('#ffffff', { vertexColors: true, side: THREE.FrontSide, roughness: 0.28 })); m.castShadow = m.receiveShadow = true; m.rotation.set(0.7, 0.3, 0.5);
  return m;
}

function sailboat(color) {
  const g = new THREE.Group(), white = new THREE.MeshStandardMaterial({ color: '#f8f6f0', roughness: 0.7, side: THREE.DoubleSide }), hullM = new THREE.MeshStandardMaterial({ color, roughness: 0.4, side: THREE.DoubleSide });
  const hull = new THREE.CylinderGeometry(1.0, 0.62, 1.1, 24, 1); hull.scale(3.4, 1, 1); g.add(new THREE.Mesh(hull, hullM));
  const sail = (pts) => { const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); return new THREE.Mesh(new THREE.ShapeGeometry(s), white); };
  g.add(sail([[0.15, 1.1], [0.15, 9.2], [-3.1, 1.5]]), sail([[0.45, 8.0], [3.2, 0.9], [0.45, 1.4]]));
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 9.6), hullM); mast.position.set(0.3, 4.8, 0); g.add(mast);
  return g;
}

function gulls(time, n) {
  const pos = [], idx = [], w = [];
  const strip = (side) => { for (let i = 0; i <= 8; i++) { const t = i / 8, o = pos.length / 3; pos.push(side * t, 0, 0.13 * (1 - t) - 0.1 * t * t, side * t, 0, -0.14 * (1 - t * 0.75) - 0.16 * t * t); w.push(t, t); if (i < 8) idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } };
  strip(1); strip(-1);
  const body = new THREE.SphereGeometry(0.1, 10, 8); body.scale(0.85, 0.8, 3.2); const off = pos.length / 3; pos.push(...body.attributes.position.array); for (let i = 0; i < body.attributes.position.count; i++) w.push(0); idx.push(...Array.from(body.index.array, (v) => v + off));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('wing', new THREE.Float32BufferAttribute(w, 1)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: '#f1f1ee', roughness: 0.9, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute float wing; varying float vWing;')
      .replace('#include <begin_vertex>', `vec3 transformed = position; vWing = wing; float ph = instanceMatrix[3].x + uTime * 5.2, glide = smoothstep(-0.2, 0.5, sin(uTime * 0.37 + float(gl_InstanceID) * 2.1));
        float up = mix(0.16, 0.62 * sin(ph + float(gl_InstanceID)), glide); transformed.y += up * wing - 0.22 * wing * wing;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWing;').replace('#include <map_fragment>', 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05), smoothstep(0.84, 0.9, vWing));');
  };
  const mesh = new THREE.InstancedMesh(g, m, n); mesh.frustumCulled = false;
  const o = new THREE.Object3D(), r = rng(9), birds = Array.from({ length: n }, () => ({ R: 14 + r() * 26, h: 7 + r() * 9, a: r() * 6.28, v: 0.07 + r() * 0.06, cx: (r() - 0.5) * 24, cz: -24 - r() * 26, s: 0.62 + r() * 0.3 }));
  mesh.userData.update = (t) => {
    birds.forEach((b, i) => { const a = b.a + t * b.v; o.position.set(b.cx + Math.cos(a) * b.R, b.h + Math.sin(t * 0.3 + i) * 0.8, b.cz + Math.sin(a) * b.R); o.rotation.set(0, -a, 0.28, 'YXZ'); o.scale.setScalar(b.s); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    mesh.instanceMatrix.needsUpdate = true;
  };
  return mesh;
}

/** Kıyıya vurmuş küçük taş ve kabuklar. */
function scatter() {
  const group = new THREE.Group(), r = rng(33), o = new THREE.Object3D(), tones = ['#9a8f83', '#c8b9a3', '#75706d', '#e6dccb', '#a77f63', '#5f5a58'];
  for (let k = 0; k < 4; k++) {
    const n = 90, m = new THREE.InstancedMesh(pebbleGeometry(k * 5.1 + 2), new THREE.MeshPhysicalMaterial({ roughness: 0.55, clearcoat: 0.15 }), n), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      let x = (r() - 0.5) * 44; const z = i % 3 ? -1.2 + (r() + r() - 1) * 1.1 : -3 + r() * 13;
      if (Math.abs(x) < HALF) x = Math.sign(x || 1) * (HALF + 0.05 + r() * 7);
      const zz = z + bend(x), s = 0.18 + r() ** 3 * 0.95;
      o.position.set(x, outerHeight(x, zz) + 0.012 * s, zz); o.rotation.set(r() * 0.5, r() * 6.28, r() * 0.5); o.scale.setScalar(s); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(tones[Math.floor(r() * 6)]).multiplyScalar(0.7 + r() * 0.4));
    }
    m.frustumCulled = false; m.receiveShadow = true; group.add(m);
  }
  return group;
}

export function buildScenery(shared, sky, quality) {
  const group = new THREE.Group(), time = shared.uTime;
  const land = outerLand(shared, quality), birds = gulls(time, 6);
  group.add(skyDome(sky, shared), land, rocks(), grass(time, quality.grass), scatter(), birds);
  const at = (o, x, z, y = 0) => { o.position.set(x, outerHeight(x, z) + y, z); group.add(o); return o; };
  const u = at(umbrella(), -10.1, 1.2); u.rotation.set(0.10, 0.4, 0.16);
  group.add(towel(-10.4, 3.0, 0.35));
  at(beachBall(), -8.75, 2.4, 0.32);
  const b = at(makeBucket('#1f7fd1'), -9.0, 0.35, 0.21); b.rotation.set(1.45, 0.5, 0.2);
  const s = at(makeShovel(), 9.1, 1.1, 0.03); s.rotation.set(-1.5, 0, 0.7);
  for (const [id, x, z, r] of [['istiridye', 8.5, -1.6, 1], ['denizyildizi', -8.6, -1.7, 2], ['salyangoz', 9.6, -0.6, 4], ['yosun', -9.3, -2.3, 0]]) { const d = at(makeDeco(id, 0.3, time), x, z, 0.01); d.rotation.y = r; if (id === 'yosun') d.scale.set(1.5, 0.35, 1.5); }
  const boats = [sailboat('#1c5f9e'), sailboat('#b5322a')];
  boats[0].position.set(-52, 0.35, -150); boats[1].position.set(66, 0.35, -215); boats[1].rotation.y = 0.5; boats[0].rotation.y = -0.4;
  group.add(...boats);
  return {
    group,
    update(t) { birds.userData.update(t); boats.forEach((o, i) => { o.rotation.z = 0.05 * Math.sin(t * 0.7 + i * 2); o.position.y = 0.35 + 0.12 * Math.sin(t * 0.9 + i); }); },
  };
}
