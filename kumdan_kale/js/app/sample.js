// İlk açılışta kurulan örnek kale: kuleler, surlar, kapı, köprü ve denizden gelen hendek.
export async function buildSample({ field, castle, store }) {
  const walls = { on: 4, side: 5, half: 2 };
  await Promise.all([...new Set(Object.values(walls))].map((n) => store.load('sur', n)));
  const cx = -0.2, cz = 0.9, W = 1.15, D = 1.05;
  const stroke = (points, r, depth) => {
    for (let k = 1; k < points.length; k++) {
      const [ax, az] = points[k - 1], [bx, bz] = points[k], m = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.07);
      for (let i = 0; i <= m; i++) field.dig(ax + ((bx - ax) * i) / m, az + ((bz - az) * i) / m, r, depth);
    }
  };
  field.flatten(cx, cz, 2.7, 0.23, 0.85);
  // Hendek halkası ve denize açılan kanal
  const ring = Array.from({ length: 41 }, (_, i) => { const a = (i / 40) * Math.PI * 2; return [cx + Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.7 * 2.0, cz + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.7 * 1.92]; });
  for (let k = 0; k < 2; k++) { stroke(ring, 0.27, 0.062); stroke([[1.5, -0.4], [1.75, -1.6], [1.3, -2.9], [1.5, -4.4], [1.5, -5.4]], 0.29, 0.075); }
  for (let i = 0; i < 400 && field.active; i++) field.relax(3);

  const mold = (type, x, z, o = {}) => { const n = o.n || 0, y = castle.rest(type, x, z, { n: n || 3, scale: 1, ...o }), m = castle.add({ kind: 'mold', type, x, z, y, n, scale: 1, ...o }); if (!o.on) castle.seat(m); return m; };
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => mold('kova', cx + a * W, cz + b * D, { scale: 0.86, rot: a * b * 0.4 }));
  mold('kapi', cx, cz + D, { scale: 0.86 });
  mold('sur', cx, cz - D, { n: walls.side, scale: 0.98, ground: true });
  for (const s of [-1, 1]) mold('sur', cx + s * W, cz, { n: walls.on, scale: 0.98, rot: Math.PI / 2, ground: true });
  const keep = mold('kare', cx, cz - 0.1, { scale: 1.12 }), up = mold('uzun', cx, cz - 0.1, { on: keep.id, scale: 0.92 });
  const roof = mold('koni', cx, cz - 0.1, { on: up.id, scale: 0.62 });
  const caps = [mold('koni', corners[0].x, corners[0].z, { on: corners[0].id, scale: 0.72 }), mold('kubbe', corners[1].x, corners[1].z, { on: corners[1].id, scale: 0.78 }), mold('koni', corners[2].x, corners[2].z, { on: corners[2].id, scale: 0.72 }), mold('kubbe', corners[3].x, corners[3].z, { on: corners[3].id, scale: 0.78 })];
  mold('kopru', cx, cz + 1.92, { rot: Math.PI / 2, scale: 0.78 });
  mold('yildiz', -3.4, 1.9, { scale: 0.9, rot: 0.3 }); mold('kaplumbaga', 3.0, 1.75, { scale: 0.85, rot: -0.7 });

  const deco = (type, x, z, o = {}) => castle.add({ kind: 'deco', type, x, z, y: field.topAt(x, z), seed: 0.5, ...o });
  const tip = (m, type, seed) => deco(type, m.x, m.z, { y: m.y + 0.96 * m.scale, on: m.id, scale: 0.72, seed, rot: -0.35 });
  tip(roof, 'bayrak', 0); tip(caps[0], 'flama', 0.05); tip(caps[2], 'flama', 0.25);
  deco('istiridye', cx + 0.62, cz + D + 0.62, { rot: 0.4 }); deco('istiridye', cx - 0.62, cz + D + 0.62, { rot: -0.3 });
  deco('salyangoz', 2.75, 0.4, { rot: 1.1 }); deco('denizyildizi', -2.8, 3.0, { rot: 0.5 }); deco('cakil', 2.6, 2.75, { seed: 0.1 }); deco('cakil', 2.78, 2.9, { seed: 0.6 }); deco('yosun', -2.65, 0.1);
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const [x, z, k] of [[-3.1, -0.3, 110], [-3.5, 0.15, 60]]) for (let i = 0; i < k; i++) { const q = 0.17 * (1 - i / k); castle.addDrip(x + (rnd() - 0.5) * q * 2, z + (rnd() - 0.5) * q * 2, 0.035 + 0.032 * rnd()); }
}
