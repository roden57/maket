(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_DIFF = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Difference between two versions of a design (before A → after B): which masses were added, removed, changed
  // (moved / resized / turned / floors / height / form) or only re-labelled (function / material / name), and which
  // stayed the same. Masses are matched by id, name and footprint overlap, so copies and re-ordered lists still match.

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const r1 = v => Math.round(v * 10) / 10;

  function aabb(b) {
    const a = num(b.rot, 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), w = num(b.w, 0), d = num(b.d, 0);
    const hx = (w * c + d * s) / 2, hz = (w * s + d * c) / 2, x = num(b.x, 0), z = num(b.z, 0);
    return { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
  }
  function iou(a, b) {
    const A = aabb(a), B = aabb(b), ix = Math.max(0, Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0)), iz = Math.max(0, Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0));
    const I = ix * iz, U = (A.x1 - A.x0) * (A.z1 - A.z0) + (B.x1 - B.x0) * (B.z1 - B.z0) - I;
    return U > 0 ? I / U : 0;
  }
  const keep = b => b && !b.hidden;

  /** list of changes between two matched masses: [{k, text}] ; geometry kinds: move size turn floors height shape form */
  function changesOf(a, b) {
    const C = [], add = (k, text) => C.push({ k, text });
    const dist = Math.hypot(num(b.x, 0) - num(a.x, 0), num(b.z, 0) - num(a.z, 0));
    if (dist > 0.3) add('move', `انتقلت ${r1(dist)} م`);
    if (Math.abs(num(a.w, 0) - num(b.w, 0)) > 0.1 || Math.abs(num(a.d, 0) - num(b.d, 0)) > 0.1) add('size', `الأبعاد ${r1(num(a.w, 0))}×${r1(num(a.d, 0))} ← ${r1(num(b.w, 0))}×${r1(num(b.d, 0))}`);
    let dr = ((num(b.rot, 0) - num(a.rot, 0)) % 360 + 540) % 360 - 180; if (Math.abs(dr) > 0.5) add('turn', `انلفّت ${r1(dr)}°`);
    if (num(a.f, 1) !== num(b.f, 1)) add('floors', `الطوابق ${num(a.f, 1)} ← ${num(b.f, 1)}`);
    if (Math.abs(num(a.y0, 0) - num(b.y0, 0)) > 0.1) add('height', `منسوب القاعدة ${r1(num(a.y0, 0))} ← ${r1(num(b.y0, 0))} م`);
    if ((a.shape || 'box') !== (b.shape || 'box')) add('shape', `الشكل ${a.shape || 'box'} ← ${b.shape || 'box'}`);
    if (JSON.stringify(a.form || null) !== JSON.stringify(b.form || null) || JSON.stringify(a.pts || null) !== JSON.stringify(b.pts || null)) add('form', 'تغيّر الشكل (فناء/تراجعات/سقف)');
    if ((a.fn || '') !== (b.fn || '')) add('fn', 'تغيّرت الوظيفة');
    if ((a.mat || '') !== (b.mat || '')) add('mat', 'تغيّرت المادة');
    if ((a.name || '') !== (b.name || '')) add('name', `الاسم «${a.name || ''}» ← «${b.name || ''}»`);
    return C;
  }
  const GEO = new Set(['move', 'size', 'turn', 'floors', 'height', 'shape', 'form']);

  /**
   * compare(A, B): A, B arrays of blocks. returns {
   *   a: status per A index ('same'|'changed'|'meta'|'removed'|null for hidden), b: status per B index ('same'|'changed'|'meta'|'added'|null),
   *   pairs:[{ia, ib, status, changes}], added:[ib], removed:[ia], counts:{same, changed, meta, added, removed} }
   */
  function compare(A, B) {
    const cand = [];
    (A || []).forEach((a, i) => {
      if (!keep(a)) return;
      (B || []).forEach((b, j) => {
        if (!keep(b)) return;
        const ov = iou(a, b), sameId = a.id && b.id && a.id === b.id, sameName = a.name && a.name === b.name;
        const dist = Math.hypot(num(a.x, 0) - num(b.x, 0), num(a.z, 0) - num(b.z, 0));
        let s = ov * 3 + (sameId ? 1.2 : 0) + (sameName ? 0.8 : 0) + ((a.shape || 'box') === (b.shape || 'box') ? 0.2 : 0) - Math.min(1, dist / 40);
        if (ov < 0.05 && !(sameId && sameName)) s -= 1.5;           // not on top of each other: needs strong identity
        if (s >= 1.2) cand.push({ i, j, s });
      });
    });
    cand.sort((x, y) => y.s - x.s);
    const usedA = new Set(), usedB = new Set(), pairs = [];
    cand.forEach(c => { if (usedA.has(c.i) || usedB.has(c.j)) return; usedA.add(c.i); usedB.add(c.j);
      const ch = changesOf(A[c.i], B[c.j]), geo = ch.some(x => GEO.has(x.k));
      pairs.push({ ia: c.i, ib: c.j, status: geo ? 'changed' : ch.length ? 'meta' : 'same', changes: ch }); });
    const a = (A || []).map(b => (keep(b) ? 'removed' : null)), b = (B || []).map(x => (keep(x) ? 'added' : null));
    pairs.forEach(p => { a[p.ia] = p.status; b[p.ib] = p.status; });
    const added = b.map((s, j) => (s === 'added' ? j : -1)).filter(j => j >= 0), removed = a.map((s, i) => (s === 'removed' ? i : -1)).filter(i => i >= 0);
    const counts = { same: 0, changed: 0, meta: 0, added: added.length, removed: removed.length };
    pairs.forEach(p => { counts[p.status]++; });
    return { a, b, pairs, added, removed, counts };
  }

  const COLORS = { same: '#e5e7eb', changed: '#f97316', meta: '#facc15', added: '#22c55e', removed: '#ef4444' };
  const LABELS = { same: 'بدون تغيير', changed: 'تغيّرت', meta: 'تغيّر الاسم/الوظيفة/المادة', added: 'جديدة', removed: 'انحذفت' };

  return { compare, changesOf, iou, COLORS, LABELS };
});
