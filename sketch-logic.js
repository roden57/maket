(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MC3D_SKETCH = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Freehand sketch → masses. A stroke drawn on the ground (scene x,z in metres) is recognised as:
  //   closed stroke → 'rect' (oriented rectangle), 'circle', or 'poly' (simplified, near-right angles squared up)
  //   open stroke   → one 'bar' (a wing of a given width) per straight run of the stroke
  // Angles within snapDeg of the axes are snapped; sizes are rounded to the grid.

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  function pathLength(P) { let s = 0; for (let i = 1; i < P.length; i++) s += dist(P[i - 1], P[i]); return s; }
  function ringArea(P) { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(a / 2); }
  function bbox(P) { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; P.forEach(([x, z]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }); return { x0, x1, z0, z1, w: x1 - x0, d: z1 - z0 }; }

  /** Ramer–Douglas–Peucker */
  function simplify(P, eps) {
    if (P.length < 3) return P.slice();
    const segD = (p, a, b) => { const vx = b[0] - a[0], vz = b[1] - a[1], L = vx * vx + vz * vz; if (!L) return dist(p, a); let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(a[0] + vx * t - p[0], a[1] + vz * t - p[1]); };
    let idx = -1, dm = 0;
    for (let i = 1; i < P.length - 1; i++) { const d = segD(P[i], P[0], P[P.length - 1]); if (d > dm) { dm = d; idx = i; } }
    if (dm <= eps) return [P[0], P[P.length - 1]];
    const a = simplify(P.slice(0, idx + 1), eps), b = simplify(P.slice(idx), eps);
    return a.slice(0, -1).concat(b);
  }

  function hull(P) {
    const S = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    S.forEach(p => { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
    S.slice().reverse().forEach(p => { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); });
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }

  /** minimum-area oriented rectangle around the points (rotating each hull edge) → {cx,cz,w,d,ang (rad, of the w side)} */
  function minRect(P) {
    const H = hull(P);
    let best = null;
    for (let i = 0; i < H.length; i++) {
      const a = H[i], b = H[(i + 1) % H.length], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const c = Math.cos(ang), s = Math.sin(ang);
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      H.forEach(([x, z]) => { const u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); });
      const area = (u1 - u0) * (v1 - v0);
      if (!best || area < best.area) {
        const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
        best = { area, w: u1 - u0, d: v1 - v0, ang, cx: um * c - vm * s, cz: um * s + vm * c };
      }
    }
    return best;
  }

  const r2 = v => Math.round(v * 100) / 100;
  const roundTo = (v, g) => (g > 0 ? Math.max(g, Math.round(v / g) * g) : v);
  /** angle (deg) of a rectangle side → [0,90) plus whether w/d swap; snapped to 0 when close */
  function normAngle(deg, snapDeg) {
    let a = ((deg % 180) + 180) % 180;      // 0..180
    let swap = false;
    if (a >= 90) { a -= 90; swap = true; }   // 0..90, swapping sides keeps the same rectangle
    if (a > 45) { a -= 90; swap = !swap; }   // -45..45
    if (Math.abs(a) <= snapDeg) a = 0;
    return { a, swap };
  }

  /** square up a simplified closed polygon around a main angle: near-axis edges become exactly axis-aligned */
  function orthogonalize(P, angRad, snapDeg) {
    const c = Math.cos(angRad), s = Math.sin(angRad), tol = Math.tan(snapDeg * Math.PI / 180);
    const R = P.map(([x, z]) => [x * c + z * s, -x * s + z * c]);
    const n = R.length;
    const E = R.map((a, i) => {
      const b = R[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1];
      if (Math.abs(dz) <= Math.abs(dx) * tol) return { t: 'H', v: (a[1] + b[1]) / 2 };
      if (Math.abs(dx) <= Math.abs(dz) * tol) return { t: 'V', v: (a[0] + b[0]) / 2 };
      return { t: 'D' };
    });
    const out = [];
    for (let i = 0; i < n; i++) {
      const ep = E[(i - 1 + n) % n], en = E[i];
      if (ep.t === 'H' && en.t === 'V') out.push([en.v, ep.v]);
      else if (ep.t === 'V' && en.t === 'H') out.push([ep.v, en.v]);
      else if (ep.t === en.t && ep.t !== 'D') continue;            // collinear: drop the vertex
      else if (ep.t === 'H') out.push([R[i][0], ep.v]);
      else if (ep.t === 'V') out.push([ep.v, R[i][1]]);
      else if (en.t === 'H') out.push([R[i][0], en.v]);
      else if (en.t === 'V') out.push([en.v, R[i][1]]);
      else out.push(R[i]);
    }
    const back = out.map(([u, v]) => [u * c - v * s, u * s + v * c]);
    return back.filter((p, i) => dist(p, back[(i + 1) % back.length]) > 0.05);
  }

  /**
   * points: [[x,z],...] in drawing order. opts: {snapDeg=8, barWidth=12, minSize=3, grid=1}
   * returns an array of shapes (empty when the stroke is too small):
   *   {kind:'rect', cx, cz, w, d, rot}  rot in degrees like the app's b.rot
   *   {kind:'circle', cx, cz, r, w, d, rot}   a circle, or an ellipse when w ≠ d
   *   {kind:'poly', pts:[[x,z]...]}      absolute scene coordinates
   *   {kind:'bar', cx, cz, w (length), d (width), rot}
   */
  function recognize(points, opts) {
    const o = opts || {}, snapDeg = num(o.snapDeg, 8), barW = Math.max(1, num(o.barWidth, 12)), minSize = num(o.minSize, 3), grid = num(o.grid, 1);
    const P = (points || []).filter((p, i, a) => i === 0 || dist(p, a[i - 1]) > 0.05);
    if (P.length < 2) return [];
    const bb = bbox(P), diag = Math.hypot(bb.w, bb.d);
    if (Math.max(bb.w, bb.d) < minSize) return [];
    const L = pathLength(P), gap = dist(P[0], P[P.length - 1]);
    const closed = P.length >= 4 && gap < Math.max(2, 0.2 * diag) && L > 2.2 * gap + diag * 0.8;

    if (!closed) {
      const S = simplify(P, Math.max(0.8, 0.06 * diag));
      const out = [];
      for (let i = 1; i < S.length; i++) {
        const a = S[i - 1], b = S[i], len = dist(a, b);
        if (len < minSize) continue;
        let deg = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
        const na = normAngle(deg, snapDeg);
        let w = roundTo(len, grid), d = roundTo(barW, grid);
        if (na.swap) [w, d] = [d, w];
        out.push({ kind: 'bar', cx: r2((a[0] + b[0]) / 2), cz: r2((a[1] + b[1]) / 2), w: r2(w), d: r2(d), rot: r2(na.a) });
      }
      return out;
    }

    // closed shapes
    const ring = P.slice();
    const area = ringArea(ring);
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const rs = ring.map(p => dist(p, [cx, cz])), rm = rs.reduce((s, v) => s + v, 0) / rs.length;
    const cv = Math.sqrt(rs.reduce((s, v) => s + (v - rm) * (v - rm), 0) / rs.length) / Math.max(1e-6, rm);
    const S = simplify(ring.concat([ring[0]]), Math.max(0.6, 0.05 * diag)).slice(0, -1);
    const mr = minRect(ring);
    const rectness = area / Math.max(1e-6, mr.area);

    // round shapes: an ellipse fills ~π/4 of its bounding rectangle; nearly equal sides → a circle
    if (S.length >= 5 && ((cv < 0.1 && rectness < 0.9) || (rectness > 0.7 && rectness < 0.86 && S.length >= 6))) {
      if (Math.abs(mr.w - mr.d) / Math.max(mr.w, mr.d) < 0.12 || cv < 0.06) {
        const r = roundTo((mr.w + mr.d) / 4, grid / 2 || 0);
        return [{ kind: 'circle', cx: r2(mr.cx), cz: r2(mr.cz), r: r2(r), w: r2(2 * r), d: r2(2 * r), rot: 0 }];
      }
      // ovals: orientation from the principal axis (the tightest box of an ellipse can sit at any angle)
      let sxx = 0, szz = 0, sxz = 0;
      ring.forEach(([x, z]) => { const dx = x - cx, dz = z - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; });
      const pa = 0.5 * Math.atan2(2 * sxz, sxx - szz), pc = Math.cos(pa), ps = Math.sin(pa);
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      ring.forEach(([x, z]) => { const u = (x - cx) * pc + (z - cz) * ps, v = -(x - cx) * ps + (z - cz) * pc; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); });
      const ecx = cx + ((u0 + u1) / 2) * pc - ((v0 + v1) / 2) * ps, ecz = cz + ((u0 + u1) / 2) * ps + ((v0 + v1) / 2) * pc;
      const na = normAngle(pa * 180 / Math.PI, snapDeg);
      let w = roundTo(u1 - u0, grid), d = roundTo(v1 - v0, grid);
      if (na.swap) [w, d] = [d, w];
      return [{ kind: 'circle', cx: r2(ecx), cz: r2(ecz), r: r2((w + d) / 4), w: r2(w), d: r2(d), rot: r2(na.a) }];
    }
    if (rectness > 0.86 && S.length <= 6) {
      const na = normAngle(mr.ang * 180 / Math.PI, snapDeg);
      let w = roundTo(mr.w, grid), d = roundTo(mr.d, grid);
      if (na.swap) [w, d] = [d, w];
      return [{ kind: 'rect', cx: r2(mr.cx), cz: r2(mr.cz), w: r2(w), d: r2(d), rot: r2(na.a) }];
    }
    const na = normAngle(mr.ang * 180 / Math.PI, snapDeg);
    let Q = orthogonalize(S, na.a * Math.PI / 180, snapDeg);
    if (Q.length < 3) Q = S;
    if (grid > 0) Q = Q.map(([x, z]) => [Math.round(x / grid) * grid, Math.round(z / grid) * grid]);
    Q = Q.filter((p, i) => dist(p, Q[(i + 1) % Q.length]) > 0.05);
    if (Q.length < 3 || ringArea(Q) < minSize * minSize / 2) return [];
    return [{ kind: 'poly', pts: Q.map(([x, z]) => [r2(x), r2(z)]) }];
  }

  return { recognize, simplify, hull, minRect, orthogonalize, normAngle, ringArea };
});
