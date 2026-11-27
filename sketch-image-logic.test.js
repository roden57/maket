const test = require('node:test');
const assert = require('node:assert/strict');
const SI = require('./sketch-image-logic.js');

const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b} (±${eps})`);
function canvas(W, H, bg = 250) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = bg; data[i * 4 + 3] = 255; }
  const img = { width: W, height: H, data };
  img.dot = (x, y, v = 30) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const j = (y * W + x) * 4; data[j] = data[j + 1] = data[j + 2] = v; };
  img.line = (x0, y0, x1, y1, t = 3, v = 30) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); for (let k = 0; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n; for (let a = -t / 2; a <= t / 2; a++) for (let b = -t / 2; b <= t / 2; b++) img.dot(x + a, y + b, v); } };
  img.rect = (x0, y0, x1, y1, t) => { img.line(x0, y0, x1, y0, t); img.line(x1, y0, x1, y1, t); img.line(x1, y1, x0, y1, t); img.line(x0, y1, x0, y0, t); };
  img.circle = (cx, cy, r, t = 3) => { for (let k = 0; k < 720; k++) { const a = k / 720 * Math.PI * 2; for (let d = -t / 2; d <= t / 2; d++) img.dot(cx + Math.cos(a) * (r + d), cy + Math.sin(a) * (r + d)); } };
  return img;
}
const bb = c => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; c.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }); return { x0, y0, x1, y1 }; };

test('a drawn rectangle is found, its outline on the pen line', () => {
  const img = canvas(400, 300); img.rect(60, 50, 260, 170, 4);
  const R = SI.detect(img, {});
  assert.equal(R.shapes.length, 1);
  const b = bb(R.shapes[0].contour);
  near(b.x0, 60, 4); near(b.x1, 260, 4); near(b.y0, 50, 4); near(b.y1, 170, 4);
});

test('two rooms sharing a wall become two shapes; open lines and text are ignored', () => {
  const img = canvas(500, 300); img.rect(50, 50, 350, 200, 3); img.line(200, 50, 200, 200, 3);
  img.line(380, 60, 470, 60, 3);                          // a dimension line
  [[90, 120], [110, 125], [130, 118]].forEach(([x, y]) => img.circle(x, y, 4, 2)); // small "letters"
  const R = SI.detect(img, {});
  assert.equal(R.shapes.length, 2);
  assert.ok(R.shapes.every(s => s.holeOf < 0));
});

test('a rectangle drawn inside another becomes its hole (courtyard), and a circle is found', () => {
  const img = canvas(500, 400); img.rect(40, 40, 300, 260, 4); img.rect(110, 100, 230, 200, 4); img.circle(400, 300, 60, 3);
  const R = SI.detect(img, {});
  assert.equal(R.shapes.length, 3);
  const hole = R.shapes.find(s => s.holeOf >= 0);
  assert.ok(hole);
  const hb = bb(hole.contour); near(hb.x0, 110, 5); near(hb.x1, 230, 5);
  const parent = R.shapes[hole.holeOf], pb = bb(parent.contour); near(pb.x0, 40, 5); near(pb.x1, 300, 5);
  const circ = R.shapes.find(s => s !== hole && s !== parent), cb = bb(circ.contour);
  near(cb.x1 - cb.x0, 120, 6);
});

test('small gaps in a hand-drawn line are closed; the sheet of paper in a photo is ignored', () => {
  const img = canvas(400, 300, 70);                       // dark table around the paper
  for (let y = 20; y < 280; y++) for (let x = 20; x < 380; x++) img.dot(x, y, 245); // the paper
  img.line(80, 80, 300, 80, 3); img.line(300, 80, 300, 220, 3); img.line(300, 220, 80, 220, 3); img.line(80, 220, 80, 84, 3); // ~2 px gap
  const R = SI.detect(img, {});
  assert.ok(R.paper >= 1);
  assert.equal(R.shapes.length, 1);
  const b = bb(R.shapes[0].contour); near(b.x1 - b.x0, 220, 6);
  assert.equal(SI.detect(img, { keepPaper: true }).shapes.length, 2); // option: keep it
});

test('extent of the outer shapes', () => {
  const img = canvas(400, 300); img.rect(50, 60, 150, 160, 3); img.rect(200, 60, 350, 200, 3);
  const E = SI.extent(SI.detect(img, {}).shapes);
  near(E.x0, 50, 4); near(E.x1, 350, 4); near(E.y0, 60, 4); near(E.y1, 200, 4);
});
