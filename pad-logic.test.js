const test = require('node:test');
const assert = require('node:assert/strict');
const PD = require('./pad-logic.js');

const wobblyRect = (x0, z0, x1, z1, close = true) => {
  const P = [], push = (x, z) => P.push([x + Math.sin(P.length) * 0.05, z + Math.cos(P.length) * 0.05]);
  for (let x = x0; x <= x1; x += 0.5) push(x, z0);
  for (let z = z0; z <= z1; z += 0.5) push(x1, z);
  for (let x = x1; x >= x0; x -= 0.5) push(x, z1);
  for (let z = z1; z >= z0 + (close ? 0.6 : 4); z -= 0.5) push(x0, z);
  return P;
};

test('simplify keeps the shape with far fewer points', () => {
  const P = wobblyRect(0, 0, 20, 10), S = PD.simplify(P, 0.3);
  assert.ok(S.length < 12 && S.length >= 4, String(S.length));
  assert.deepEqual(S[0], [+P[0][0].toFixed(3), +P[0][1].toFixed(3)]);
  assert.ok(Math.abs(PD.length(S) - PD.length(P)) / PD.length(P) < 0.05);
});

test('hit, eraser and lasso pick the right strokes', () => {
  const st = [{ pts: [[0, 0], [10, 0]], w: 0.3 }, { pts: [[0, 5], [10, 5]], w: 0.3 }, { pts: [[30, 30], [32, 32]], w: 0.3 }];
  assert.equal(PD.hit(st, 5, 0.4, 1), 0);
  assert.equal(PD.hit(st, 5, 4.6, 1), 1);
  assert.equal(PD.hit(st, 5, 2.5, 1), -1);
  assert.deepEqual(PD.touched(st, 5, 2.5, 2.6), [0, 1]);
  assert.deepEqual(PD.lasso(st, [[-1, -1], [11, -1], [11, 6], [-1, 6]]), [0, 1]);
  assert.deepEqual(PD.lasso(st, [[-1, -1], [5, -1], [5, 6], [-1, 6]]), [], 'half inside is not enough');
});

test('outline: a closed hand-drawn loop, an open road, several strokes chained, otherwise the hull', () => {
  const loop = PD.outline([{ pts: wobblyRect(0, 0, 20, 10) }]);
  assert.equal(loop.closed, true);
  const xs = loop.pts.map(p => p[0]); assert.ok(Math.min(...xs) < 0.2 && Math.max(...xs) > 19.8);
  const road = PD.outline([{ pts: [[0, 0], [50, 0], [50, 30]] }]);
  assert.equal(road.closed, false); assert.equal(road.pts.length, 3);
  const four = PD.outline([{ pts: [[0, 0], [20, 0]] }, { pts: [[0, 10.5], [0, 0.5]] }, { pts: [[20, 10], [0, 10]] }, { pts: [[20.4, 0.3], [20, 10]] }]);
  assert.equal(four.closed, true); assert.equal(four.pts.length, 8);
  const scattered = PD.outline([{ pts: [[0, 0], [1, 1]] }, { pts: [[40, 0], [41, 1]] }, { pts: [[20, 30], [21, 31]] }]);
  assert.equal(scattered.closed, true); assert.ok(scattered.pts.length >= 3 && scattered.pts.length <= 6);
  assert.equal(PD.outline([]), null);
});
