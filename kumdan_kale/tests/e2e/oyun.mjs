// Uçtan uca test: telefon boyutunda gerçek dokunma olaylarıyla oynar.
// Çalıştırma: önce `npm start`, sonra `node tests/e2e/oyun.mjs [adres]`. Playwright kurulu olmalıdır.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:8080';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const page = await context.newPage(), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_/.test(m.text())) errors.push(m.text()); });
const cdp = await context.newCDPSession(page);

const boot = async (query) => {
  await page.goto(`${base}/index.html?kalite=akici&sabit${query}`);
  await page.waitForFunction(() => !document.getElementById('arayuz').hidden, null, { timeout: 90000 });
  // Yazılım tabanlı GPU yavaştır: çizimi seyrelt, oyunu elle ilerlet
  await page.evaluate(() => { const a = window.kumdanKale; a.renderer.setAnimationLoop(null); a.pipeline.render = () => {}; document.getElementById('yukleme')?.remove(); a.run = (s, dt = 1 / 30) => { for (let t = 0; t < s; t += dt) a.step(dt); }; });
};
const run = (s) => page.evaluate((t) => window.kumdanKale.run(t), s);
const state = () => page.evaluate(() => window.kumdanKale.castle.snapshot());
/** Dünya noktasının ekrandaki yeri. */
const at = (x, z, dy = 0) => page.evaluate(([px, pz, h]) => {
  const a = window.kumdanKale; a.step(1 / 60); const v = a.sun.position.clone().set(px, a.field.topAt(px, pz) + h, pz).project(a.orbit.camera), c = a.renderer.domElement;
  return { x: ((v.x + 1) / 2) * c.clientWidth, y: ((1 - v.y) / 2) * c.clientHeight };
}, [x, z, dy]);
const touch = (type, ...p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map((q, id) => ({ ...q, id })) });
const tap = async (p) => { await touch('touchStart', p); await page.waitForTimeout(130); await run(0.1); await touch('touchEnd'); await run(0.1); };
const drag = async (points, hold = 0.1) => { await touch('touchStart', points[0]); await page.waitForTimeout(130); await run(0.07); for (const p of points.slice(1)) { await touch('touchMove', p); await run(hold); } await touch('touchEnd'); await run(0.1); };
const tool = (name) => page.locator(`#araclar button[aria-label="${name}"]`).tap();
const check = (name, ok, info = '') => { assert.ok(ok, `${name} ${info}`); console.log('✓', name); };

try {
  await boot('&bos');
  await tap(await at(0, 0.8)); await run(1.2);
  let o = await state();
  check('dokununca kova kule yerleşir', o.length === 1 && o[0].type === 'kova' && Math.hypot(o[0].x, o[0].z - 0.8) < 0.15, JSON.stringify(o));

  await page.locator('.raf button', { hasText: 'Sivri çatı' }).tap();
  await tap(await at(0, 0.8, -0.05)); await run(1.2); o = await state();
  check('ikinci kalıp kulenin üstüne ortalanır', o.length === 2 && o[1].on === o[0].id && o[1].x === o[0].x && o[1].y > o[0].y + 0.75 && o[1].y < o[0].y + 0.95, JSON.stringify(o[1]));

  await page.locator('.raf button', { hasText: 'Kova kule' }).tap();
  await tap(await at(1.9, 0.8)); await run(1.2);
  await page.locator('.raf button', { hasText: 'Sur' }).tap();
  await page.evaluate(() => Promise.all(Array.from({ length: 9 }, (_, i) => window.kumdanKale.store.load('sur', i + 1))));
  await drag([await at(0.35, 0.8, -0.8), await at(1, 0.8), await at(1.75, 0.8, -0.5)]); await run(1.2); o = await state();
  check('sur iki kule arasına uzar', o.length === 4 && o[3].type === 'sur' && o[3].n >= 6 && Math.abs(o[3].z - 0.8) < 0.05, JSON.stringify(o[3]));

  const view = () => page.evaluate(() => ({ ...window.kumdanKale.orbit.goal })), v0 = await view();
  await touch('touchStart', { x: 150, y: 350 }, { x: 240, y: 350 });
  for (let k = 1; k <= 6; k++) await touch('touchMove', { x: 150 - 8 * k, y: 350 + 3 * k }, { x: 240 + 8 * k, y: 350 + 3 * k });
  await touch('touchEnd'); await run(0.3); const v1 = await view();
  check('iki parmak yakınlaştırır, kalıp koymaz', v1.r < v0.r * 0.7 && (await state()).length === 4, JSON.stringify([v0, v1]));
  await page.evaluate((v) => { const a = window.kumdanKale; Object.assign(a.orbit.goal, v); Object.assign(a.orbit.now, v); }, { ...v0, el: 0.7, x: -0.9, z: -1.2 });

  await tool('Kaz');
  const depth = () => page.evaluate(() => { const f = window.kumdanKale.field; return f.depth[f.index(-1.3, 0.1)]; });
  check('kazmadan önce kum kuru', (await depth()) < 0.004);
  const path = []; for (let z = -4.8; z <= 0.7; z += 0.5) path.push([-1.3, z]);
  for (let pass = 0; pass < 3; pass++) { const pts = []; for (const [x, z] of path) pts.push(await at(x, z)); await drag(pts, 0.14); }
  await page.evaluate(() => { const f = window.kumdanKale.field; for (let i = 0; i < 60 * 25; i++) f.stepWater(1 / 60); });
  const line = await page.evaluate(() => { const f = window.kumdanKale.field, o = []; for (let z = -5; z <= 1; z += 0.5) o.push([z, +f.ground[f.index(-1.3, z)].toFixed(2), +f.depth[f.index(-1.3, z)].toFixed(3)]); return o; });
  check('denizden kazılan kanala su dolar', (await depth()) > 0.03, `z/kum/derinlik: ${JSON.stringify(line)}`);

  const before = (await state())[0];
  await page.locator('#tepsi input').evaluate((i) => { i.value = 0.4; i.dispatchEvent(new Event('input')); });
  await page.evaluate(() => { const a = window.kumdanKale; Object.assign(a.orbit.goal, { x: 0, z: 0.9, r: 5, az: 0, el: 0.3 }); Object.assign(a.orbit.now, a.orbit.goal); });
  await drag([await at(0, 0.8 + 0.44, 0.45), await at(0.02, 0.8 + 0.44, 0.47)], 0.5); o = await state();
  check('kürekle kuleye pencere oyulur', o[0].ops.length > before.ops.length, JSON.stringify(o[0]));

  await tool('Damlat'); await drag([await at(-0.9, 2), await at(-0.9, 2.02)], 0.8); await page.waitForTimeout(300); await run(0.2);
  check('damlatılan kum birikir', (await page.evaluate(() => window.kumdanKale.castle.drips.length)) > 8);

  await tool('Süsle'); await tap(await at(0.8, 2)); o = await state();
  check('bayrak dikilir', o.at(-1).type === 'bayrak', JSON.stringify(o.at(-1)));

  await tool('Düzenle');
  await page.evaluate(() => { const a = window.kumdanKale; Object.assign(a.orbit.goal, { x: 1.7, z: 1.2, r: 6 }); Object.assign(a.orbit.now, a.orbit.goal); });
  const p = await at(1.9, 0.8, -0.3); await drag([p, { x: p.x, y: p.y + 14 }, await at(1.9, 2.1)], 0.15); o = await state();
  check('kule sürüklenerek taşınır', o[2].z > 1.5, JSON.stringify(o[2]));
  await page.locator('#tepsi button', { hasText: 'Yık' }).tap(); await run(0.5);
  check('seçilen kule yıkılır', !(await state()).some((q) => q.id === o[2].id));
  await page.locator('#geri').tap(); check('geri al yıkılanı getirir', (await state()).some((q) => q.id === o[2].id));
  await page.locator('#yinele').tap(); check('yinele tekrar yıkar', !(await state()).some((q) => q.id === o[2].id));

  await page.evaluate(() => { delete window.kumdanKale.pipeline.render; });
  await page.locator('#foto').tap(); await page.waitForSelector('#foto-kutu[open]', { timeout: 60000 });
  const photo = await page.evaluate(async () => {
    const img = document.getElementById('foto-resim'); await img.decode(); const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 32, 32);
    const d = x.getImageData(0, 0, 32, 32).data; let low = 255, high = 0; for (let i = 0; i < d.length; i += 4) { low = Math.min(low, d[i]); high = Math.max(high, d[i]); } return { w: img.naturalWidth, h: img.naturalHeight, low, high };
  });
  check('fotoğraf boş değildir', photo.h === 1920 && photo.high - photo.low > 60, JSON.stringify(photo));
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('#foto-kaydet').tap()]);
  check('fotoğraf dosyaya kaydedilir', /^kumdan-kale-\d+\.png$/.test(file.suggestedFilename()), file.suggestedFilename());
  if (process.env.FOTO) await file.saveAs(process.env.FOTO);
  await page.locator('#foto-kutu [data-kapat]').tap(); await page.evaluate(() => { window.kumdanKale.pipeline.render = () => {}; });

  const count = (await state()).length, ok = await page.evaluate(() => window.kumdanKale.save());
  await boot(''); check('kumsal kaydedilip geri yüklenir', ok && (await state()).length === count, String((await state()).length));
  await Promise.all([page.waitForURL((u) => !u.searchParams.has('kalite')), page.evaluate(() => { window.kumdanKale.setQuality('dengeli'); })]);
  await page.waitForFunction(() => !document.getElementById('arayuz').hidden, null, { timeout: 90000 });
  await page.evaluate(() => { const a = window.kumdanKale; a.renderer.setAnimationLoop(null); a.pipeline.render = () => {}; document.getElementById('yukleme')?.remove(); });
  check('kalite değişince kumsal korunur', (await state()).length === count && (await page.evaluate(() => window.kumdanKale.quality.name)) === 'dengeli', String((await state()).length));
  await page.locator('#menu').tap(); await page.locator('#yeni').tap(); await page.locator('#onay-evet').tap();
  check('yeni kumsal her şeyi temizler', (await state()).length === 0);
  assert.deepEqual(errors, []); console.log('✓ sayfa hatası yok');
} finally { if (errors.length) console.log('Sayfa hataları:', errors.slice(0, 5)); await browser.close(); }
