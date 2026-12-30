import test from 'node:test';
import assert from 'node:assert/strict';
import { MOLDS, buildMold } from '../js/core/molds.js';

/** Kapalı ağda her yönlü kenarın tam bir ters eşi bulunur; imzalı hacim pozitiftir. */
function inspect({ position: p, index }) {
  const edges = new Map();
  let volume = 0;
  for (let i = 0; i < index.length; i += 3) {
    const t = [index[i], index[i + 1], index[i + 2]];
    for (let k = 0; k < 3; k++) {
      const key = t[k] * 2 ** 22 + t[(k + 1) % 3];
      edges.set(key, (edges.get(key) || 0) + 1);
    }
    const [a, b, c] = t.map((v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]);
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  let open = 0;
  for (const [key, n] of edges) {
    const a = Math.floor(key / 2 ** 22), b = key % 2 ** 22;
    if ((edges.get(b * 2 ** 22 + a) || 0) !== n) open++;
  }
  return { open, volume };
}

for (const m of MOLDS) {
  test(`${m.id}: kapalı, dışa dönük ve ızgara sınırına değmeyen ağ`, () => {
    const { grid, mesh, columns } = buildMold(m.id, 1 / 48);
    const { open, volume } = inspect(mesh);
    assert.equal(open, 0, 'açık kenar var');
    assert.ok(volume > 0.02, `hacim ${volume}`);
    assert.ok(columns.top.some((v) => v > 0.1));
    // Yan yüzler sınıra dayanmamalı (kalıp kesilmiş görünür)
    const max = [grid.ox + (grid.nx - 1) * grid.h, 0, grid.oz + (grid.nz - 1) * grid.h];
    for (let i = 0; i < mesh.position.length; i += 3) {
      assert.ok(mesh.position[i] > grid.ox + grid.h * 0.6 && mesh.position[i] < max[0] - grid.h * 0.6, 'x sınırı');
      assert.ok(mesh.position[i + 2] > grid.oz + grid.h * 0.6 && mesh.position[i + 2] < max[2] - grid.h * 0.6, 'z sınırı');
    }
  });
}

test('kapı ve köprünün altı açık kalır (su geçebilir)', () => {
  for (const id of ['kapi', 'kopru']) {
    const { grid, columns } = buildMold(id, 1 / 48);
    const c = Math.round(-grid.oz / grid.h) * grid.nx + Math.round(-grid.ox / grid.h);
    assert.equal(columns.flow[c], -100, id);
    assert.ok(columns.top[c] > 0.3, id);
  }
});

test('oyma ve kum ekleme hacmi değiştirir, ağ kapalı kalır', () => {
  const { grid } = buildMold('kova', 1 / 48);
  const v0 = inspect(grid.mesh()).volume;
  const carved = grid.clone(); carved.sculpt(0.42, 0.5, 0, 0.16, false);
  const added = grid.grown(0.3); added.sculpt(0.5, 0.5, 0, 0.2, true);
  const a = inspect(carved.mesh()), b = inspect(added.mesh()), same = inspect(grid.grown(0.3).mesh());
  assert.ok(a.volume < v0 - 0.003 && a.open === 0);
  assert.ok(b.volume > v0 + 0.005 && b.open === 0);
  assert.ok(Math.abs(same.volume - v0) < 1e-3, 'büyütülen ızgara biçimi bozdu');
});

test('ışın kulenin ön yüzüne çarpar', () => {
  const { grid } = buildMold('kova', 1 / 48);
  const t = grid.raycast(0.1, 0.62, 3, 0, 0, -1);
  assert.ok(t > 2.4 && t < 2.8, String(t));
  assert.equal(grid.raycast(3, 0.6, 3, 0, 0, -1), -1);
});

test('zemine kadar oyulan tünel suya açılır, yüksek pencere açılmaz', () => {
  const flow = (y) => {
    const grid = buildMold('kova', 1 / 48).grid.clone();
    for (let x = -0.6; x <= 0.6; x += 0.06) grid.sculpt(x, y, 0, 0.14, false);
    return grid.columns().flow[Math.round(-grid.oz / grid.h) * grid.nx + Math.round(-grid.ox / grid.h)];
  };
  assert.equal(flow(0.08), -100);
  assert.ok(flow(0.5) > 0.3 && flow(0.5) < 0.42, String(flow(0.5)));
});
