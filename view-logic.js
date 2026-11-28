(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_VIEW = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // View analysis.
  //  • façade views: for points on every floor of every outer wall, how far one can see horizontally over a fan of
  //    directions around the wall normal (blocked by own masses and neighbours that are tall enough), plus whether the
  //    point looks towards a chosen important view (bearing). Scores per mass: share of façade with an open view.
  //  • isovist: the area visible from a standing person (eye 1.6 m) at a point on the ground.
  // Obstacles: prisms [{bi, y0, y1, rings (world x,z)}]. North = −z, bearings clockwise from north.

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

  function edgesOf(prisms) {
    const E = [];
    (prisms || []).forEach(p => (p.rings || []).forEach(R => { if (!R || R.length < 2) return; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length]; E.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], y0: num(p.y0, 0), y1: num(p.y1, 0), bi: p.bi }); } }));
    return E;
  }

  /** distance along a horizontal ray (x,z,y)+(dx,dz)·t to the first wall that covers height y; `max` if none */
  function rayDist(E, x, z, y, dx, dz, max) {
    let best = max;
    for (let k = 0; k < E.length; k++) {
      const e = E[k]; if (y < e.y0 || y > e.y1) continue;
      const ex = e.bx - e.ax, ez = e.bz - e.az, den = dx * ez - dz * ex; if (Math.abs(den) < 1e-12) continue;
      const wx = e.ax - x, wz = e.az - z, t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den;
      if (t > 1e-3 && t < best && u >= 0 && u <= 1) best = t;
    }
    return best;
  }

  /** samples on outer walls: [{bi, x, z, y, nx, nz, w, h}] every `spacing` m, at mid-height of each floor */
  function samples(prisms, opts) {
    const o = opts || {}, fh = Math.max(2, num(o.fh, 4)), sp = Math.max(1, num(o.spacing, 4)), out = [];
    (prisms || []).forEach(p => {
      const R = p.rings && p.rings[0]; if (!R || R.length < 3) return;
      let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * (R[j][1] + R[i][1]);
      const sg = a > 0 ? 1 : -1, nf = Math.max(1, Math.floor((p.y1 - p.y0) / fh + 0.25));
      for (let i = 0; i < R.length; i++) {
        const q0 = R[i], q1 = R[(i + 1) % R.length], L = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]); if (L < 1) continue;
        const nx = sg * (q1[1] - q0[1]) / L, nz = -sg * (q1[0] - q0[0]) / L, n = Math.max(1, Math.round(L / sp));
        for (let f = 0; f < nf; f++) { const y = p.y0 + f * fh + fh * 0.55; if (y > p.y1) continue;
          for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; out.push({ bi: p.bi, x: q0[0] + (q1[0] - q0[0]) * t + nx * 0.05, z: q0[1] + (q1[1] - q0[1]) * t + nz * 0.05, y, nx, nz, w: L / n, h: fh }); } }
      }
    });
    return out;
  }

  const bearingOf = (dx, dz) => ((Math.atan2(dx, -dz) * 180 / Math.PI) + 360) % 360;

  /**
   * façade view scores. opts: fan (deg, 120), rays (9), max (m, 120), good (m, 40), target (bearing deg or null),
   * targetFan (deg, 45: the wall sees the target if its normal is within this of the bearing and that ray is open)
   * returns {pts:[{...sample, d (mean open distance), score 0..1, sees}], byBlock:{bi:{good, n, sees}}, overall}
   */
  function facadeViews(prisms, obstacles, opts) {
    const o = opts || {}, S = samples(prisms, o), E = edgesOf(obstacles), max = num(o.max, 120), rays = Math.max(3, num(o.rays, 9)), fan = num(o.fan, 120) * Math.PI / 180;
    const good = num(o.good, 40), tgt = o.target === null || o.target === undefined || o.target === '' ? null : num(o.target, null), tf = num(o.targetFan, 45), north = num(o.north, 0);
    const by = {}; let gSum = 0;
    S.forEach(s => {
      const base = Math.atan2(s.nz, s.nx); let sum = 0;
      for (let r = 0; r < rays; r++) { const a = base - fan / 2 + fan * r / (rays - 1); sum += rayDist(E, s.x, s.z, s.y, Math.cos(a), Math.sin(a), max); }
      s.d = sum / rays; s.score = Math.min(1, s.d / max);
      s.sees = false;
      if (tgt !== null) {
        const br = (tgt + north) * Math.PI / 180, dx = Math.sin(br), dz = -Math.cos(br);
        const facing = (bearingOf(s.nx, s.nz) - (tgt + north) + 540) % 360 - 180;
        if (Math.abs(facing) <= tf && rayDist(E, s.x, s.z, s.y, dx, dz, max) >= max * 0.99) s.sees = true;
      }
      const B = by[s.bi] || (by[s.bi] = { good: 0, n: 0, sees: 0 });
      B.n++; if (s.d >= good) { B.good++; gSum++; } if (s.sees) B.sees++;
    });
    return { pts: S, byBlock: by, overall: S.length ? gSum / S.length : 0, seesAll: S.filter(s => s.sees).length };
  }

  /** isovist polygon [[x,z]...] and area (m²) from (x,z) at eye height */
  function isovist(obstacles, x, z, opts) {
    const o = opts || {}, E = edgesOf(obstacles), n = Math.max(36, num(o.rays, 360)), max = num(o.max, 200), y = num(o.eye, 1.6);
    const P = [];
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a), d = rayDist(E, x, z, y, dx, dz, max); P.push([x + dx * d, z + dz * d]); }
    let A = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) A += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]);
    const far = P.filter(p => Math.hypot(p[0] - x, p[1] - z) >= max * 0.99).length / n;
    return { poly: P, area: Math.abs(A) / 2, open: far };
  }

  /** red → yellow → green for a 0..1 score */
  function ramp(t) { t = Math.max(0, Math.min(1, t)); const h = 0 + 120 * t; return 'hsl(' + h.toFixed(0) + ',78%,' + (48 + 6 * (1 - Math.abs(t - 0.5) * 2)).toFixed(0) + '%)'; }

  return { samples, rayDist, edgesOf, facadeViews, isovist, ramp, bearingOf };
});
