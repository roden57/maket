const test = require('node:test');
const assert = require('node:assert/strict');
const ST = require('./stl-logic.js');

// a 20 × 10 × 8 m block in scene coords (y up), made from the print-box helper then mapped back to the scene axes
const sceneBox = (x0, y0, z0, x1, y1, z1) => ST.box(x0, -z1, y0, x1, -z0, y1).map(t => t.map(([x, y, z]) => [x, z, -y]));

test('box helper is a closed outward shell', () => {
  const v = ST.volume(ST.box(0, 0, 0, 2, 3, 4));
  assert.ok(Math.abs(v - 24) < 1e-9, String(v));
});

test('scene → print: mm at 1:k, z up, centred, standing on the base plate', () => {
  const T = sceneBox(10, 0, 0, 30, 8, 10);
  assert.ok(Math.abs(ST.volume(T) - 1600) < 1e-6, 'scene shell keeps outward winding');
  const P = ST.prepare(T, { k: 500, base: 0 });
  assert.ok(Math.abs(P.size.x - 40) < 1e-9 && Math.abs(P.size.y - 20) < 1e-9 && Math.abs(P.size.z - 16) < 1e-9);
  const xs = P.tris.flat().map(p => p[0]), zs = P.tris.flat().map(p => p[2]);
  assert.ok(Math.abs(Math.min(...xs) + 20) < 1e-9 && Math.abs(Math.min(...zs)) < 1e-9);
  assert.ok(Math.abs(ST.volume(P.tris) - 40 * 20 * 16) < 1e-6);
  const B = ST.prepare(T, { k: 500, base: 3, margin: 4 });
  assert.equal(B.tris.length, 24);
  assert.ok(Math.abs(B.size.x - 48) < 1e-9 && Math.abs(B.size.z - 19) < 1e-9);
  assert.ok(Math.abs(Math.min(...B.tris.slice(12).flat().map(p => p[2])) - 3) < 1e-9, 'masses sit on the plate');
});

test('binary STL layout', () => {
  const T = ST.box(0, 0, 0, 1, 1, 1), buf = ST.binary(T, 'تصميم test');
  assert.equal(buf.byteLength, 84 + 50 * 12);
  const dv = new DataView(buf);
  assert.equal(dv.getUint32(80, true), 12);
  assert.equal(String.fromCharCode(dv.getUint8(0)), ' ');          // Arabic dropped from the ASCII header
  const n = [0, 4, 8].map(o => dv.getFloat32(84 + o, true));       // first facet: bottom face → normal −z
  assert.deepEqual(n.map(v => Math.round(v)), [0, 0, -1]);
});

test('fit scale for a printer bed', () => {
  assert.equal(ST.fitScale({ x: 100, y: 80, z: 20 }, { x: 220, y: 220, z: 250 }), 500);
  assert.equal(ST.fitScale({ x: 40, y: 30, z: 10 }, { x: 220, y: 220 }), 200);
  assert.equal(ST.fitScale({ x: 5000, y: 10, z: 1 }, { x: 200, y: 200 }), 2000);
});
