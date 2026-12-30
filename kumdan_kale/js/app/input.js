// Dokunma, fare ve tekerlek olaylarını oyun eylemlerine çevirir.
// Tek parmak: seçili araç. İki parmak: kaydır, yakınlaştır, çevir. Boşluğa sürükleme: kamera döner.

const HOLD = 90; // ms: ikinci parmak gelirse aracı hiç çalıştırmamak için kısa bekleme

export class Input {
  constructor(element, game, orbit) {
    this.el = element; this.game = game; this.orbit = orbit;
    this.pointers = new Map(); this.mode = null; this.freeLook = false;
    const on = (t, f, o) => element.addEventListener(t, f, o);
    on('pointerdown', (e) => this.down(e)); on('pointermove', (e) => this.move(e));
    on('pointerup', (e) => this.up(e)); on('pointercancel', (e) => this.up(e, true));
    on('pointerleave', () => { if (!this.pointers.size) game.hoverEnd(); });
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => { e.preventDefault(); orbit.dolly(Math.exp(e.deltaY * (e.deltaMode ? 0.03 : 0.0011))); }, { passive: false });
    // iOS'ta sayfanın kaymasını ve yakınlaşmasını engeller
    on('touchstart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
  }
  down(e) {
    try { this.el.setPointerCapture(e.pointerId); } catch { /* yapay olaylarda yakalama olmayabilir */ }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.game.wake();
    if (this.pointers.size === 2) {
      clearTimeout(this.timer);
      if (this.mode === 'tool') this.game.cancel();
      this.mode = 'gesture'; this.pinch = this.span(); return;
    }
    if (this.pointers.size > 2) return;
    if (e.pointerType === 'mouse' && e.button) { this.mode = e.button === 1 || e.shiftKey ? 'pan' : 'orbit'; return; }
    if (this.freeLook) { this.mode = 'orbit'; return; }
    const begin = () => { this.mode = this.game.press(e.clientX, e.clientY) ? 'tool' : 'orbit'; };
    if (e.pointerType === 'touch') { this.mode = 'wait'; this.timer = setTimeout(() => { if (this.mode === 'wait') { begin(); const p = [...this.pointers.values()][0]; if (p && this.mode === 'tool') this.game.drag(p.x, p.y); } }, HOLD); this.start = { x: e.clientX, y: e.clientY, begin }; } else begin();
  }
  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse') this.game.hover(e.clientX, e.clientY); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (this.mode === 'gesture') {
      const a = this.pinch, b = this.span();
      this.orbit.pan(b.x - a.x, b.y - a.y, this.el.clientHeight);
      if (a.d > 0 && b.d > 0) this.orbit.dolly(a.d / b.d);
      let t = b.a - a.a; if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI;
      this.orbit.twist(t); this.pinch = b;
    } else if (this.mode === 'orbit') this.orbit.orbit(dx, dy);
    else if (this.mode === 'pan') this.orbit.pan(dx, dy, this.el.clientHeight);
    else if (this.mode === 'tool') this.game.drag(e.clientX, e.clientY);
  }
  up(e, cancelled = false) {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.mode === 'wait' && !cancelled) { clearTimeout(this.timer); this.start.begin(); }
    if (this.mode === 'tool' && !this.pointers.size) { if (cancelled) this.game.cancel(); else this.game.release(); }
    if (this.mode === 'gesture' && this.pointers.size) { if (this.pointers.size === 1) this.mode = 'idle'; return; }
    if (!this.pointers.size) { clearTimeout(this.timer); this.mode = null; if (e.pointerType === 'touch') this.game.hoverEnd(); }
  }
  span() {
    const [a, b] = [...this.pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) };
  }
}
