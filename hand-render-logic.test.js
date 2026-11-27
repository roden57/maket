const test = require('node:test');
const assert = require('node:assert/strict');
const HR = require('./hand-render-logic.js');

// white background with a mid-grey box (lit face) and a dark box (shadow face)
function scene(W = 240, H = 160) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 255; if (x >= 40 && x < 110 && y >= 40 && y < 120) v = 190; if (x >= 110 && x < 180 && y >= 40 && y < 120) v = 70;
    const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}
const avg = (img, x0, y0, x1, y1) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * img.width + x) * 4; s += (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3; n++; } return s / n; };

for (const style of ['pencil', 'watercolor']) {
  test(`${style}: same size, paper stays light, shadows darker than light faces, outlines drawn`, () => {
    const src = scene(), out = HR.render(src, style, { seed: 3 });
    assert.equal(out.width, src.width); assert.equal(out.height, src.height); assert.equal(out.data.length, src.data.length);
    const paper = avg(out, 5, 5, 30, 30), lit = avg(out, 55, 55, 95, 105), dark = avg(out, 125, 55, 165, 105), edge = avg(out, 38, 60, 42, 100);
    assert.ok(paper > 225, `paper ${paper}`);
    assert.ok(dark < lit - 20, `dark ${dark} < lit ${lit}`);
    assert.ok(edge < paper - 40, `edge ${edge}`);
  });
  test(`${style}: deterministic for a seed, different for another`, () => {
    const a = HR.render(scene(), style, { seed: 5 }), b = HR.render(scene(), style, { seed: 5 }), c = HR.render(scene(), style, { seed: 6 });
    assert.deepEqual(a.data, b.data);
    assert.notDeepEqual(a.data, c.data);
  });
}

test('box blur keeps the mean and smooths a step', () => {
  const W = 20, H = 1, a = new Float32Array(W).map((_, i) => (i < 10 ? 0 : 1));
  const b = HR.blur1(a, W, H, 2);
  assert.ok(b[9] > 0 && b[9] < 1 && b[10] > 0 && b[10] < 1);
  assert.ok(Math.abs(b.reduce((s, v) => s + v, 0) - 10) < 0.5);
});

test('a plain white model gets its shading from the normal pass', () => {
  const W = 200, H = 120, img = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
  const nd = new Uint8ClampedArray(W * H * 4);                     // left half faces up-left (lit), right half faces right (shade)
  for (let y = 20; y < 100; y++) for (let x = 20; x < 180; x++) { const i = (y * W + x) * 4, lit = x < 100; nd[i] = lit ? 90 : 255; nd[i + 1] = lit ? 220 : 128; nd[i + 2] = lit ? 190 : 128; nd[i + 3] = 255; }
  for (const style of ['pencil', 'watercolor']) {
    const out = HR.render(img, style, { seed: 2, normal: { width: W, height: H, data: nd } });
    const lit = avg(out, 40, 40, 80, 80), shade = avg(out, 120, 40, 160, 80);
    assert.ok(shade < lit - 15, `${style}: shade ${shade} < lit ${lit}`);
  }
});
