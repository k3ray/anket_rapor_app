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
