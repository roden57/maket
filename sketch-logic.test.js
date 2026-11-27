const test = require('node:test');
const assert = require('node:assert/strict');
const SK = require('./sketch-logic.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
// a wobbly hand-drawn trace through the given corners, closed when asked
function trace(corners, { closed = true, step = 0.5, wobble = 0.35, seed = 7 } = {}) {
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return (s / 2147483647) - 0.5; };
  const C = closed ? corners.concat([corners[0]]) : corners, out = [];
  for (let i = 1; i < C.length; i++) {
    const [ax, az] = C[i - 1], [bx, bz] = C[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / step));
    for (let k = 0; k < n; k++) out.push([ax + (bx - ax) * k / n + rnd() * wobble, az + (bz - az) * k / n + rnd() * wobble]);
  }
  out.push(closed ? [corners[0][0] + 0.6, corners[0][1] + 0.4] : C[C.length - 1]);
  return out;
}
const rot = (P, deg, cx = 0, cz = 0) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return P.map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c]); };

test('a hand-drawn rectangle becomes an axis-aligned box with rounded sizes', () => {
  const R = SK.recognize(trace([[0, 0], [30, 0], [30, 14], [0, 14]]), { grid: 1 });
  assert.equal(R.length, 1); assert.equal(R[0].kind, 'rect');
  near(R[0].w, 30, 1.01); near(R[0].d, 14, 1.01); assert.equal(R[0].rot, 0);
  near(R[0].cx, 15, 1); near(R[0].cz, 7, 1);
});

test('a tilted rectangle keeps its angle; a nearly straight one snaps to 0', () => {
  const tilted = SK.recognize(trace(rot([[-15, -6], [15, -6], [15, 6], [-15, 6]], 30)), { grid: 1 })[0];
  assert.equal(tilted.kind, 'rect'); near(Math.abs(tilted.rot), 30, 2.5);
  const almost = SK.recognize(trace(rot([[-15, -6], [15, -6], [15, 6], [-15, 6]], 5)), { grid: 1 })[0];
  assert.equal(almost.rot, 0);
  // drawn tall (long side along z) still reads as the same rectangle
  const tall = SK.recognize(trace([[0, 0], [10, 0], [10, 30], [0, 30]]), { grid: 1 })[0];
  assert.equal(tall.rot, 0); near(tall.w, 10, 1.01); near(tall.d, 30, 1.01);
});

test('a circle', () => {
  const P = Array.from({ length: 80 }, (_, i) => { const a = i / 80 * Math.PI * 2; return [10 + Math.cos(a) * 9 + (i % 3) * 0.1, 5 + Math.sin(a) * 9]; });
  P.push([P[0][0] + 0.5, P[0][1]]);
  const R = SK.recognize(P, { grid: 1 })[0];
  assert.equal(R.kind, 'circle'); near(R.r, 9, 0.6); near(R.cx, 10, 0.5); assert.equal(R.w, R.d);
});

test('an oval stays an oval (ellipse with its own width and depth)', () => {
  const P = Array.from({ length: 80 }, (_, i) => { const a = i / 80 * Math.PI * 2; return [Math.cos(a) * 15, Math.sin(a) * 9]; });
  P.push([P[0][0] - 0.5, P[0][1] + 0.3]);
  const R = SK.recognize(P, { grid: 1 })[0];
  assert.equal(R.kind, 'circle'); near(R.w, 30, 1.01); near(R.d, 18, 1.01); assert.equal(R.rot, 0);
});

test('an L-shape becomes a squared-up polygon', () => {
  const L = [[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]];
  const R = SK.recognize(trace(L), { grid: 1 })[0];
  assert.equal(R.kind, 'poly');
  assert.equal(R.pts.length, 6);
  // every edge is axis-aligned after squaring up
  R.pts.forEach((p, i) => { const q = R.pts[(i + 1) % R.pts.length]; assert.ok(p[0] === q[0] || p[1] === q[1], JSON.stringify([p, q])); });
  near(SK.ringArea(R.pts), 30 * 10 + 10 * 20, 40);
});

test('an open stroke becomes wings: a straight line one bar, an elbow two', () => {
  const line = SK.recognize(trace([[0, 0], [40, 1]], { closed: false }), { barWidth: 12, grid: 1 });
  assert.equal(line.length, 1); assert.equal(line[0].kind, 'bar');
  near(line[0].w, 40, 1.01); assert.equal(line[0].d, 12); assert.equal(line[0].rot, 0);
  const elbow = SK.recognize(trace([[0, 0], [30, 0], [30, 25]], { closed: false }), { barWidth: 10, grid: 1 });
  assert.equal(elbow.length, 2);
  const vertical = elbow.find(b => b.w === 10);
  assert.ok(vertical && vertical.d >= 24, JSON.stringify(elbow));
});

test('tiny scribbles are ignored', () => {
  assert.deepEqual(SK.recognize([[0, 0], [1, 0.5], [0.5, 1]], {}), []);
  assert.deepEqual(SK.recognize([], {}), []);
});

test('a wobbly oval drawn straight stays straight; a tilted one keeps its tilt', () => {
  let sd = 5; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647 - .5; };
  const oval = deg => { const a0 = deg * Math.PI / 180; return Array.from({ length: 61 }, (_, i) => { const a = i / 60 * Math.PI * 2, x = Math.cos(a) * 18 + rnd() * .4, z = Math.sin(a) * 11 + rnd() * .4; return [x * Math.cos(a0) - z * Math.sin(a0), x * Math.sin(a0) + z * Math.cos(a0)]; }); };
  const st = SK.recognize(oval(0), { grid: 1 })[0];
  assert.equal(st.kind, 'circle'); assert.equal(st.rot, 0); near(st.w, 36, 1.5); near(st.d, 22, 1.5);
  const tl = SK.recognize(oval(30), { grid: 1 })[0];
  near(Math.abs(tl.rot), 30, 3);
});
