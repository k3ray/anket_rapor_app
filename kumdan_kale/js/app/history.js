// Geri al / yinele. Her adım, kumun değişen dikdörtgenini ve nesne listesini önce/sonra olarak saklar.
export class History {
  constructor(field, castle, limit = 40) {
    this.field = field; this.castle = castle; this.limit = limit; this.rebase();
  }
  /** Mevcut durumu başlangıç kabul eder ve geçmişi siler. */
  rebase() { this.undoList = []; this.redoList = []; this.open = false; this._capture(); this.onChange?.(); }
  _capture() { this.base = { ground: this.field.ground.slice(), firm: this.field.firm.slice(), objects: this.castle.snapshot(), drips: this.castle.drips.slice() }; }

  begin() {
    this.close(); if (this.field.erosion) this._capture();   // aradaki aşınma, geri alınan adıma karışmasın
    this.open = true; this.redoList = []; this.onChange?.();
  }

  /** Açık adımı kapatır; değişiklik yoksa kaydetmez. */
  close() {
    if (!this.open) return;
    this.open = false;
    const { field: f, base: b } = this, n = f.n; let x0 = n, x1 = -1, z0 = n, z1 = -1;
    for (let z = 0, i = 0; z < n; z++) for (let x = 0; x < n; x++, i++) if (f.ground[i] !== b.ground[i] || f.firm[i] !== b.firm[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const rect = x1 >= 0 ? { x0, x1, z0, z1 } : null;
    const cut = (a) => { const w = x1 - x0 + 1, o = new Float32Array(w * (z1 - z0 + 1)); for (let z = z0, k = 0; z <= z1; z++, k += w) o.set(a.subarray(z * n + x0, z * n + x1 + 1), k); return o; };
    const objects = this.castle.snapshot(), same = JSON.stringify(objects) === JSON.stringify(b.objects), sameDrips = this.castle.drips.length === b.drips.length && this.castle.drips.every((d, i) => d === b.drips[i]);
    if (!rect && same && sameDrips) { this.onChange?.(); return; }
    this.undoList.push({
      rect, before: { ground: rect && cut(b.ground), firm: rect && cut(b.firm), objects: b.objects, drips: b.drips },
      after: { ground: rect && cut(f.ground), firm: rect && cut(f.firm), objects, drips: this.castle.drips.slice() },
    });
    if (this.undoList.length > this.limit) this.undoList.shift();
    this._capture(); this.onChange?.();
  }
  _apply(rect, s) {
    const f = this.field, n = f.n;
    if (rect) {
      const w = rect.x1 - rect.x0 + 1;
      for (let z = rect.z0, k = 0; z <= rect.z1; z++, k += w) { f.ground.set(s.ground.subarray(k, k + w), z * n + rect.x0); f.firm.set(s.firm.subarray(k, k + w), z * n + rect.x0); }
      f.active = null; f.groundDirty = true; f.updateSolid(rect); this.castle.clods.sweep(rect);
    }
    this.castle.restore(s.objects); this.castle.setDrips(s.drips); this._capture(); this.onChange?.();
  }
  undo() { this.close(); const e = this.undoList.pop(); if (!e) return false; this.redoList.push(e); this._apply(e.rect, e.before); return true; }
  redo() { this.close(); const e = this.redoList.pop(); if (!e) return false; this.undoList.push(e); this._apply(e.rect, e.after); return true; }
  get canUndo() { return this.open || this.undoList.length > 0; }
  get canRedo() { return this.redoList.length > 0; }
}
