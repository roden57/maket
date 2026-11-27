const test = require('node:test');
const assert = require('node:assert/strict');
const LZ = require('./laser-logic.js');

const sq = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

test('layers follow the sheet thickness at the model scale', () => {
  // 12 m tall at 1:200 with 3 mm sheets → 0.6 m per layer → 20 layers
  const S = LZ.slice([{ bi: 0, name: 'A', y0: 0, y1: 12, rings: [sq(0, 0, 40, 20)] }], { k: 200, t: 3 });
  assert.equal(S.pieces.length, 20);
  assert.ok(Math.abs(S.mPerLayer - 0.6) < 1e-9);
  const b = LZ.bbox(S.pieces[0].rings);
  assert.ok(Math.abs(b.w - 200) < 1e-6 && Math.abs(b.h - 100) < 1e-6);   // 40 m → 200 mm, 20 m → 100 mm
  assert.equal(S.pieces[0].label, '1-1'); assert.equal(S.pieces[19].label, '1-20');
});

test('step-backs and courtyards: each layer takes its own tier, holes stay, the next smaller outline is engraved', () => {
  const P = [
    { bi: 3, y0: 0, y1: 4, rings: [sq(0, 0, 30, 30), sq(0, 0, 10, 10)] },
    { bi: 3, y0: 4, y1: 8, rings: [sq(0, 0, 20, 20)] },
  ];
  const S = LZ.slice(P, { k: 500, t: 4 });                  // 2 m per layer → 4 layers
  assert.equal(S.pieces.length, 4);
  assert.equal(S.pieces[0].rings.length, 2);                // courtyard hole cut
  assert.equal(S.pieces[1].engrave.length, 1);              // the step-back above is engraved on the last ground-tier layer
  assert.equal(S.pieces[0].engrave.length, 0);              // same outline above: nothing to engrave
  assert.equal(LZ.bbox(S.pieces[3].rings).w, 40);           // 20 m → 40 mm
});

test('a base plate with the footprints engraved', () => {
  const S = LZ.slice([{ bi: 0, y0: 0, y1: 4, rings: [sq(10, 0, 20, 10)] }], { k: 500, t: 3, site: { w: 100, d: 60 } });
  const base = S.pieces.find(p => p.base);
  assert.ok(base);
  assert.deepEqual(LZ.bbox(base.rings), { x0: 0, y0: 0, x1: 200, y1: 120, w: 200, h: 120 });
  const f = LZ.bbox(base.engrave);
  assert.ok(Math.abs(f.x0 - 100) < 1e-6 && Math.abs(f.w - 40) < 1e-6);
});

test('packing keeps pieces inside the bed and apart; too-big pieces are reported', () => {
  const P = [];
  for (let i = 0; i < 30; i++) P.push({ bi: i, y0: 0, y1: 0.6, rings: [sq(0, 0, 20 + (i % 5) * 4, 16)] });
  const S = LZ.slice(P, { k: 200, t: 3 });
  const K = LZ.pack(S.pieces, { W: 300, H: 200, gap: 4 });
  assert.equal(K.tooBig.length, 0);
  assert.ok(K.sheets.length >= 2);
  K.sheets.forEach(sh => {
    const boxes = sh.items.map(({ p, ox, oy }) => { const b = LZ.bbox(p.rings); return { x0: b.x0 + ox, y0: b.y0 + oy, x1: b.x1 + ox, y1: b.y1 + oy }; });
    boxes.forEach(b => assert.ok(b.x0 >= 0 && b.y0 >= 0 && b.x1 <= 300 && b.y1 <= 200));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], c = boxes[j];
      assert.ok(a.x1 <= c.x0 || c.x1 <= a.x0 || a.y1 <= c.y0 || c.y1 <= a.y0, 'no overlap');
    }
  });
  assert.equal(K.sheets.reduce((s, sh) => s + sh.items.length, 0), 30);
  const big = LZ.pack(LZ.slice([{ bi: 0, y0: 0, y1: 0.6, rings: [sq(0, 0, 200, 10)] }], { k: 200, t: 3 }).pieces, { W: 300, H: 200 });
  assert.equal(big.tooBig.length, 1);
});

test('SVG and DXF carry cut (red) and engrave (blue) with labels', () => {
  const S = LZ.slice([{ bi: 0, y0: 0, y1: 1.2, rings: [sq(0, 0, 20, 10), sq(0, 0, 4, 4)] }], { k: 200, t: 3 });
  const K = LZ.pack(S.pieces, { W: 300, H: 200 });
  const s = LZ.svg(K.sheets[0], 300, 200);
  assert.match(s, /width="300mm"/); assert.match(s, /stroke="#ff0000"/); assert.match(s, />1-1</);
  const d = LZ.dxf(K);
  assert.match(d, /\nCUT\n70\n0\n62\n1\n/); assert.match(d, /\nENGRAVE\n70\n0\n62\n5\n/);
  assert.equal((d.match(/\nPOLYLINE\n8\nCUT\n/g) || []).length, 4);   // 2 pieces × (outline + hole)
  assert.match(d, /\n1\n1-2\n/);
  const st = LZ.stats(K);
  assert.equal(st.pieces, 2); assert.ok(st.cutM > 0.6);
});
