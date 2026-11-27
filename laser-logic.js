(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_LASER = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Laser-cut model kit: the masses are sliced into layers of the sheet thickness at the model scale, every layer
  // becomes a piece (outline + courtyard holes to CUT, its label and the outline of the layer above to ENGRAVE),
  // plus a base plate with the footprints engraved. Pieces are packed on laser-bed sheets; output SVG (one per sheet)
  // and one DXF. Units in the output: millimetres. Colours: red = cut, blue = engrave (the usual laser convention).

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const ringArea = R => { let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] + R[i][0]) * (R[j][1] - R[i][1]); return a / 2; };
  const bbox = rings => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; rings.forEach(R => R.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); })); return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; };
  const same = (A, B) => A && B && A.length === B.length && A.every((R, i) => R.length === B[i].length && R.every((p, j) => Math.abs(p[0] - B[i][j][0]) < 1e-6 && Math.abs(p[1] - B[i][j][1]) < 1e-6));

  /**
   * pieces. prisms: [{bi, name, y0, y1, rings (world metres x,z)}]; opts: k (scale 1:k), t (sheet mm), site {w,d} for the base.
   * Each layer i of a block covers model height [i·t, (i+1)·t] mm; it takes the outline of the prism at the middle of it.
   * returns {pieces:[{id, bi, name, layer, rings (mm, piece-local, y down), label, engrave:[rings]}], layersMax, mPerLayer}
   */
  function slice(prisms, opts) {
    const o = opts || {}, k = Math.max(1, num(o.k, 200)), t = Math.max(0.5, num(o.t, 3)), mPerLayer = t * k / 1000;
    const toMM = m => m * 1000 / k, by = {}, pieces = [];
    (prisms || []).forEach(p => { (by[p.bi] = by[p.bi] || []).push(p); });
    let layersMax = 0, no = 0;
    Object.keys(by).sort((a, b) => a - b).forEach(bi => {
      const P = by[bi], top = Math.max(...P.map(p => p.y1)), bot = Math.min(...P.map(p => p.y0));
      const first = Math.floor(bot / mPerLayer + 1e-6), last = Math.ceil(top / mPerLayer - 0.5);   // keep a layer if its middle is inside
      no++;
      const layers = [];
      for (let L = first; L < last; L++) {
        const y = (L + 0.5) * mPerLayer, pr = P.find(p => y >= p.y0 - 1e-6 && y < p.y1);
        if (!pr) continue;
        layers.push({ L, rings: pr.rings });
      }
      layers.forEach((ly, i) => {
        // world (x, z) → sheet (x, y): z points south = down on the sheet, so north stays up
        const R = ly.rings.map(r => r.map(([x, z]) => [toMM(x), toMM(z)]));
        const nx = layers[i + 1] ? layers[i + 1].rings.map(r => r.map(([x, z]) => [toMM(x), toMM(z)])) : null;
        const b = bbox([R[0]]), sh = ([x, y]) => [+(x - b.x0).toFixed(3), +(y - b.y0).toFixed(3)];
        const label = `${no}-${i + 1}`;
        pieces.push({ id: pieces.length, bi: +bi, name: P[0].name || '', layer: i + 1, layers: layers.length, label,
          rings: R.map(r => r.map(sh)), engrave: nx && !same(nx, ly.rings.map(r => r.map(([x, z]) => [toMM(x), toMM(z)]))) ? nx.map(r => r.map(sh)) : [] });
      });
      layersMax = Math.max(layersMax, layers.length);
    });
    // base plate: the site, with every footprint engraved
    if (o.site && o.site.w && o.site.d) {
      const W = toMM(o.site.w), D = toMM(o.site.d), sh = ([x, y]) => [+(x + W / 2).toFixed(3), +(y + D / 2).toFixed(3)];
      const foot = Object.keys(by).map(bi => { const p = by[bi].slice().sort((a, b) => a.y0 - b.y0)[0]; return p.rings[0].map(([x, z]) => sh([toMM(x), toMM(z)])); });
      pieces.push({ id: pieces.length, bi: -1, name: 'base', layer: 0, layers: 0, label: 'BASE', rings: [[[0, 0], [W, 0], [W, D], [0, D]]], engrave: foot, base: true });
    }
    return { pieces, layersMax, mPerLayer };
  }

  /** shelf packing on sheets W×H mm with a gap; pieces too big for a sheet are reported in `tooBig` */
  function pack(pieces, opts) {
    const o = opts || {}, W = num(o.W, 600), H = num(o.H, 400), g = num(o.gap, 4), m = num(o.margin, 5);
    const items = pieces.map(p => ({ p, b: bbox(p.rings) })).sort((a, b) => b.b.h - a.b.h || b.b.w - a.b.w);
    const sheets = [], tooBig = [];
    let cur = null;
    const fresh = () => { cur = { items: [], x: m, y: m, rowH: 0 }; sheets.push(cur); };
    items.forEach(it => {
      const w = it.b.w, h = it.b.h;
      if (w > W - 2 * m || h > H - 2 * m) { tooBig.push(it.p); return; }
      if (!cur) fresh();
      if (cur.x + w > W - m) { cur.x = m; cur.y += cur.rowH + g; cur.rowH = 0; }
      if (cur.y + h > H - m) { fresh(); }
      cur.items.push({ p: it.p, ox: cur.x - it.b.x0, oy: cur.y - it.b.y0 });
      cur.x += w + g; cur.rowH = Math.max(cur.rowH, h);
    });
    return { sheets: sheets.map(s => ({ items: s.items })), tooBig, W, H };
  }

  const pathD = (R, ox, oy) => R.map((p, i) => (i ? 'L' : 'M') + (p[0] + ox).toFixed(2) + ' ' + (p[1] + oy).toFixed(2)).join(' ') + ' Z';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function labelPos(p) { const R = p.rings[0], b = bbox([R]); return [b.x0 + b.w / 2, b.y0 + b.h / 2]; }

  function svg(sheet, W, H, opts) {
    const o = opts || {}, fs = num(o.fontMM, 3);
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">\n`;
    s += `<rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="#999" stroke-width="0.2" stroke-dasharray="2 2"/>\n`;
    sheet.items.forEach(({ p, ox, oy }) => {
      s += `<path d="${p.rings.map(R => pathD(R, ox, oy)).join(' ')}" fill="none" stroke="#ff0000" stroke-width="0.1"/>\n`;
      p.engrave.forEach(R => { s += `<path d="${pathD(R, ox, oy)}" fill="none" stroke="#0000ff" stroke-width="0.1"/>\n`; });
      const [lx, ly] = labelPos(p);
      s += `<text x="${(lx + ox).toFixed(2)}" y="${(ly + oy + fs * 0.35).toFixed(2)}" font-family="Arial" font-size="${fs}" fill="#0000ff" text-anchor="middle">${esc(p.label)}</text>\n`;
    });
    return s + '</svg>\n';
  }

  /** one DXF (R12, mm) with all sheets side by side; layers CUT (red) and ENGRAVE (blue), each sheet framed on SHEET */
  function dxf(packed, opts) {
    const o = opts || {}, fs = num(o.fontMM, 3), W = packed.W, H = packed.H, gap = 20;
    const L = (layer, R, ox, oy) => { let e = `0\nPOLYLINE\n8\n${layer}\n66\n1\n70\n1\n10\n0\n20\n0\n30\n0\n`; R.forEach(([x, y]) => { e += `0\nVERTEX\n8\n${layer}\n10\n${(x + ox).toFixed(3)}\n20\n${(H - (y + oy)).toFixed(3)}\n30\n0\n`; }); return e + '0\nSEQEND\n8\n' + layer + '\n'; };
    let ents = '';
    packed.sheets.forEach((sh, si) => {
      const ox0 = si * (W + gap);
      ents += L('SHEET', [[0, 0], [W, 0], [W, H], [0, H]], ox0, 0);
      sh.items.forEach(({ p, ox, oy }) => {
        p.rings.forEach(R => { ents += L('CUT', R, ox0 + ox, oy); });
        p.engrave.forEach(R => { ents += L('ENGRAVE', R, ox0 + ox, oy); });
        const [lx, ly] = labelPos(p);
        ents += `0\nTEXT\n8\nENGRAVE\n10\n${(ox0 + ox + lx).toFixed(3)}\n20\n${(H - (oy + ly) - fs / 2).toFixed(3)}\n30\n0\n40\n${fs}\n1\n${p.label}\n72\n1\n11\n${(ox0 + ox + lx).toFixed(3)}\n21\n${(H - (oy + ly) - fs / 2).toFixed(3)}\n31\n0\n`;
      });
    });
    const layers = [['CUT', 1], ['ENGRAVE', 5], ['SHEET', 8]];
    return '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n3\n' +
      layers.map(([n, c]) => `0\nLAYER\n2\n${n}\n70\n0\n62\n${c}\n6\nCONTINUOUS\n`).join('') + '0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n' + ents + '0\nENDSEC\n0\nEOF\n';
  }

  /** totals for the UI: pieces, sheets, cut length (m) */
  function stats(packed) {
    let cut = 0, n = 0;
    packed.sheets.forEach(s => s.items.forEach(({ p }) => { n++; p.rings.forEach(R => R.forEach((q, i) => { const r = R[(i + 1) % R.length]; cut += Math.hypot(r[0] - q[0], r[1] - q[1]); })); }));
    return { pieces: n, sheets: packed.sheets.length, cutM: cut / 1000, tooBig: packed.tooBig.length };
  }

  return { slice, pack, svg, dxf, stats, ringArea, bbox };
});
