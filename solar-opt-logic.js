(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./shadow-heatmap-logic.js'));
  } else {
    root.MC3D_SOLAROPT = factory(root.MC3D_SHADOW_HEATMAP);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (SH) {
  'use strict';

  // Solar optimiser: lowers the direct summer sun that reaches the walls of the project (Baghdad: a cooling-load proxy),
  // optionally rewarding winter sun. Score = Σ over wall samples and sun hours of  weight(alt) · cos(incidence) · area,
  // counting only sun that is not blocked by any mass (the project's own masses and the neighbours). Relative units.
  // Moves (all optional): turn the whole project (±45°), turn single masses (±10°), move floors between masses
  // (total floor area kept within ±3 %). Masses stay inside the plot and no new overlaps are allowed.

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const clone = o => JSON.parse(JSON.stringify(o));

  /** sun positions for a season: [{x,y,z (towards the sun), w}] */
  function sunSet(site, season) {
    const st = site || {}, lat = num(st.lat, 33.31), lon = num(st.lon, 44.36), tz = num(st.tz, 3), north = num(st.north, 0);
    const days = season === 'winter' ? [[12, 21], [2, 1]] : [[6, 21], [8, 5]];
    const out = [];
    days.forEach(([m, d]) => {
      for (let h = 5; h <= 19.5; h += 0.5) {
        const p = SH.sunPosition(lat, lon, tz, m, d, h);
        if (p.alt < 5 * Math.PI / 180) continue;
        const v = SH.sunDirectionVector(p.alt, p.az, north);
        out.push({ x: v.x, y: v.y, z: v.z, w: Math.pow(Math.sin(p.alt), 0.35), alt: p.alt });
      }
    });
    return out;
  }

  /**
   * wall samples of the masses that take part. prisms: [{bi, y0, y1, rings:[outer, holes...]}] (world)
   * a hole's walls face into the hole. spacing in metres.
   */
  function wallSamples(prisms, spacing) {
    const sp = Math.max(1, num(spacing, 5)), out = [];
    prisms.forEach(pr => {
      const H = pr.y1 - pr.y0;
      if (!(H > 0.5)) return;
      const nv = Math.max(1, Math.round(H / sp)), dh = H / nv;
      pr.rings.forEach((R, k) => {
        if (!R || R.length < 3) return;
        let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * (R[j][1] + R[i][1]);
        const cw = a > 0, outward = k === 0;                       // ring orientation → which side is "out"
        for (let i = 0; i < R.length; i++) {
          const p = R[i], q = R[(i + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (L < 0.3) continue;
          let nx = (q[1] - p[1]) / L, nz = -(q[0] - p[0]) / L;      // right-hand normal
          if (cw !== outward) { nx = -nx; nz = -nz; }               // outward for the outline, into the void for holes
          const nh = Math.max(1, Math.round(L / sp)), dl = L / nh;
          for (let s = 0; s < nh; s++) for (let v = 0; v < nv; v++) {
            const t = (s + 0.5) / nh;
            out.push({ bi: pr.bi, x: p[0] + (q[0] - p[0]) * t + nx * 0.3, z: p[1] + (q[1] - p[1]) * t + nz * 0.3, y: pr.y0 + (v + 0.5) * dh, nx, nz, area: dl * dh });
          }
        }
      });
    });
    return out;
  }

  const FACE = (nx, nz, north) => { let br = Math.atan2(nx, -nz) * 180 / Math.PI - num(north, 0); br = ((br % 360) + 360) % 360; return ['N', 'E', 'S', 'W'][Math.round(br / 90) % 4]; };

  /** score of one design: {summer, winter, total, byFace:{N,E,S,W} (summer), byBlock} */
  function evaluate(blocks, opts) {
    const o = opts || {}, fh = num(o.fh, 4), site = o.site || {};
    const sun = o.sun || { summer: sunSet(site, 'summer'), winter: sunSet(site, 'winter') };
    const obst = [];
    blocks.forEach(b => { const pb = SH.prepareBlock(b, fh); if (pb) obst.push(pb); });
    const S = wallSamples(o.prismsOf(blocks), o.spacing);
    const res = { summer: 0, winter: 0, byFace: { N: 0, E: 0, S: 0, W: 0 }, byBlock: {}, samples: S.length };
    const lit = (pt, s) => {
      // a ray from the wall point towards the sun: blocked by any mass? (cheap horizontal cull first)
      const hx = s.x, hz = s.z, hl = Math.hypot(hx, hz) || 1e-9, tanA = s.y / hl;
      for (let k = 0; k < obst.length; k++) {
        const pb = obst[k], dx = pb.x - pt.x, dz = pb.z - pt.z, along = (dx * hx + dz * hz) / hl;
        if (along < -pb.rHoriz) continue;
        const across = Math.abs(dx * hz - dz * hx) / hl;
        if (across > pb.rHoriz) continue;
        if (pt.y + Math.max(0, along - pb.rHoriz) * tanA > pb.y1) continue;
        if (SH.rayHitsBlock(pb, pt.x, pt.y, pt.z, s.x, s.y, s.z)) return false;
      }
      return true;
    };
    const run = (set, key) => {
      set.forEach(s => {
        S.forEach(pt => {
          const c = pt.nx * s.x + pt.nz * s.z;
          if (c <= 0.02) return;
          if (!lit(pt, s)) return;
          const e = s.w * c * pt.area;
          res[key] += e;
          if (key === 'summer') { res.byFace[FACE(pt.nx, pt.nz, site.north)] += e; res.byBlock[pt.bi] = (res.byBlock[pt.bi] || 0) + e; }
        });
      });
    };
    run(sun.summer, 'summer');
    if (num(o.winterWeight, 0) > 0) run(sun.winter, 'winter');
    res.total = res.summer - num(o.winterWeight, 0) * res.winter;
    return res;
  }

  // ---------- geometry checks ----------
  function segX(a, b, c, d) {
    const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  }
  function pip(P, x, z) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c; } return c; }
  /** do two outlines overlap (edges cross, or one inside the other)? a shared edge does not count */
  function overlaps(A, B) {
    for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) if (segX(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length])) return true;
    const cA = A.reduce((s, p) => [s[0] + p[0] / A.length, s[1] + p[1] / A.length], [0, 0]), cB = B.reduce((s, p) => [s[0] + p[0] / B.length, s[1] + p[1] / B.length], [0, 0]);
    return pip(B, cA[0], cA[1]) || pip(A, cB[0], cB[1]);
  }
  function overlapPairs(outlines) {
    const set = new Set();
    for (let i = 0; i < outlines.length; i++) for (let j = i + 1; j < outlines.length; j++) if (outlines[i] && outlines[j] && overlaps(outlines[i], outlines[j])) set.add(i + '|' + j);
    return set;
  }

  /**
   * optimise. blocks: full list (context included). opts:
   *   fh, site, movable (indices that may change), modes:{orient, turn, floors}, winterWeight,
   *   prismsOf(blocks) → wall prisms of the movable masses, outlineOf(b) → ground outline [[x,z]..] (world),
   *   floorArea(b) → m² of one floor, onProgress(fraction, text) (may be async-awaited), spacing
   * returns {blocks (new list), before, after, changes:[text], gfaBefore, gfaAfter, evals}
   */
  async function optimize(blocks, opts) {
    const o = opts || {}, site = o.site || {}, W = num(site.w, 100) / 2, D = num(site.d, 100) / 2;
    const sun = { summer: sunSet(site, 'summer'), winter: sunSet(site, 'winter') };
    const ev = B => evaluate(B, Object.assign({}, o, { sun, spacing: num(o.searchSpacing, num(o.spacing, 3)) }));
    const evFine = B => evaluate(B, Object.assign({}, o, { sun }));
    const mv = (o.movable || []).slice();
    const modes = o.modes || { orient: true, turn: true, floors: true };
    let evals = 0; const tick = async (f, t) => { evals++; if (o.onProgress) await o.onProgress(Math.min(0.99, f), t); };
    const base = clone(blocks);
    const outl = B => B.map((b, i) => (mv.includes(i) ? o.outlineOf(b) : null));
    const startPairs = overlapPairs(outl(base));
    const valid = B => {
      const O = outl(B);
      for (const i of mv) { const P = O[i]; if (!P) continue; if (P.some(([x, z]) => Math.abs(x) > W + 0.01 || Math.abs(z) > D + 0.01)) return false; }
      for (const k of overlapPairs(O)) if (!startPairs.has(k)) return false;
      return true;
    };
    const gfa = B => mv.reduce((s, i) => s + (o.gfaOf ? o.gfaOf(B[i]) : o.floorArea(B[i]) * Math.max(1, Math.round(num(B[i].f, 1)))), 0);
    const grp = (o.group || mv).slice();                          // what turns together with the project (courts, paving…)
    const before = evFine(base);
    let cur = clone(base), curS = ev(base).total;
    const eps = () => Math.abs(curS) * num(o.minGain, 0.003) + 1e-6;   // ignore gains smaller than this (sampling noise)
    const changes = [];
    // 1. orientation of the whole project
    if (modes.orient && mv.length) {
      let cx = 0, cz = 0; grp.forEach(i => { cx += num(base[i].x, 0) / grp.length; cz += num(base[i].z, 0) / grp.length; });
      let best = { a: 0, s: curS, B: cur };
      const angs = []; for (let a = -45; a <= 45; a += 5) if (a) angs.push(a);
      for (let k = 0; k < angs.length; k++) {
        const a = angs[k], r = a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
        const B = clone(cur);
        grp.forEach(i => { const b = B[i], dx = num(b.x, 0) - cx, dz = num(b.z, 0) - cz; b.x = +(cx + dx * c - dz * s).toFixed(3); b.z = +(cz + dx * s + dz * c).toFixed(3); b.rot = (((num(b.rot, 0) + a) % 360) + 360) % 360; });
        await tick(0.05 + 0.3 * k / angs.length, 'orient');
        if (!valid(B)) continue;
        const sc = ev(B).total;
        if (sc < best.s - eps()) best = { a, s: sc, B };
      }
      if (best.a) { cur = best.B; curS = best.s; changes.push({ k: 'orient', a: best.a }); }
    }
    // 2. small turns of single masses (coordinate descent, two passes)
    if (modes.turn && mv.length) {
      for (let pass = 0; pass < 2; pass++) {
        let improved = false;
        for (let n = 0; n < mv.length; n++) {
          const i = mv[n];
          let best = null;
          for (const d of [-10, -5, 5, 10]) {
            const B = clone(cur); B[i].rot = (((num(B[i].rot, 0) + d) % 360) + 360) % 360;
            await tick(0.35 + 0.35 * ((pass * mv.length + n) / (2 * mv.length)), 'turn');
            if (!valid(B)) continue;
            const sc = ev(B).total;
            if (sc < (best ? best.s : curS) - eps()) best = { d, s: sc, B };
          }
          if (best) { cur = best.B; curS = best.s; improved = true; changes.push({ k: 'turn', i, d: best.d }); }
        }
        if (!improved) break;
      }
    }
    // 3. move floors from the sunniest masses (per m² of wall) to the shadiest, keeping the floor area within ±3 %
    if (modes.floors && mv.length > 1) {
      const g0 = gfa(base), fmax = Math.max(...mv.map(i => Math.round(num(base[i].f, 1)))) + 1;
      for (let it = 0; it < 6; it++) {
        const r = ev(cur), per = i => (r.byBlock[i] || 0) / Math.max(1, o.floorArea(cur[i]) * Math.max(1, cur[i].f));
        const order = mv.filter(i => !o.canFloors || o.canFloors(cur[i])).sort((a, b) => per(b) - per(a));
        const donors = order.filter(i => cur[i].f > 1).slice(0, 4), takers = order.slice().reverse().filter(i => cur[i].f < fmax).slice(0, 4);
        let best = null, tries = 0;
        for (const a of donors) for (const t of takers) {
          if (a === t) continue;
          const B = clone(cur); B[a].f -= 1; B[t].f += 1;
          await tick(0.7 + 0.29 * (it * 16 + tries++) / 96, 'floors');
          if (Math.abs(gfa(B) - g0) / Math.max(1, g0) > 0.03) continue;
          const sc = ev(B).total;
          if (sc < (best ? best.s : curS) - eps()) best = { a, t, s: sc, B };
        }
        if (!best) break;
        cur = best.B; curS = best.s; changes.push({ k: 'floor', from: best.a, to: best.t });
      }
    }
    let after = evFine(cur);
    if (after.total >= before.total) { cur = clone(base); after = before; changes.length = 0; }   // never hand back something worse
    if (o.onProgress) await o.onProgress(1, 'done');
    return { blocks: cur, before, after, changes, gfaBefore: gfa(base), gfaAfter: gfa(cur), evals };
  }

  return { sunSet, wallSamples, evaluate, optimize, overlaps, overlapPairs };
});
