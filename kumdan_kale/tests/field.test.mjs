import test from 'node:test';
import assert from 'node:assert/strict';
import { SandField } from '../js/core/field.js';

const run = (f, seconds) => { for (let i = 0; i < seconds * 60; i++) { f.relax(2); f.stepWater(1 / 60); } };

test('dalgalar kıyıya çıkıp geri çekilir, su değerleri sonlu kalır', () => {
  const f = new SandField(192);
  let max = -9, min = 9;
  for (let i = 0; i < 60 * 25; i++) {
    f.stepWater(1 / 60);
    if (i < 600) continue;
    let z = f.n - 1; const x = f.n >> 1;
    while (z > 0 && f.depth[z * f.n + x] < 0.004) z--;
    max = Math.max(max, f.pos(z)); min = Math.min(min, f.pos(z));
  }
  assert.ok(f.depth.every(Number.isFinite));
  assert.ok(max - min > 0.5, `kıyı çizgisi hareketi yetersiz: ${min} .. ${max}`);
  assert.ok(max < 0, `dalga kale alanını basıyor: ${max}`);
});

test('denizden kazılan kanal suyu kalenin çevresine getirir', () => {
  const f = new SandField(192);
  const x = 0, target = 1.5;
  assert.equal(f.waterAt(x, target) > -1, false);
  for (let z = -5; z <= target; z += 0.12) for (let k = 0; k < 6; k++) f.dig(x, z, 0.34, 0.12);
  run(f, 25);
  assert.ok(f.depth[f.index(x, target)] > 0.04, `kanalda su yok: ${f.depth[f.index(x, target)]}`);
  assert.ok(f.depth[f.index(3, target)] < 0.004, 'kazılmamış kum kuru kalmalı');
});

test('kalıp sütunu suyu durdurur ve altı kazılamaz', () => {
  const f = new SandField(128), i = f.index(0, 0), before = f.ground[i];
  f.moldFlow[i] = before + 1; f.updateSolid();
  f.dig(0, 0, 0.4, 0.2);
  assert.equal(f.ground[i], before);
});

test('dökülen kum koni yapar, hacim korunur', () => {
  const f = new SandField(192), sum = () => f.ground.reduce((a, b) => a + b, 0);
  for (let k = 0; k < 60; k++) f.pour(0, 3, 0.3, 0.03);
  const before = sum(), peak0 = f.sample(f.ground, 0, 3);
  for (let k = 0; k < 500 && f.active; k++) f.relax(4);
  assert.ok(Math.abs(sum() - before) < 0.05);
  assert.ok(f.sample(f.ground, 0, 3) < peak0 - 0.2, 'tepe alçalmadı');
});

test('alan kenarı değişmez, dış arazi dikişi bozulmaz', () => {
  const f = new SandField(128), before = f.ground.slice();
  f.dig(7.9, 7.9, 0.8, 0.5); f.pour(-7.9, 2, 0.8, 0.5);
  for (let z = 0; z < f.n; z++) assert.equal(f.ground[z * f.n], before[z * f.n]);
});

/** Kuru ve ıslak yığının oturduktan sonraki en dik eğimi. */
function heapSlope(prepare) {
  const f = new SandField(192);
  for (let k = 0; k < 40; k++) f.pour(0, 3.5, 0.3, 0.02);
  prepare(f);
  for (let k = 0; k < 600 && f.active; k++) f.relax(4);
  const row = f.cell(3.5) * f.n; let steep = 0;
  for (let x = f.cell(-1); x < f.cell(1); x++) steep = Math.max(steep, Math.abs(f.ground[row + x + 1] - f.ground[row + x]) / f.dx);
  return steep;
}

test('ıslanan kum kuru kumdan dik durur', () => {
  const dry = heapSlope(() => {}), damp = heapSlope((f) => { for (let i = 0; i < f.moist.length; i++) f.moist[i] = 0.5; });
  assert.ok(dry < 0.8, `kuru yığın fazla dik: ${dry}`);
  assert.ok(damp > dry * 1.4, `nemli yığın tutunmuyor: ${damp} / ${dry}`);
});

test('kazılan çukurun dibi nemlidir, dökülen kum kurudur, ıslak kum zamanla kurur', () => {
  const f = new SandField(192), i = f.index(0, 4), j = f.index(3, 4);
  for (let k = 0; k < 10; k++) f.dig(0, 4, 0.3, 0.05);
  assert.ok(f.moist[i] > 0.4, String(f.moist[i]));
  f.addWater(3, 4, 0.3, 0.004); run(f, 3);
  const wet = f.moist[j]; assert.ok(wet > 0.6, String(wet));
  run(f, 40); assert.ok(f.moist[j] < wet - 0.3, `kurumadı: ${f.moist[j]}`);
  f.pour(3, 4, 0.3, 0.1); assert.ok(f.moist[j] < 0.5);
});

/** Kıyıda dalgaların ulaştığı bir kum tepesi. */
function mound(erosion, seconds) {
  const f = new SandField(160); f.erosion = erosion;
  for (let k = 0; k < 8; k++) f.pour(0, -3.7, 0.45, 0.05);
  for (let k = 0; k < 400 && f.active; k++) f.relax(4);
  const volume = () => { let v = 0; for (let z = f.cell(-4.6); z < f.cell(-2.8); z++) for (let x = f.cell(-0.9); x < f.cell(0.9); x++) { const i = z * f.n + x; v += Math.max(0, f.ground[i] - f.base[i]); } return v * f.dx * f.dx; };
  const start = volume(); run(f, seconds);
  return { f, left: volume() / start };
}

test('aşınma kapalıyken dalgalar kumu değiştirmez, açıkken kıyıdaki tepeyi eritir', () => {
  const off = mound(false, 45), on = mound(true, 45);
  assert.ok(off.left > 0.97, `kapalıyken değişti: ${off.left}`);
  assert.ok(on.left < 0.8, `açıkken erimedi: ${on.left}`);
  assert.ok(on.f.ground.every(Number.isFinite));
});

test('aşınma doğal kumsalı bozmaz', () => {
  const f = new SandField(160); f.erosion = true; run(f, 60);
  let worst = 0; for (let i = 0; i < f.ground.length; i++) worst = Math.max(worst, Math.abs(f.ground[i] - f.base[i]));
  assert.ok(worst < 0.02, `kumsal ${worst} birim değişti`);
});
