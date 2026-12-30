// Arayüz: araç çubuğu, tepsi, menü, fotoğraf penceresi ve klavye kısayolları.
import { MOLDS } from '../core/molds.js';
import { DECOS } from '../render/toys.js';
import { QUALITY_NAMES } from './quality.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const icon = (paths) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`; return t.content.firstChild; };

const TOOLS = [
  { id: 'kalip', name: 'Kalıp', color: '#d8362c', hint: 'Kalıbı seç, kuma dokun ve bırak', icon: '<path d="M5 8h14l-2 12H7zM4 8h16M7 8a5 4.500 0 0 1 10 0"/>' },
  { id: 'kaz', name: 'Kaz', color: '#e09a06', hint: 'Kumu kaz. Denizden kaleye kanal aç, su aksın', icon: '<path d="m14 10-3.500 3.500M16.500 7.500l3-3M18 3l3 3M4 20c-1-4 1-7.500 5-9l4 4c-1.500 4-5 6-9 5z"/>' },
  { id: 'dok', name: 'Dök', color: '#b9803a', hint: 'Parmağını basılı tut, kum yığılsın', icon: '<path d="m9 3 9 5-4 7-9-5zM12 16.500v.1M10 19.500v.1M14 19.500v.1M12 21.500v.1"/>' },
  { id: 'damlat', name: 'Damlat', color: '#85593a', hint: 'Islak kum damlat, sivri kuleler büyüsün', icon: '<path d="M12 3c2.500 3.500 4 5.500 4 7.500a4 4 0 0 1-8 0C8 8.500 9.500 6.500 12 3zM6 21l3-4h6l3 4z"/>' },
  { id: 'duzle', name: 'Düzle', color: '#1f7fd1', hint: 'Mala ile kumu düzle ve sıkıştır', icon: '<path d="M3 15h18v3H3zM8 15v-3h8v3M8 9.500h8"/>' },
  { id: 'su', name: 'Su', color: '#14a3bd', hint: 'Kovayla su dök', icon: '<path d="M12 3.500c4 5 6 7.500 6 10.500a6 6 0 0 1-12 0c0-3 2-5.500 6-10.500zM9.500 14.500a2.700 2.700 0 0 0 2.500 2.500"/>' },
  { id: 'susle', name: 'Süsle', color: '#dd4c86', hint: 'Bayrak, kabuk ve taşlarla süsle', icon: '<path d="M6 21V3l12 4.500L6 12"/>' },
  { id: 'duzenle', name: 'Düzenle', color: '#7a4bb8', hint: 'Bir yapıya dokun, sürükleyerek taşı', icon: '<path d="M12 3v18M3 12h18M9.500 5.500 12 3l2.500 2.500M9.500 18.500 12 21l2.500-2.500M5.500 9.500 3 12l2.500 2.500M18.500 9.500 21 12l-2.500 2.500"/>' },
];
const TURN_L = '<path d="M4 5v5h5M4.500 10a8 8 0 1 1-.5 4"/>', TURN_R = '<path d="M20 5v5h-5M19.500 10a8 8 0 1 0 .5 4"/>';

export class UI {
  constructor(app) {
    this.app = app; const { game } = app;
    this.thumbs = new Map();
    const nav = $('araclar');
    this.buttons = TOOLS.map((t) => {
      const b = el('button', { type: 'button', title: t.name, onclick: () => { game.setTool(t.id); this.freeLook(false); this.hint(t.hint); } }, icon(t.icon), t.name);
      b.style.setProperty('--r', t.color); b.setAttribute('aria-label', t.name); nav.append(b); return b;
    });
    game.on((type) => { if (type === 'tool' || type === 'select') this.render(); if (type === 'wake') this.hint(null); });
    app.history.onChange = () => { $('geri').disabled = !app.history.canUndo; $('yinele').disabled = !app.history.canRedo; };

    $('geri').onclick = () => app.undo(); $('yinele').onclick = () => app.redo();
    $('gez').onclick = () => { this.freeLook(!app.input.freeLook); if (app.input.freeLook) this.hint('Sürükleyerek çevrene bak'); };
    $('ses').onclick = () => { const on = $('ses').getAttribute('aria-pressed') !== 'true'; $('ses').setAttribute('aria-pressed', on); $('ses').setAttribute('aria-label', on ? 'Sesi kapat' : 'Sesi aç'); app.sound.start(); app.sound.setMuted(!on); };
    $('gun').onclick = async () => { $('gun').disabled = true; this.hint(await app.nextTime()); $('gun').disabled = false; };
    $('menu').onclick = () => this.open('menu-kutu');
    $('yeni').onclick = () => { $('menu-kutu').close(); this.open('onay'); };
    $('ornek').onclick = () => { $('menu-kutu').close(); app.sample(); };
    $('onay-evet').onclick = () => { $('onay').close(); app.reset(); this.hint('Tertemiz bir kumsal'); };
    for (const d of document.querySelectorAll('dialog')) { d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-kapat]')) d.close(); }); }
    for (const [id, name] of Object.entries(QUALITY_NAMES)) { const b = el('button', { type: 'button', textContent: name, onclick: () => app.setQuality(id) }); b.setAttribute('aria-pressed', id === app.quality.name); $('kalite').append(b); }
    const sea = $('deniz'), mark = () => sea.setAttribute('aria-checked', app.field.erosion); mark(); sea.onclick = () => { app.setErosion(!app.field.erosion); mark(); };
    $('foto').onclick = () => this.photo();
    addEventListener('keydown', (e) => this.key(e));
    this.render();
  }

  open(id) { this.app.game.cancel(); $(id).showModal(); }
  freeLook(on) { this.app.input.freeLook = on; $('gez').setAttribute('aria-pressed', on); }
  hint(text) { const h = $('ipucu'); clearTimeout(this._hint); if (!text) { this._hint = setTimeout(() => h.classList.remove('acik'), 700); return; } h.textContent = text; h.classList.add('acik'); this._hint = setTimeout(() => h.classList.remove('acik'), 3600); }

  setThumb(id, draw) { this.thumbs.set(id, draw); const c = document.querySelector(`canvas[data-kucuk="${id}"]`); if (c) draw(c); }

  _shelf(items, prefix, current, pick) {
    const raf = el('div', { className: 'raf' });
    for (const m of items) {
      const c = el('canvas', { width: 124, height: 124 }); c.dataset.kucuk = prefix + m.id; this.thumbs.get(prefix + m.id)?.(c);
      const b = el('button', { type: 'button', onclick: () => { this._scroll = raf.scrollLeft; pick(m.id); } }, c, m.name.replace(' (sürükle)', '')); b.setAttribute('aria-pressed', m.id === current); raf.append(b);
    }
    return raf;
  }
  _slider(label, key, min, max) {
    const { size } = this.app.game, i = el('input', { type: 'range', min, max, step: 0.01, value: size[key], id: `boy-${key}`, oninput: () => { size[key] = +i.value; } });
    return [el('label', { htmlFor: i.id, textContent: label }), i];
  }
  _turn(key) {
    const { angle } = this.app.game, step = Math.PI / 12, make = (p, s, name) => { const b = el('button', { type: 'button', title: name, onclick: () => { angle[key] += s; } }, icon(p)); b.setAttribute('aria-label', name); return b; };
    return [make(TURN_L, step, 'Sola döndür'), make(TURN_R, -step, 'Sağa döndür')];
  }

  render() {
    const { game } = this.app, tray = $('tepsi'), t = game.tool, scroll = this._scroll || 0;
    this.buttons.forEach((b, i) => b.setAttribute('aria-pressed', TOOLS[i].id === t));
    const set = (...c) => tray.replaceChildren(...c), box = (...c) => el('div', { className: 'ayar' }, ...c);
    if (t === 'kalip') { set(this._shelf(MOLDS, 'k-', game.mold, (id) => { game.setMold(id); if (id === 'sur') this.hint('Bir uçtan diğerine sürükle'); }), box(...this._slider('Boy', 'kalip', 0.45, 1.7), ...this._turn('kalip'))); tray.firstChild.scrollLeft = scroll; }
    else if (t === 'susle') { set(this._shelf(DECOS, 's-', game.deco, (id) => game.setDeco(id)), box(...this._slider('Boy', 'susle', 0.5, 2.2), ...this._turn('susle'))); tray.firstChild.scrollLeft = scroll; }
    else if (t === 'damlat') set(box(...this._slider('Damla', 'damlat', 0.6, 2)));
    else if (t === 'duzenle') {
      if (!game.selected) { set(box(el('p', { textContent: 'Bir yapıya veya süse dokun' }))); return; }
      const act = (name, label, p, cls) => { const b = el('button', { type: 'button', title: label, className: cls || '', onclick: () => game.act(name) }, p ? icon(p) : label); b.setAttribute('aria-label', label); return b; };
      set(box(act('sol', 'Sola döndür', TURN_L), act('sag', 'Sağa döndür', TURN_R), act('kucult', 'Küçült', '<path d="M5 12h14"/>'), act('buyut', 'Büyüt', '<path d="M5 12h14M12 5v14"/>'), act('kopya', 'Kopyala', null, 'genis'), act('yik', 'Yık', null, 'genis tehlike')));
    } else set(box(...this._slider(t === 'kaz' ? 'Kürek' : t === 'duzle' ? 'Mala' : 'Kova', t, 0.14, 0.62)));
  }

  async photo() {
    // İzin çözümlemesi uzun sürebilir: pencere açılırken başlatılır
    if (window.claude?.use) this.downloads ??= window.claude.use('downloads').catch(() => null);
    const blob = await this.app.photograph(), url = URL.createObjectURL(blob), img = $('foto-resim');
    if (img.src) URL.revokeObjectURL(img.src); img.src = url;
    const now = new Date(), day = now.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }), name = `kumdan-kale-${now.getTime()}.png`, save = $('foto-kaydet');
    $('foto-not').textContent = `Kumdan kalem, ${day}`; save.hidden = false; save.textContent = 'Resmi kaydet';
    save.onclick = async () => {
      if (this.downloads) {
        const downloads = await Promise.race([this.downloads, new Promise((r) => setTimeout(r, 4000, null))]);
        try { if (!downloads) throw new Error('indirme yok'); await downloads.save({ filename: name, data: blob }); save.textContent = 'Kaydedildi'; } catch { save.hidden = true; $('foto-not').textContent = 'Kaydetmek için resme basılı tut veya sağ tıkla.'; }
      } else { const a = el('a', { href: url, download: name }); a.click(); }
    };
    this.open('foto-kutu');
  }

  key(e) {
    if (document.querySelector('dialog[open]')) return;
    const { game } = this.app, ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (ctrl && k === 'z') { e.preventDefault(); if (e.shiftKey) this.app.redo(); else this.app.undo(); return; }
    if (ctrl && k === 'y') { e.preventDefault(); this.app.redo(); return; }
    if (ctrl || e.target.matches?.('input')) return;
    if (k >= '1' && k <= '8') { this.buttons[+k - 1].click(); return; }
    const turn = game.tool === 'susle' ? 'susle' : 'kalip';
    if (k === 'q') { if (game.selected) game.act('sol'); else game.angle[turn] += Math.PI / 12; } else if (k === 'e') { if (game.selected) game.act('sag'); else game.angle[turn] -= Math.PI / 12; }
    else if ((k === 'delete' || k === 'backspace') && game.selected) game.act('yik'); else if (k === 'escape') game.select(null);
  }
}
