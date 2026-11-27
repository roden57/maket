(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_EXPLODE = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Exploded axonometric: every building mass is cut into floor plates and each storey LEVEL of the whole project is
  // lifted by `gap` metres, so floors at the same height stay aligned across masses (level 0 stays on the ground).
  // A mass that starts higher (a bridge on y0 = 8 m) joins the level it starts at.

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

  /**
   * blocks: list; opts: { fh, gap, include(b,i) → bool, floors(b) → floor count, ringsOf(b, k) → world rings of floor k,
   *   plate (0..1: share of the storey the plate fills, default 0.85) }
   * returns { slabs:[{bi,k,level,y0,y1,rings}], levels:[{level,y,count}], height }
   */
  function plan(blocks, opts) {
    const o = opts || {}, fh = Math.max(0.5, num(o.fh, 4)), gap = Math.max(0, num(o.gap, 6)), plate = Math.min(1, Math.max(0.2, num(o.plate, 0.85)));
    const slabs = [], lv = {};
    (blocks || []).forEach((b, i) => {
      if (!b || (o.include && !o.include(b, i))) return;
      const nf = Math.max(1, Math.round(o.floors ? o.floors(b) : num(b.f, 1)));
      const base = Math.round(num(b.y0, 0) / fh);
      for (let k = 0; k < nf; k++) {
        const rings = o.ringsOf ? o.ringsOf(b, k) : null;
        if (!rings || !rings.length || !rings[0] || rings[0].length < 3) continue;
        const level = base + k, y0 = level * (fh + gap);
        slabs.push({ bi: i, k, level, y0, y1: y0 + fh * plate, rings });
        lv[level] = (lv[level] || 0) + 1;
      }
    });
    const levels = Object.keys(lv).map(Number).sort((a, b) => a - b).map(l => ({ level: l, y: l * (fh + gap), count: lv[l] }));
    const height = slabs.reduce((m, s) => Math.max(m, s.y1), 0);
    return { slabs, levels, height };
  }

  /** vertical guide lines: each mass's ground-outline corners, from its lowest plate to its highest (world [x,z,y0,y1]) */
  function guides(P, maxPerMass) {
    const by = {}, out = [], lim = Math.max(1, num(maxPerMass, 8));
    P.slabs.forEach(s => { const g = by[s.bi] || (by[s.bi] = { lo: s, hi: s }); if (s.y0 < g.lo.y0) g.lo = s; if (s.y1 > g.hi.y1) g.hi = s; });
    Object.keys(by).forEach(k => {
      const { lo, hi } = by[k]; if (hi === lo) return;
      const R = lo.rings[0], step = Math.max(1, Math.ceil(R.length / lim));
      for (let i = 0; i < R.length; i += step) out.push([R[i][0], R[i][1], lo.y1, hi.y0]);
    });
    return out;
  }

  return { plan, guides };
});
