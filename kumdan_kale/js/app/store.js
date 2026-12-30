// Kumsalı bu tarayıcıda saklar (IndexedDB). Depolama kapalıysa oyun kayıtsız çalışır.
const DB = 'kumdan-kale', STORE = 'kumsal', KEY = 'son';

function open() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function run(mode, fn) {
  const db = await open();
  try { return await new Promise((ok, no) => { const q = fn(db.transaction(STORE, mode).objectStore(STORE)); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); } finally { db.close(); }
}

/** Alanı sıkıştırarak kaydeder: yükseklik 16 bit, sıkılık 8 bit. */
export function pack(field, castle, time) {
  return {
    v: 1, n: field.n, time,
    ground: Int16Array.from(field.ground, (h) => Math.max(-32000, Math.min(32000, Math.round(h * 6000)))),
    firm: Uint8Array.from(field.firm, (f) => Math.round(f * 255)), objects: castle.snapshot(), drips: castle.drips,
  };
}
/** Kaydı, farklı çözünürlükte alınmış olsa da alana uygular. */
export function unpackGround(save, field) {
  const m = save.n, n = field.n;
  for (let z = 0, i = 0; z < n; z++) for (let x = 0; x < n; x++, i++) {
    const fx = Math.max(0, Math.min(m - 1.001, ((x + 0.5) * m) / n - 0.5)), fz = Math.max(0, Math.min(m - 1.001, ((z + 0.5) * m) / n - 0.5)), a = fx | 0, b = fz | 0, u = fx - a, v = fz - b, k = b * m + a;
    const mix = (d) => (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + m] * (1 - u) + d[k + m + 1] * u) * v;
    field.ground[i] = mix(save.ground) / 6000; field.firm[i] = mix(save.firm) / 255;
  }
  field.groundDirty = true; field.updateSolid();
}
export async function save(data) { try { await run('readwrite', (s) => s.put(data, KEY)); return true; } catch { return false; } }
export async function load() { try { const d = await run('readonly', (s) => s.get(KEY)); return d?.v === 1 ? d : null; } catch { return null; } }
