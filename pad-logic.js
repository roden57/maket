(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_PAD = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Free drawing pad ("لوحة رسم يدوي"): strokes are kept exactly as drawn (in site metres, so they sit on the plan);
  // nothing is recognised until the student selects some strokes and says what they are. Pure helpers here:
  // smoothing / simplifying, hit testing, lasso selection, the eraser, and the outline of a selection for conversion.
  // A stroke: {id, pts:[[x,z]...], w (m), c (colour), tag?:{k:'mass'|'court'|'green'|'road'|'note', ...}}

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  let seq = 0;
  const uid = () => 'p' + Date.now().toString(36) + (seq++).toString(36);

  function segDist(px, pz, a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
    let t = L ? ((px - a[0]) * dx + (pz - a[1]) * dz) / L : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - a[0] - t * dx, pz - a[1] - t * dz);
  }
  /** Ramer–Douglas–Peucker, keeps the first and last points */
  function simplify(P, eps) {
    if (!P || P.length < 3) return (P || []).map(p => p.slice());
    const e = Math.max(0, num(eps, 0.15)), keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
    const st = [[0, P.length - 1]];
    while (st.length) {
      const [i, j] = st.pop(); let m = -1, md = e;
      for (let k = i + 1; k < j; k++) { const d = segDist(P[k][0], P[k][1], P[i], P[j]); if (d > md) { md = d; m = k; } }
      if (m > 0) { keep[m] = 1; st.push([i, m], [m, j]); }
    }
    return P.filter((p, k) => keep[k]).map(p => [+p[0].toFixed(3), +p[1].toFixed(3)]);
  }
  const length = P => P.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0);

  /** nearest stroke within tol (m) of (x,z): index or -1 */
  function hit(strokes, x, z, tol) {
    let best = -1, bd = num(tol, 1);
    (strokes || []).forEach((s, i) => {
      const P = s.pts || []; const lim = bd + num(s.w, 0.3) / 2;
      for (let k = 0; k < P.length; k++) { const d = k ? segDist(x, z, P[k - 1], P[k]) : Math.hypot(x - P[0][0], z - P[0][1]); if (d < lim && d < bd + 1e-9) { bd = d; best = i; } }
    });
    return best;
  }
  function pip(P, x, z) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c; } return c; }
  /** strokes with at least `share` of their points inside the lasso polygon */
  function lasso(strokes, poly, share) {
    if (!poly || poly.length < 3) return [];
    const q = num(share, 0.7), out = [];
    (strokes || []).forEach((s, i) => { const P = s.pts || []; if (!P.length) return; const n = P.filter(p => pip(poly, p[0], p[1])).length; if (n / P.length >= q) out.push(i); });
    return out;
  }
  /** eraser: indices of strokes touched by a circle at (x,z) radius r */
  function touched(strokes, x, z, r) {
    const out = [];
    (strokes || []).forEach((s, i) => { const P = s.pts || []; const lim = num(r, 1) + num(s.w, 0.3) / 2;
      for (let k = 0; k < P.length; k++) { const d = k ? segDist(x, z, P[k - 1], P[k]) : Math.hypot(x - P[0][0], z - P[0][1]); if (d <= lim) { out.push(i); return; } } });
    return out;
  }

  function hull(pts) {
    const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) return P;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
    P.forEach(p => { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  /**
   * outline of the selected strokes, as the student meant it:
   *  one stroke that comes back near its start (gap ≤ 20 % of its length or ≤ 3 m) → that closed shape;
   *  several strokes → chained end-to-start when their ends meet (≤ 3 m), else the convex hull of everything.
   * returns {closed: bool, pts:[[x,z]...]} — open single strokes stay open (roads, walls).
   */
  function outline(strokes) {
    const S = (strokes || []).filter(s => s && s.pts && s.pts.length >= 2);
    if (!S.length) return null;
    const near = (a, b, L) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= Math.max(3, 0.2 * L);
    if (S.length === 1) {
      const P = S[0].pts, L = length(P);
      return near(P[0], P[P.length - 1], L) && L > 4 ? { closed: true, pts: P.slice(0, -1).concat(Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) > 0.01 ? [P[P.length - 1]] : []) } : { closed: false, pts: P.slice() };
    }
    // chain strokes greedily by nearest free end
    const left = S.map(s => s.pts.slice()); let chain = left.shift(), ok = true;
    while (left.length) {
      const end = chain[chain.length - 1]; let bi = -1, bd = Infinity, rev = false;
      left.forEach((P, i) => { const d0 = Math.hypot(P[0][0] - end[0], P[0][1] - end[1]), d1 = Math.hypot(P[P.length - 1][0] - end[0], P[P.length - 1][1] - end[1]); if (d0 < bd) { bd = d0; bi = i; rev = false; } if (d1 < bd) { bd = d1; bi = i; rev = true; } });
      if (bd > 3) { ok = false; break; }
      const P = left.splice(bi, 1)[0]; chain = chain.concat(rev ? P.reverse() : P);
    }
    if (ok && Math.hypot(chain[0][0] - chain[chain.length - 1][0], chain[0][1] - chain[chain.length - 1][1]) <= Math.max(3, 0.2 * length(chain))) return { closed: true, pts: chain };
    return { closed: true, pts: hull([].concat(...S.map(s => s.pts))) };
  }

  return { uid, simplify, length, hit, lasso, touched, outline, hull, pip };
});
