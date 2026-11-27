const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('./night-logic.js');

const sq = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

test('windows sit on every floor of every wall, facing outwards', () => {
  const P = [{ bi: 0, y0: 0, y1: 12, rings: [sq(0, 0, 36, 18)] }];
  const W = N.windows(P, { fh: 4, spacing: 3.6, litRatio: 0.5, seed: 1 });
  // long walls: 10 windows, short: 5 → 30 per floor × 3 floors
  assert.equal(W.length, 90);
  W.forEach(w => {
    const out = Math.abs(w.x) * Math.abs(w.nx) + Math.abs(w.z) * Math.abs(w.nz);
    assert.ok(Math.sign(w.x) === Math.sign(w.nx) || w.nx === 0);
    assert.ok(Math.sign(w.z) === Math.sign(w.nz) || w.nz === 0);
    assert.ok(out > 8.9);
    assert.ok(w.y > 0 && w.y < 12);
  });
  assert.deepEqual([...new Set(W.map(w => Math.round(w.y * 10) / 10))].sort((a, b) => a - b), [2.2, 6.2, 10.2]);
});

test('lit share follows the ratio and is repeatable', () => {
  const P = [{ bi: 0, y0: 0, y1: 40, rings: [sq(0, 0, 80, 40)] }];
  const a = N.windows(P, { litRatio: 0.3, seed: 4 }), b = N.windows(P, { litRatio: 0.3, seed: 4 });
  const share = a.filter(w => w.lit).length / a.length;
  assert.ok(share > 0.22 && share < 0.38, String(share));
  assert.deepEqual(a.map(w => w.lit), b.map(w => w.lit));
  assert.equal(N.windows(P, { litRatio: 0 }).filter(w => w.lit).length, 0);
  assert.equal(N.windows([{ ...P[0], ratio: 1 }], { litRatio: 0 }).filter(w => w.lit).length, a.length);
});

test('courtyard walls face into the courtyard; pools sit outside ground masses only', () => {
  const P = [{ bi: 0, y0: 0, y1: 4, rings: [sq(0, 0, 40, 40), sq(0, 0, 16, 16)] }, { bi: 1, y0: 8, y1: 12, rings: [sq(60, 0, 10, 10)] }];
  const inner = N.windows(P, { fh: 4 }).filter(w => w.bi === 0 && Math.abs(w.x) < 9 && Math.abs(w.z) < 9);
  assert.ok(inner.length > 0);
  inner.forEach(w => assert.ok(w.x * w.nx + w.z * w.nz < 0, 'faces the court centre'));
  const pl = N.pools(P, {});
  assert.ok(pl.length > 0 && pl.every(p => p.bi === 0 && (Math.abs(p.x) > 20 || Math.abs(p.z) > 20)));
});
