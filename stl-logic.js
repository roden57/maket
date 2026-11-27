(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_STL = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 3D-print export: scene triangles (metres, y up) → millimetres at 1:k, z up, standing on a base plate, as binary STL.
  // Every mass is its own closed shell; slicers (Cura, PrusaSlicer, Bambu) merge overlapping shells of one file.

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

  /** box as 12 outward-facing triangles (already in print coords, z up) */
  function box(x0, y0, z0, x1, y1, z1) {
    const p = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    return f.map(t => t.map(i => p[i].slice()));
  }

  /**
   * scene triangles [[x,y,z]×3] (metres, y up, z south) → print triangles in mm (z up, north = +y), the model's
   * footprint centred on 0,0 and its lowest point on z = base. opts: k, base (plate mm, 0 = none), margin (mm around)
   * returns {tris, size:{x,y,z} mm, box}
   */
  function prepare(tris, opts) {
    const o = opts || {}, s = 1000 / Math.max(1, num(o.k, 500)), base = Math.max(0, num(o.base, 3)), mg = Math.max(0, num(o.margin, 4));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const T = tris.map(t => t.map(([x, y, z]) => { const p = [x * s, -z * s, y * s]; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); return p; }));
    if (!T.length) return { tris: [], size: { x: 0, y: 0, z: 0 } };
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, dz = base - z0;
    T.forEach(t => t.forEach(p => { p[0] -= cx; p[1] -= cy; p[2] += dz; }));
    let out = T;
    const hx = (x1 - x0) / 2 + mg, hy = (y1 - y0) / 2 + mg;
    if (base > 0) out = box(-hx, -hy, 0, hx, hy, base + 0.01).concat(T);    // tiny overlap so the masses fuse with the plate
    const size = base > 0 ? { x: 2 * hx, y: 2 * hy, z: z1 - z0 + base } : { x: x1 - x0, y: y1 - y0, z: z1 - z0 };
    return { tris: out, size };
  }

  function normal(t) {
    const ux = t[1][0] - t[0][0], uy = t[1][1] - t[0][1], uz = t[1][2] - t[0][2], vx = t[2][0] - t[0][0], vy = t[2][1] - t[0][1], vz = t[2][2] - t[0][2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  }

  /** binary STL (ArrayBuffer) */
  function binary(tris, name) {
    const n = tris.length, buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf);
    const head = String(name || 'Maket model').replace(/[^\x20-\x7E]/g, '').slice(0, 79);
    for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
    dv.setUint32(80, n, true);
    let o = 84;
    tris.forEach(t => {
      const nn = normal(t);
      for (let k = 0; k < 3; k++) { dv.setFloat32(o, nn[k], true); o += 4; }
      for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) { dv.setFloat32(o, t[v][k], true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    });
    return buf;
  }

  /** signed volume (mm³) — positive for closed, outward-wound shells */
  function volume(tris) {
    let v = 0;
    tris.forEach(([a, b, c]) => { v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; });
    return v;
  }

  /** biggest round scale (from the list) that fits the printer bed: k such that the footprint fits bed (mm) */
  function fitScale(sizeM, bed, list) {
    const L = (list || [100, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000]).slice().sort((a, b) => a - b);
    const need = Math.max(sizeM.x * 1000 / bed.x, sizeM.y * 1000 / bed.y, sizeM.z * 1000 / (bed.z || Infinity));
    return L.find(k => k >= need) || L[L.length - 1];
  }

  return { box, prepare, binary, volume, normal, fitScale };
});
