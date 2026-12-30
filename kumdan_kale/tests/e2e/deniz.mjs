// Uçtan uca test: "Gerçek deniz" ayarı, aşınma, yıkılma ve kopan parçalar.
// Çalıştırma: önce `npm start`, sonra `node tests/e2e/deniz.mjs [adres]`. Playwright kurulu olmalıdır.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:8080';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const page = await context.newPage(), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_/.test(m.text())) errors.push(m.text()); });
const boot = async (query) => {
  await page.goto(`${base}/index.html?kalite=akici&sabit${query}`);
  await page.waitForFunction(() => !document.getElementById('arayuz').hidden, null, { timeout: 90000 });
  await page.evaluate(() => {
    const a = window.kumdanKale, c = a.castle; a.renderer.setAnimationLoop(null); a.pipeline.render = () => {}; document.getElementById('yukleme')?.remove();
    a.run = (s, dt = 1 / 20) => { for (let t = 0; t < s; t += dt) a.step(dt); };
    a.put = (type, x, z, on) => { const m = c.add({ kind: 'mold', type, x, z, y: c.rest(type, x, z), n: 0, scale: 1, ...(on && { on: on.id }) }); if (!on) c.seat(m); return m; };
  });
};
const state = () => page.evaluate(() => window.kumdanKale.castle.snapshot());
const check = (name, ok, info = '') => { assert.ok(ok, `${name} ${info}`); console.log('✓', name); };

try {
  await boot('&bos');
  check('"Gerçek deniz" başlangıçta kapalıdır', !(await page.evaluate(() => window.kumdanKale.field.erosion)));
  await page.evaluate(() => { const a = window.kumdanKale, k = a.put('kova', -1.1, -3.7); a.put('kubbe', -1.1, -3.7, k); a.history.rebase(); a.run(40); });
  let o = await state();
  check('kapalıyken dalgadaki kule olduğu gibi kalır', o.length === 2 && o.every((q) => q.ops.length === 0), JSON.stringify(o));

  await page.locator('#menu').tap(); await page.locator('#deniz').tap();
  check('menüden açılır', (await page.locator('#deniz').getAttribute('aria-checked')) === 'true' && (await page.evaluate(() => window.kumdanKale.field.erosion)));
  await page.evaluate(() => { document.querySelector('dialog[open]')?.close(); window.kumdanKale.run(35); }); o = await state();
  check('açıkken dalga kulenin dibini oyar', o[0].ops.length > 2 && o[0].ops.every((p) => p[4] === 0), String(o[0].ops.length));

  // Beklemeyi kısaltmak için tabanı eşiğe yakın yere kadar oy, son darbeyi dalgaya bırak
  const fell = await page.evaluate(() => {
    const a = window.kumdanKale, c = a.castle, k = [...c.objects.values()][0], area = () => k.own.grid.slice(0.08).area / k.base.grid.slice(0.08).area;
    for (let n = 0; area() > 0.725 && n < 90; n++) { const t = Math.PI * 1.5 + ((n % 9) - 4) * 0.18, q = 0.62 - 0.05 * Math.floor(n / 9); c._op(k, [Math.cos(t) * q, 0.06, Math.sin(t) * q, 0.11, 0]); }
    k.rim = null; let t = 0; for (; t < 60 && c.objects.size; t += 0.05) a.step(0.05); return { t, left: c.objects.size, steps: a.history.undoList.length };
  });
  check('tabanı tükenen kule üstündekiyle birlikte yıkılır', fell.left === 0 && fell.steps === 1, JSON.stringify(fell));
  await page.evaluate(() => window.kumdanKale.undo()); o = await state();
  check('yıkılma geri alınabilir', o.length === 2 && o[1].on === o[0].id, JSON.stringify(o.map((q) => q.type)));

  await page.evaluate(() => window.kumdanKale.reset());
  const cut = await page.evaluate(() => {
    const a = window.kumdanKale, c = a.castle, k = a.put('uzun', 0, 0.5), top = a.put('kubbe', 0, 0.5, k), y0 = top.y; a.history.rebase(); a.history.begin();
    for (let t = 0; t < 6.3; t += 0.25) for (const q of [0.55, 0.4, 0.25, 0.1]) c.sculpt(k, k.x + Math.cos(t) * q, k.y + 0.6, k.z + Math.sin(t) * q, 0.1, false);
    a.game._finishSculpt(); a.history.close(); a.run(1.5); return { drop: y0 - top.y, last: k.ops.at(-1)[4] };
  });
  check('tamamen kesilen kulenin üstü düşer, üzerindeki aşağı iner', cut.last === 2 && cut.drop > 0.5, JSON.stringify(cut));

  const before = JSON.stringify(await state()); await page.evaluate(() => window.kumdanKale.save()); await boot('');
  check('kesilmiş yapı kayıttan aynen döner', JSON.stringify(await state()) === before, before.slice(0, 200));
  check('ayar hatırlanır', await page.evaluate(() => window.kumdanKale.field.erosion));
  assert.deepEqual(errors, []); console.log('✓ sayfa hatası yok');
} finally { if (errors.length) console.log('Sayfa hataları:', errors.slice(0, 5)); await browser.close(); }
