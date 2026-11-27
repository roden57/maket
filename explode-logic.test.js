const test = require('node:test');
const assert = require('node:assert/strict');
const EX = require('./explode-logic.js');

const sq = (x, z, s) => [[[x - s, z - s], [x + s, z - s], [x + s, z + s], [x - s, z + s]]];
const opts = extra => Object.assign({ fh: 4, gap: 6, ringsOf: b => sq(b.x, b.z, 5) }, extra || {});

test('every floor becomes a plate and same levels line up across masses', () => {
  const B = [{ x: 0, z: 0, f: 3, y0: 0 }, { x: 20, z: 0, f: 2, y0: 0 }];
  const P = EX.plan(B, opts());
  assert.equal(P.slabs.length, 5);
  assert.deepEqual(P.levels.map(l => [l.level, l.y, l.count]), [[0, 0, 2], [1, 10, 2], [2, 20, 1]]);
  const s = P.slabs.find(s => s.bi === 0 && s.k === 2);
  assert.equal(s.y0, 20); assert.ok(Math.abs(s.y1 - 23.4) < 1e-9);
  assert.equal(P.height, s.y1);
});

test('a raised mass joins the level it starts at; excluded masses are skipped', () => {
  const B = [{ x: 0, z: 0, f: 1, y0: 8 }, { x: 9, z: 9, f: 4, y0: 0, skip: true }];
  const P = EX.plan(B, opts({ include: b => !b.skip }));
  assert.equal(P.slabs.length, 1);
  assert.equal(P.slabs[0].level, 2);
  assert.equal(P.slabs[0].y0, 20);
});

test('gap 0 gives the plain stack; per-floor rings (step-backs) are used', () => {
  const B = [{ x: 0, z: 0, f: 3, y0: 0 }];
  const P = EX.plan(B, opts({ gap: 0, plate: 1, ringsOf: (b, k) => sq(0, 0, 10 - k * 2) }));
  assert.deepEqual(P.slabs.map(s => [s.y0, s.y1]), [[0, 4], [4, 8], [8, 12]]);
  assert.equal(P.slabs[2].rings[0][1][0], 6);
});

test('guides run from the lowest plate top to the highest plate bottom', () => {
  const P = EX.plan([{ x: 0, z: 0, f: 3, y0: 0 }, { x: 30, z: 0, f: 1, y0: 0 }], opts());
  const G = EX.guides(P);
  assert.equal(G.length, 4);
  G.forEach(g => { assert.ok(Math.abs(g[2] - 3.4) < 1e-9); assert.equal(g[3], 20); });
});
