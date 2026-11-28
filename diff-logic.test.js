const test = require('node:test');
const assert = require('node:assert/strict');
const DF = require('./diff-logic.js');

const blk = (id, name, x, z, w, d, f, extra) => Object.assign({ id, name, shape: 'box', mat: 'white', fn: 'main', x, z, w, d, f, y0: 0, rot: 0 }, extra || {});
const A = [blk('k0', 'A', 0, 0, 20, 12, 3), blk('k1', 'B', 40, 0, 20, 12, 2), blk('k2', 'C', -40, 0, 10, 10, 1), blk('k3', 'D', 0, 40, 30, 10, 2)];

test('same design: everything is the same', () => {
  const R = DF.compare(A, JSON.parse(JSON.stringify(A)));
  assert.deepEqual(R.counts, { same: 4, changed: 0, meta: 0, added: 0, removed: 0 });
});

test('added, removed, moved, more floors, turned, re-labelled', () => {
  const B = JSON.parse(JSON.stringify(A));
  B[0].f = 4;                                   // A: floors
  B[1].x = 44;                                  // B: moved 4 m
  B.splice(2, 1);                               // C removed
  B[2].fn = 'adm';                              // D: function only
  B.push(blk('k9', 'E', 0, -40, 15, 15, 2));    // E added
  B[0].rot = 15;
  const R = DF.compare(A, B);
  assert.deepEqual(R.counts, { same: 0, changed: 2, meta: 1, added: 1, removed: 1 });
  assert.equal(R.a[2], 'removed'); assert.equal(R.b[3], 'added');
  const pA = R.pairs.find(p => p.ia === 0);
  assert.deepEqual(pA.changes.map(c => c.k).sort(), ['floors', 'turn']);
  assert.match(R.pairs.find(p => p.ia === 1).changes[0].text, /انتقلت 4 م/);
  assert.equal(R.pairs.find(p => p.ia === 3).status, 'meta');
});

test('re-ordered lists and new ids still match by overlap and name; far apart same id does not', () => {
  const B = A.slice().reverse().map((b, i) => Object.assign({}, b, { id: 'k' + i }));
  assert.equal(DF.compare(A, B).counts.same, 4);
  const far = [blk('k0', 'Z', 200, 200, 20, 12, 3)];
  const R = DF.compare([A[0]], far);
  assert.equal(R.counts.added, 1); assert.equal(R.counts.removed, 1);
  assert.ok(DF.iou(A[0], A[0]) > 0.999 && DF.iou(A[0], A[1]) === 0);
});

test('hidden masses are ignored; colours exist for every status', () => {
  const B = JSON.parse(JSON.stringify(A)); B[3].hidden = true;
  const R = DF.compare(A, B);
  assert.equal(R.b[3], null); assert.equal(R.a[3], 'removed');
  ['same', 'changed', 'meta', 'added', 'removed'].forEach(k => { assert.ok(DF.COLORS[k]); assert.ok(DF.LABELS[k]); });
});
