(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_CROWD = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // People movement on the site plan (schematic, for massing studies — not a certified egress model).
  //  • evacuation: occupants (floor area ÷ m² per person) start inside every building, upper floors later (stairs),
  //    walk to the nearest door on the outer wall, pass it at a limited flow rate (queues form), then walk outside
  //    to the assembly point. Results: total / 95 % time, per building, door use and queues.
  //  • daily flow: visitors enter at the gate and walk to the building they visit (weighted by floor area); the
  //    accumulated presence shows the busy routes.
  // Grid of `cell` metres; walking = 8-neighbour steepest descent on a distance field; local density slows people.

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  function pip(P, x, z) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c; } return c; }
  function inRings(R, x, z) { if (!R || !R[0] || !pip(R[0], x, z)) return false; for (let k = 1; k < R.length; k++) if (R[k] && pip(R[k], x, z)) return false; return true; }
  function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  /** grid over the site rectangle (centred on 0,0). buildings: [{bi, name, rings (world x,z), floors, gfa}] */
  function grid(site, buildings, opts) {
    const o = opts || {}, cell = Math.max(0.5, num(o.cell, 1)), W = Math.max(10, num(site && site.w, 100)), D = Math.max(10, num(site && site.d, 100));
    const nx = Math.ceil(W / cell), nz = Math.ceil(D / cell), x0 = -W / 2, z0 = -D / 2, n = nx * nz;
    const inside = new Int16Array(n).fill(-1);
    const B = (buildings || []).map((b, k) => Object.assign({ k }, b));
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
      for (const b of B) if (inRings(b.rings, x, z)) { inside[j * nx + i] = b.k; break; }
    }
    // buildings that touch (joined wings) form one complex: comp[k] = complex id
    const par = B.map((b, k) => k), find = k => { while (par[k] !== k) k = par[k] = par[par[k]]; return k; };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = j * nx + i, a = inside[c]; if (a < 0 || B[a].ctx) continue;
      [[1, 0], [0, 1]].forEach(([di, dj]) => { if (i + di >= nx || j + dj >= nz) return; const e = inside[(j + dj) * nx + i + di]; if (e >= 0 && e !== a && !B[e].ctx) par[find(a)] = find(e); }); }
    const comp = B.map((b, k) => find(k));
    const G = { nx, nz, cell, x0, z0, n, inside, B, comp };
    G.idx = (x, z) => { const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i; };
    G.cx = c => x0 + ((c % nx) + 0.5) * cell; G.cz = c => z0 + (Math.floor(c / nx) + 0.5) * cell;
    return G;
  }

  /** doors on the outer wall of each building: the middle of every edge ≥ minEdge m (else the longest), placed just outside */
  function doors(G, opts) {
    const o = opts || {}, minEdge = num(o.minEdge, 10), out = [];
    G.B.forEach(b => {
      if (b.ctx) return;                                          // neighbours, riwaq, water: no doors
      const R = b.rings && b.rings[0]; if (!R || R.length < 3) return;
      let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * (R[j][1] + R[i][1]);
      const sgn = a > 0 ? 1 : -1, E = [];
      for (let i = 0; i < R.length; i++) {
        const p = R[i], q = R[(i + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 2) continue;
        const nx = sgn * (q[1] - p[1]) / L, nz = -sgn * (q[0] - p[0]) / L;
        E.push({ e: i, L, wx: (p[0] + q[0]) / 2, wz: (p[1] + q[1]) / 2, x: (p[0] + q[0]) / 2 + nx * G.cell * 0.9, z: (p[1] + q[1]) / 2 + nz * G.cell * 0.9, ix: (p[0] + q[0]) / 2 - nx * G.cell * 0.6, iz: (p[1] + q[1]) / 2 - nz * G.cell * 0.6 });
      }
      let use = E.filter(e => e.L >= minEdge); if (!use.length && E.length) use = [E.reduce((m, e) => (e.L > m.L ? e : m))];
      use.forEach(e => {
        const c = G.idx(e.x, e.z), ci = G.idx(e.ix, e.iz);
        if (c < 0 || ci < 0 || G.inside[c] !== -1 || G.inside[ci] !== b.k) return;   // blocked by a neighbour or off the site
        out.push({ id: out.length, k: b.k, bi: b.bi, x: G.cx(c), z: G.cz(c), wx: +e.wx.toFixed(2), wz: +e.wz.toFixed(2), e: e.e, t: 0.5, c, ci, used: 0, maxQ: 0, next: 0 });
      });
    });
    return out;
  }

  /**
   * snap a clicked point to the nearest outer wall (within `reach` m) and make a door there, just outside the wall.
   * returns {door} or {err:'far'|'shared'|'site'} — a wall shared with another mass or the site edge can't take a door.
   */
  function snapDoor(G, x, z, opts) {
    const o = opts || {}, reach = num(o.reach, 4), cand = [];
    G.B.forEach(b => {
      if (b.ctx) return;
      const R = b.rings && b.rings[0]; if (!R || R.length < 3) return;
      let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * (R[j][1] + R[i][1]);
      const sgn = a > 0 ? 1 : -1;
      for (let i = 0; i < R.length; i++) {
        const p = R[i], q = R[(i + 1) % R.length], ex = q[0] - p[0], ez = q[1] - p[1], L2 = ex * ex + ez * ez; if (L2 < 1) continue;
        let t = ((x - p[0]) * ex + (z - p[1]) * ez) / L2; t = Math.max(0.02, Math.min(0.98, t));
        const px = p[0] + ex * t, pz = p[1] + ez * t, d = Math.hypot(x - px, z - pz), L = Math.sqrt(L2);
        if (d <= reach) cand.push({ d, b, e: i, t, px, pz, nx: sgn * ez / L, nz: -sgn * ex / L });
      }
    });
    if (!cand.length) return { err: 'far' };
    const pref = o.bi === undefined || o.bi === null ? null : o.bi;   // a saved door belongs to its own mass
    cand.sort((a, b) => ((pref !== null && b.b.bi === pref) - (pref !== null && a.b.bi === pref)) || a.d - b.d);
    let err = null;
    for (const w of cand) {                                     // nearest wall that can really take a door
      const ox = w.px + w.nx * G.cell * 0.9, oz = w.pz + w.nz * G.cell * 0.9, ix = w.px - w.nx * G.cell * 0.6, iz = w.pz - w.nz * G.cell * 0.6;
      const c = G.idx(ox, oz), ci = G.idx(ix, iz);
      if (c < 0) { err = err || 'site'; continue; }
      if (G.inside[c] !== -1 || G.inside[ci] !== w.b.k) { err = err || 'shared'; continue; }
      return { door: { k: w.b.k, bi: w.b.bi, x: G.cx(c), z: G.cz(c), wx: +w.px.toFixed(2), wz: +w.pz.toFixed(2), e: w.e, t: +w.t.toFixed(4), c, ci, w: num(o.w, 0) || undefined, used: 0, maxQ: 0, next: 0 } };
    }
    return { err };
  }

  /** a door at fraction t of edge e of mass bi (the way doors are saved); null if that wall can't take it any more */
  function doorOnEdge(G, bi, e, t, w) {
    const b = G.B.find(x => x.bi === bi && !x.ctx), R = b && b.rings && b.rings[0];
    if (!R || !(e >= 0 && e < R.length)) return null;
    let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * (R[j][1] + R[i][1]);
    const sgn = a > 0 ? 1 : -1, p = R[e], q = R[(e + 1) % R.length], ex = q[0] - p[0], ez = q[1] - p[1], L = Math.hypot(ex, ez); if (L < 1) return null;
    t = Math.max(0.02, Math.min(0.98, num(t, 0.5)));
    const px = p[0] + ex * t, pz = p[1] + ez * t, nx = sgn * ez / L, nz = -sgn * ex / L;
    const c = G.idx(px + nx * G.cell * 0.9, pz + nz * G.cell * 0.9), ci = G.idx(px - nx * G.cell * 0.6, pz - nz * G.cell * 0.6);
    if (c < 0 || G.inside[c] !== -1 || G.inside[ci] !== b.k) return null;
    return { k: b.k, bi: b.bi, x: G.cx(c), z: G.cz(c), wx: +px.toFixed(2), wz: +pz.toFixed(2), e, t, c, ci, w: num(w, 0) || undefined, used: 0, maxQ: 0, next: 0 };
  }

  /** doors from a saved list [{bi, e, t, x, z, w}]: the exact wall when it still exists, else snapped from x,z */
  function doorsFrom(G, list) {
    const out = [];
    (list || []).forEach(s => {
      let d = s.e !== undefined && s.bi !== undefined ? doorOnEdge(G, s.bi, s.e, s.t, s.w) : null;
      if (!d) { const r = snapDoor(G, num(s.x, 0), num(s.z, 0), { reach: 2.5, w: s.w, bi: s.bi }); d = r.door || null; }
      if (d && !out.some(o => o.c === d.c)) { d.id = out.length; out.push(d); }
    });
    return out;
  }

  /** Dijkstra distance field (metres) from target cells over allowed cells, 8 neighbours, no corner cutting */
  function field(G, targets, allow) {
    const { nx, nz, n, cell } = G, d = new Float64Array(n).fill(Infinity);   // Float64: float32 rounding would re-queue cells forever
    const heap = [], push = (c, v) => { heap.push([v, c]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    targets.forEach(c => { if (c >= 0 && d[c] > 0) { d[c] = 0; push(c, 0); } });
    const N = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
    while (heap.length) {
      const [v, c] = pop(); if (v > d[c]) continue;
      const i = c % nx, j = (c - i) / nx;
      for (const [di, dj, w] of N) {
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
        const e = b * nx + a; if (!allow(e)) continue;
        if (di && dj && (!allow(j * nx + a) || !allow(b * nx + i))) continue;
        const nv = v + w * cell; if (nv < d[e]) { d[e] = nv; push(e, nv); }
      }
    }
    return d;
  }

  // next cell downhill; among the downhill neighbours prefer emptier ones, so people spread over the width of a path
  function nextCell(G, f, c, cnt) {
    const nx = G.nx, i = c % nx, j = (c - i) / nx, fc = f[c]; let best = c, bv = Infinity;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= G.nz) continue;
      const e = b * nx + a; if (!(f[e] < fc)) continue;
      const sc = f[e] + (cnt ? cnt[e] * 1.6 * G.cell : 0); if (sc < bv) { bv = sc; best = e; }
    }
    return best;
  }

  /**
   * evacuation. opts: m2pp (m² per person, 9), maxAgents (3000), doorFlow (people/s per door, 2.4), speed (1.2 m/s),
   *   stairDelay (s per floor above ground, 15), react (max pre-movement s, 20), seed, assembly {x,z}
   */
  function evacuation(G, D, opts) {
    const o = opts || {}, r = rng(num(o.seed, 7)), v0 = num(o.speed, 1.2), m2pp = Math.max(1, num(o.m2pp, 9));
    const asm = o.assembly || { x: 0, z: G.z0 + G.nz * G.cell - 2 };
    const outsideAllow = e => G.inside[e] === -1;
    const ac = G.idx(asm.x, asm.z), aT = [];
    const ar = Math.max(2, Math.round(num(o.assemblyR, 8) / G.cell));   // assembly area radius (m)
    for (let j = -ar; j <= ar; j++) for (let i = -ar; i <= ar; i++) { if (i * i + j * j > ar * ar) continue; const c = G.idx(asm.x + i * G.cell, asm.z + j * G.cell); if (c >= 0 && G.inside[c] === -1) aT.push(c); }
    const fOut = field(G, aT.length ? aT : [ac], outsideAllow);
    const okDoors = D.filter(d => Number.isFinite(fOut[d.c]));
    // inside, people may walk through connected buildings (wings joined by links) to the nearest outer door
    const dset = new Set(okDoors.map(d => d.c)), walkIn = e => (G.inside[e] >= 0 && !G.B[G.inside[e]].ctx) || dset.has(e);
    const fIn = { f: field(G, okDoors.map(d => d.c), walkIn), ds: okDoors };
    // occupants
    const total = G.B.reduce((s, b) => s + Math.round(num(b.gfa, 0) / m2pp), 0), rep = Math.max(1, Math.ceil(total / Math.max(100, num(o.maxAgents, 3000))));
    const cells = {}; for (let c = 0; c < G.n; c++) if (G.inside[c] >= 0) (cells[G.inside[c]] = cells[G.inside[c]] || []).push(c);
    const A = [], trapped = [];
    G.B.forEach(b => {
      const people = Math.round(num(b.gfa, 0) / m2pp), n = Math.round(people / rep), C = cells[b.k] || [];
      if (!n || !C.length) return;
      const C2 = C.filter(c => Number.isFinite(fIn.f[c]));
      if (!C2.length) { trapped.push({ bi: b.bi, name: b.name, people }); return; }
      const fl = Math.max(1, Math.round(num(b.floors, 1)));
      for (let a = 0; a < n; a++) {
        const c = C2[Math.floor(r() * C2.length)], floor = Math.floor(r() * fl);
        A.push({ k: b.k, x: G.cx(c) + (r() - 0.5) * G.cell * 0.8, z: G.cz(c) + (r() - 0.5) * G.cell * 0.8, s: 0, wait: r() * num(o.react, 20) + floor * num(o.stairDelay, 15), t: 0, door: null });
      }
    });
    return makeSim(G, A, { mode: 'evac', rep, total, v0, doorFlow: num(o.doorFlow, 2.4) / rep, fIn, fOut, doors: okDoors, trapped, asm, aT: new Set(aT.length ? aT : [ac]) });
  }

  /** daily flow: `count` visitors enter at the gate over `span` s and walk to the doors of their building (weighted by floor area) */
  function dailyFlow(G, D, opts) {
    const o = opts || {}, r = rng(num(o.seed, 3)), gate = o.gate || { x: 0, z: G.z0 + G.nz * G.cell - 2 };
    const gc = G.idx(gate.x, gate.z), outsideAllow = e => G.inside[e] === -1;
    // own outer doors first; a wing with none (or only doors into a closed court) is entered through its complex
    const fB = {}, reach = ds => { if (!ds.length || gc < 0) return null; const f = field(G, ds.map(d => d.c), outsideAllow); return Number.isFinite(f[gc]) ? { f, ds } : null; };
    G.B.forEach(b => { if (b.ctx || !(num(b.gfa, 0) > 0)) return;
      const r1 = reach(D.filter(d => d.k === b.k)) || reach(D.filter(d => G.comp[d.k] === G.comp[b.k])); if (r1) fB[b.k] = r1; });
    const keys = Object.keys(fB).map(Number), w = keys.map(k => Math.max(1, num(G.B[k].gfa, 1))), W = w.reduce((s, v) => s + v, 0);
    const n = Math.max(1, Math.round(num(o.count, 600))), span = Math.max(10, num(o.span, 300)), A = [];
    if (keys.length && gc >= 0) for (let a = 0; a < n; a++) {
      let u = r() * W, k = keys[0]; for (let q = 0; q < keys.length; q++) { u -= w[q]; if (u <= 0) { k = keys[q]; break; } }
      A.push({ k, x: G.cx(gc) + (r() - 0.5) * 2, z: G.cz(gc) + (r() - 0.5) * 2, s: 2, wait: r() * span, t: 0 });
    }
    return makeSim(G, A, { mode: 'flow', rep: 1, total: n, v0: num(o.speed, 1.2), fB, doors: D, gate, unreachable: G.B.filter(b => !b.ctx && num(b.gfa, 0) > 0 && !fB[b.k]).map(b => b.name) });
  }

  // agent states: 0 waiting inside, 1 walking inside, 2 walking outside, 3 queuing at a door, 4 done
  function makeSim(G, A, X) {
    const S = Object.assign({ G, A, t: 0, done: 0, heat: new Float32Array(G.n), finish: {}, t95: null, tAll: null, count: new Uint16Array(G.n) }, X);
    S.step = dt => {
      const cnt = S.count; cnt.fill(0);
      A.forEach(a => { if (a.s !== 4) { const c = G.idx(a.x, a.z); if (c >= 0) cnt[c]++; } });
      const ppl = S.rep / (G.cell * G.cell);
      A.forEach(a => {
        if (a.s === 4) return;
        if (a.wait > 0) { a.wait -= dt; if (a.wait > 0) return; if (a.s === 0) a.s = 1; }
        const c = G.idx(a.x, a.z); if (c < 0) { a.s = 4; S.done++; return; }
        S.heat[c] += dt * S.rep;
        const dens = cnt[c] * ppl, v = S.v0 * Math.max(0.15, Math.min(1, 1.25 - 0.22 * dens));
        let f;
        if (S.mode === 'evac') {
          if (a.s === 1 || a.s === 3) {
            const F = S.fIn; f = F.f;
            const door = F.ds.find(d => d.c === c);
            if (door || f[c] === 0) {
              const dd = door || F.ds[0];
              if (S.t >= dd.next) { dd.next = Math.max(dd.next, S.t) + 1 / (dd.w ? dd.w * 1.3 / S.rep : S.doorFlow); dd.used += S.rep; a.s = 2; a.x = dd.x; a.z = dd.z; return; }
              a.s = 3; dd.q = (dd.q || 0) + 1; return;
            }
          } else f = S.fOut;
          if (a.s === 2 && S.aT.has(c)) { a.s = 4; S.done++; S.finish[a.k] = S.t; return; }
        } else {
          const F = S.fB[a.k]; f = F.f;
          if (f[c] === 0 || F.ds.some(d => d.c === c)) { a.s = 4; S.done++; S.finish[a.k] = S.t; return; }
        }
        const nc = nextCell(G, f, c, cnt);
        if (nc === c) { a.x += (G.cx(c) - a.x) * 0.5; a.z += (G.cz(c) - a.z) * 0.5; return; }
        const tx = G.cx(nc) - a.x, tz = G.cz(nc) - a.z, L = Math.hypot(tx, tz) || 1, st = Math.min(L, v * dt);
        a.x += tx / L * st; a.z += tz / L * st;
      });
      if (S.mode === 'evac') S.doors.forEach(d => { d.maxQ = Math.max(d.maxQ, (d.q || 0) * S.rep); d.q = 0; });
      S.t += dt;
      if (S.t95 === null && S.done >= 0.95 * A.length) S.t95 = S.t;
      if (S.tAll === null && S.done >= A.length) S.tAll = S.t;
      return S.done >= A.length;
    };
    S.run = (dt, maxT) => { const lim = num(maxT, 3600); while (S.t < lim && !S.step(dt)); return S; };
    return S;
  }

  return { grid, doors, snapDoor, doorOnEdge, doorsFrom, field, evacuation, dailyFlow, inRings };
});
