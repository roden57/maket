const test = require('node:test');
const assert = require('node:assert/strict');
const PR = require('./pres-logic.js');

test('slides are cleaned: unknown kinds dropped, modes defaulted, text capped', () => {
  const L = PR.normalize([{ k: 'view', title: 'A', cam: { p: [1, 2, 3], t: [0, 0, 0], fov: 40 }, mode: { color: 'fn', night: 1 } }, { k: 'nope' }, null,
    { k: 'compare', other: 'نسخة 2', title: 'x'.repeat(300) }]);
  assert.equal(L.length, 2);
  assert.deepEqual(L[0].mode, { color: 'fn', night: true, explode: false });
  assert.deepEqual(L[0].cam.p, [1, 2, 3]);
  assert.equal(L[1].other, 'نسخة 2'); assert.equal(L[1].title.length, 120);
  assert.ok(L[0].id && L[0].id !== L[1].id);
  assert.deepEqual(PR.normalize('bad'), []);
});

test('auto deck: title first, optional slides only when available', () => {
  const a = PR.autoPlan({ title: 'المركز الطبي', designer: 'عبدالله' });
  assert.equal(a[0].k, 'title'); assert.equal(a[0].title, 'المركز الطبي');
  assert.ok(!a.some(s => s.k === 'compare' || s.k === 'sheet' || s.k === 'evac'));
  assert.ok(a.some(s => s.mode && s.mode.night) && a.some(s => s.mode && s.mode.explode));
  const b = PR.autoPlan({ title: 'x', other: 'قديم', hasSheet: true, hasEvac: true });
  assert.ok(b.find(s => s.k === 'compare').other === 'قديم');
  assert.equal(b[b.length - 1].k, 'sheet');
  assert.ok(b.some(s => s.k === 'evac'));
});

test('reorder keeps everything and refuses moves off the ends', () => {
  const L = [{ id: 1 }, { id: 2 }, { id: 3 }];
  assert.deepEqual(PR.move(L, 0, 1).map(s => s.id), [2, 1, 3]);
  assert.deepEqual(PR.move(L, 0, -1).map(s => s.id), [1, 2, 3]);
  assert.deepEqual(PR.move(L, 2, 1).map(s => s.id), [1, 2, 3]);
  assert.deepEqual(L.map(s => s.id), [1, 2, 3], 'original untouched');
});

test('camera moves ease between two views', () => {
  const a = { p: [0, 0, 0], t: [0, 0, 0], fov: 30 }, b = { p: [100, 50, 0], t: [10, 0, 0], fov: 50 };
  assert.deepEqual(PR.lerpCam(a, b, 0).p, [0, 0, 0]);
  assert.deepEqual(PR.lerpCam(a, b, 1).p, [100, 50, 0]);
  const m = PR.lerpCam(a, b, 0.5); assert.ok(Math.abs(m.p[0] - 50) < 1e-9 && Math.abs(m.fov - 40) < 1e-9);
  assert.ok(PR.lerpCam(a, b, 0.25).p[0] < 25, 'slow start');
  assert.ok(PR.moveTime(a, a) === 0.9 && PR.moveTime(a, b) > 0.9 && PR.moveTime(a, { p: [1e4, 0, 0], t: [0, 0, 0] }) === 2.4);
});
