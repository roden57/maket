const test = require('node:test');
const assert = require('node:assert/strict');
const VW = require('./view-logic.js');

const sq = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
const P = (bi, x, z, w, d, h) => ({ bi, y0: 0, y1: h, rings: [sq(x, z, w, d)] });

test('ray stops at the first wall tall enough', () => {
  const E = VW.edgesOf([P(0, 20, 0, 4, 40, 10)]);
  assert.ok(Math.abs(VW.rayDist(E, 0, 0, 5, 1, 0, 100) - 18) < 1e-9);
  assert.equal(VW.rayDist(E, 0, 0, 12, 1, 0, 100), 100, 'above the roof: sees over it');
  assert.equal(VW.rayDist(E, 0, 0, 5, -1, 0, 100), 100);
});

test('samples sit on every floor of the outer wall, normals pointing out', () => {
  const S = VW.samples([P(0, 0, 0, 20, 10, 8)], { fh: 4, spacing: 5 });
  assert.equal(S.length, (4 + 2 + 4 + 2) * 2);
  S.forEach(s => assert.ok(s.x * s.nx + s.z * s.nz > 0));
});

test('a facade facing a close neighbour has a poor view; the open side a good one', () => {
  const me = P(0, 0, 0, 20, 10, 8), wall = P(1, 0, 14, 60, 4, 20);   // neighbour 9 m south of my south wall
  const R = VW.facadeViews([me], [me, wall], { fh: 4, spacing: 5, max: 100, good: 40 });
  const south = R.pts.filter(p => p.nz > 0.9), north = R.pts.filter(p => p.nz < -0.9);
  const avg = A => A.reduce((s, p) => s + p.d, 0) / A.length;
  assert.ok(avg(south) < 20, String(avg(south)));
  assert.ok(avg(north) > 90, String(avg(north)));
  assert.ok(R.byBlock[0].good > 0 && R.byBlock[0].good < R.byBlock[0].n);
  assert.ok(R.overall > 0 && R.overall < 1);
});

test('important view: only walls facing that bearing with a clear line see it', () => {
  const me = P(0, 0, 0, 20, 10, 8);
  const west = VW.facadeViews([me], [me], { fh: 4, spacing: 5, target: 270 });
  assert.ok(west.pts.filter(p => p.sees).every(p => p.nx < -0.9));
  assert.ok(west.seesAll > 0);
  const blocked = VW.facadeViews([me], [me, P(1, -20, 0, 4, 40, 20)], { fh: 4, spacing: 5, target: 270 });
  assert.equal(blocked.seesAll, 0);
  assert.equal(Math.round(VW.bearingOf(1, 0)), 90); assert.equal(Math.round(VW.bearingOf(0, -1)), 0);
});

test('isovist: open field vs between two walls', () => {
  const open = VW.isovist([], 0, 0, { max: 50, rays: 360 });
  assert.ok(Math.abs(open.area - Math.PI * 2500) / (Math.PI * 2500) < 0.01);
  assert.equal(open.open, 1);
  const tight = VW.isovist([P(0, -6, 0, 2, 200, 10), P(1, 6, 0, 2, 200, 10)], 0, 0, { max: 50 });
  assert.ok(tight.area < 1200 && tight.area > 400, String(tight.area));
  assert.ok(tight.open < 0.3);
  assert.equal(VW.ramp(0).slice(0, 6), 'hsl(0,'); assert.equal(VW.ramp(1).slice(0, 8), 'hsl(120,');
});
