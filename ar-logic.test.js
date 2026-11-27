const test = require('node:test');
const assert = require('node:assert/strict');
const AR = require('./ar-logic.js');

test('phone link carries the review id and the AR flag', () => {
  assert.equal(AR.link('https://roden57.github.io/maket/', 'rab12'), 'https://roden57.github.io/maket/?r=rab12&ar=1');
  assert.equal(AR.link('https://x.io/m/?old=1#h', 'a b'), 'https://x.io/m/?r=a%20b&ar=1');
});

test('only a review link with ar=1 opens AR directly', () => {
  assert.equal(AR.wants('?r=abc&ar=1'), true);
  assert.equal(AR.wants('?r=abc'), false);
  assert.equal(AR.wants('?ar=1'), false);
  assert.equal(AR.wants(''), false);
});

test('size text at a scale', () => {
  const box = { x0: -40, x1: 60, z0: 0, z1: 50, y0: 0, y1: 16 };
  const a = AR.sizeAt(box, 500);
  assert.ok(Math.abs(a.w - 0.2) < 1e-9 && Math.abs(a.d - 0.1) < 1e-9);
  assert.equal(a.text, '20 سم × 10 سم، ارتفاع 3 سم');
  assert.equal(AR.sizeAt(box, 1).text, '100 م × 50 م، ارتفاع 16 م');
  assert.equal(AR.sizeAt(box, 100).text, '1.0 م × 50 سم، ارتفاع 16 سم');
});

test('centre offset puts the footprint on the origin', () => {
  assert.deepEqual(AR.centreOffset({ x0: 10, x1: 30, z0: -10, z1: 0, y0: 2, y1: 9 }), { x: -20, y: -2, z: 5 });
  assert.equal(AR.SCALES[0].k, 500);
});
