(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_NIGHT = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Night view: where the windows go on every wall of every floor, which ones are lit, and warm light pools on the
  // ground around the buildings. Input prisms: [{bi, y0, y1, rings:[outer, holes...] (world x,z), ratio?}] (holes' walls
  // face into the hole). Deterministic for a seed.

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  function hash(a, b, c, d, s) { let h = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ (d * 2654435761) ^ (s * 374761393); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

  /** each wall edge with its outward normal: [{bi, ring, e, ax, az, bx, bz, nx, nz, len, y0, y1, ratio}] */
  function walls(prisms) {
    const out = [];
    (prisms || []).forEach(pr => {
      (pr.rings || []).forEach((R, k) => {
        if (!R || R.length < 3) return;
        let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * (R[j][1] + R[i][1]);
        const flip = (a > 0) !== (k === 0);
        for (let i = 0; i < R.length; i++) {
          const p = R[i], q = R[(i + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (L < 0.5) continue;
          let nx = (q[1] - p[1]) / L, nz = -(q[0] - p[0]) / L; if (flip) { nx = -nx; nz = -nz; }
          out.push({ bi: pr.bi, ring: k, e: i, ax: p[0], az: p[1], bx: q[0], bz: q[1], nx, nz, len: L, y0: pr.y0, y1: pr.y1, ratio: pr.ratio });
        }
      });
    });
    return out;
  }

  /**
   * windows: [{x,y,z (centre, 0.06 m out of the wall), nx,nz, w,h, lit, warm (0..1), bi}]
   * opts: fh, spacing (m between window centres, 3.6), litRatio (0..1), seed, ground (windows on the ground floor too)
   */
  function windows(prisms, opts) {
    const o = opts || {}, fh = Math.max(2, num(o.fh, 4)), sp = Math.max(1.5, num(o.spacing, 3.6)), seed = num(o.seed, 1) | 0;
    const out = [];
    walls(prisms).forEach(W => {
      const H = W.y1 - W.y0, nf = Math.max(0, Math.floor(H / fh + 0.25));
      const n = Math.floor(W.len / sp);
      if (!nf || n < 1) return;
      const ww = Math.min(sp * 0.55, 2.4), wh = fh * 0.48, ratio = num(W.ratio, num(o.litRatio, 0.65));
      for (let f = 0; f < nf; f++) {
        const yc = W.y0 + f * fh + fh * 0.55;
        if (yc + wh / 2 > W.y1 - 0.2) continue;
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n, r = hash(W.bi, W.ring * 1000 + W.e, k, f, seed);
          out.push({ bi: W.bi, x: W.ax + (W.bx - W.ax) * t + W.nx * 0.06, z: W.az + (W.bz - W.az) * t + W.nz * 0.06, y: yc, nx: W.nx, nz: W.nz, w: ww, h: wh,
            lit: r < ratio, warm: hash(W.bi, W.e, k, f, seed + 1) });
        }
      }
    });
    return out;
  }

  /** soft light pools on the ground in front of the walls: [{x, z, r, bi}] about every `every` metres */
  function pools(prisms, opts) {
    const o = opts || {}, every = Math.max(4, num(o.every, 14)), r = num(o.radius, 4.5), out = [];
    walls((prisms || []).filter(p => num(p.y0, 0) < 0.5)).forEach(W => {
      if (W.ring !== 0) return;
      const n = Math.max(1, Math.round(W.len / every));
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; out.push({ bi: W.bi, x: W.ax + (W.bx - W.ax) * t + W.nx * r * 0.55, z: W.az + (W.bz - W.az) * t + W.nz * r * 0.55, r }); }
    });
    return out;
  }

  return { walls, windows, pools };
});
