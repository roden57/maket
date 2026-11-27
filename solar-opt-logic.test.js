const test = require('node:test');
const assert = require('node:assert/strict');
const SO = require('./solar-opt-logic.js');

const site = { lat: 33.35, lon: 44.39, tz: 3, north: 0, w: 200, d: 200 };
const ring = b => { const a = (b.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), W = b.w / 2, D = b.d / 2;
  return [[-W, -D], [W, -D], [W, D], [-W, D]].map(([lx, lz]) => [b.x + lx * c - lz * s, b.z + lx * s + lz * c]); };
const opts = (blocks, extra) => Object.assign({
  fh: 4, site, spacing: 4,
  movable: blocks.map((b, i) => i).filter(i => blocks[i].mat !== 'context'),
  prismsOf: B => B.map((b, i) => (b.mat === 'context' ? null : { bi: i, y0: 0, y1: b.f * 4, rings: [ring(b)] })).filter(Boolean),
  outlineOf: ring, floorArea: b => b.w * b.d,
}, extra || {});
const box = (x, z, w, d, f, rot, mat) => ({ shape: 'box', mat: mat || 'white', x, z, w, d, f, y0: 0, rot: rot || 0 });

test('a long block facing north-south gets less summer wall sun than one facing east-west', () => {
  const ns = [box(0, 0, 60, 12, 3)];       // long faces look north and south
  const ew = [box(0, 0, 12, 60, 3)];       // long faces look east and west
  const a = SO.evaluate(ns, opts(ns)).summer, b = SO.evaluate(ew, opts(ew)).summer;
  assert.ok(a < b * 0.85, `${a} < ${b}`);
  const r = SO.evaluate(ew, opts(ew));
  assert.ok(r.byFace.E + r.byFace.W > r.byFace.N + r.byFace.S);
});

test('a neighbour standing in front of a wall shades it', () => {
  const alone = [box(0, 0, 12, 40, 3)], shaded = [box(0, 0, 12, 40, 3), box(-14, 0, 6, 40, 6, 0, 'context')];
  const a = SO.evaluate(alone, opts(alone)), b = SO.evaluate(shaded, opts(shaded));
  assert.ok(b.byFace.W < a.byFace.W * 0.6, `${b.byFace.W} < ${a.byFace.W}`);
});

test('turning the project finds a better orientation', async () => {
  const B = [box(0, 0, 12, 60, 3)];
  const r = await SO.optimize(B, opts(B, { modes: { orient: true, turn: false, floors: false } }));
  assert.ok(r.after.total < r.before.total * 0.9);
  assert.equal(r.changes[0].k, 'orient');
  assert.equal(B[0].rot, 0, 'input untouched');
});

test('moves that leave the plot or create overlaps are rejected', async () => {
  const tight = { ...site, w: 62, d: 62 };
  const B = [box(0, 0, 12, 60, 3)];
  const r = await SO.optimize(B, opts(B, { site: tight, modes: { orient: true, turn: true, floors: false } }));
  r.blocks.forEach(b => ring(b).forEach(([x, z]) => { assert.ok(Math.abs(x) <= 31.01 && Math.abs(z) <= 31.01); }));
  const C = [box(0, 0, 12, 40, 3), box(13, 0, 12, 40, 3)];
  const q = await SO.optimize(C, opts(C, { modes: { orient: false, turn: true, floors: false } }));
  assert.ok(!SO.overlaps(ring(q.blocks[0]), ring(q.blocks[1])));
});

test('moving floors keeps the total floor area within 3 %', async () => {
  const B = [box(-30, 0, 12, 30, 4), box(30, 0, 12, 30, 4), box(0, 40, 30, 12, 4), box(0, -40, 30, 12, 4)];
  const r = await SO.optimize(B, opts(B, { modes: { orient: false, turn: false, floors: true } }));
  assert.ok(Math.abs(r.gfaAfter - r.gfaBefore) / r.gfaBefore <= 0.03);
  assert.ok(r.after.total <= r.before.total + 1e-6);
  r.blocks.forEach(b => assert.ok(b.f >= 1));
});

test('overlap test: touching edges do not count, crossing does', () => {
  const A = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(SO.overlaps(A, [[10, 0], [20, 0], [20, 10], [10, 10]]), false);
  assert.equal(SO.overlaps(A, [[5, 5], [15, 5], [15, 15], [5, 15]]), true);
  assert.equal(SO.overlaps(A, [[2, 2], [4, 2], [4, 4], [2, 4]]), true);
});
