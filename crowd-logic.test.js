const test = require('node:test');
const assert = require('node:assert/strict');
const CW = require('./crowd-logic.js');

const sq = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
const site = { w: 80, d: 80 };

test('grid marks buildings and leaves courtyards open; doors sit just outside the outer wall', () => {
  const G = CW.grid(site, [{ bi: 5, name: 'A', rings: [sq(0, 0, 30, 30), sq(0, 0, 10, 10)], floors: 1, gfa: 800 }]);
  assert.equal(G.inside[G.idx(-12, 0)], 0);
  assert.equal(G.inside[G.idx(0, 0)], -1, 'courtyard is open');
  assert.equal(G.inside[G.idx(30, 30)], -1);
  const D = CW.doors(G);
  assert.equal(D.length, 4);
  D.forEach(d => { assert.equal(G.inside[d.c], -1); assert.ok(Math.abs(d.x) > 15 || Math.abs(d.z) > 15); assert.equal(d.bi, 5); });
});

test('distance field walks around a wall', () => {
  const G = CW.grid(site, [{ bi: 0, rings: [sq(0, 0, 4, 60)], gfa: 0 }]);
  const f = CW.field(G, [G.idx(10, 0)], e => G.inside[e] === -1);
  const straight = 20, d = f[G.idx(-10, 0)];
  assert.ok(d > straight + 30, `goes around: ${d}`);
  assert.ok(Number.isFinite(d));
});

test('everybody gets out; narrower doors and upper floors take longer', () => {
  const B = [{ bi: 0, name: 'A', rings: [sq(0, -10, 40, 16)], floors: 1, gfa: 1800 }];
  const run = (o, b) => { const G = CW.grid(site, b || B); const S = CW.evacuation(G, CW.doors(G), Object.assign({ m2pp: 6, assembly: { x: 0, z: 36 }, seed: 1 }, o)); S.run(0.25, 1800); return S; };
  const a = run({});
  assert.equal(a.done, a.A.length);
  assert.equal(a.total, 300);
  assert.ok(a.tAll > 20 && a.tAll < 400, String(a.tAll));
  assert.ok(a.t95 <= a.tAll);
  const narrow = run({ doorFlow: 0.6 });
  assert.ok(narrow.tAll > a.tAll * 1.1, `${narrow.tAll} > ${a.tAll}`);
  assert.ok(narrow.doors.some(d => d.maxQ > 10));
  const tall = run({}, [{ ...B[0], floors: 4, gfa: 1800 }]);
  assert.ok(tall.tAll > a.tAll, `${tall.tAll} > ${a.tAll}`);
  assert.equal(a.doors.reduce((s, d) => s + d.used, 0), 300);
});

test('a building with no way out is reported as trapped; big crowds are represented by fewer agents', () => {
  // inner block fully enclosed by a ring building → its doors open into a sealed courtyard
  const B = [{ bi: 0, name: 'ring', rings: [sq(0, 0, 60, 60), sq(0, 0, 30, 30)], floors: 1, gfa: 100 }, { bi: 1, name: 'inner', rings: [sq(0, 0, 10, 10)], floors: 1, gfa: 90 }];
  const G = CW.grid(site, B), S = CW.evacuation(G, CW.doors(G), { m2pp: 9, assembly: { x: 0, z: 38 } });
  assert.equal(S.trapped.length, 1); assert.equal(S.trapped[0].name, 'inner');
  const G2 = CW.grid(site, [{ bi: 0, rings: [sq(0, 0, 40, 20)], floors: 10, gfa: 60000 }]);
  const S2 = CW.evacuation(G2, CW.doors(G2), { m2pp: 2, maxAgents: 1000 });
  assert.ok(S2.rep >= 30 && S2.A.length <= 1000);
});

test('daily flow: visitors reach their buildings and leave a trail', () => {
  const B = [{ bi: 0, name: 'A', rings: [sq(-20, -20, 20, 12)], floors: 2, gfa: 2000 }, { bi: 1, name: 'B', rings: [sq(20, -20, 20, 12)], floors: 1, gfa: 500 }];
  const G = CW.grid(site, B), S = CW.dailyFlow(G, CW.doors(G), { count: 200, span: 60, gate: { x: 0, z: 38 } });
  S.run(0.5, 900);
  assert.equal(S.done, 200);
  const toA = S.A.filter(a => a.k === 0).length;
  assert.ok(toA > 130, String(toA));                                // weighted by floor area (2000 vs 500)
  let band = 0; for (let x = -12; x <= 12; x++) band += S.heat[G.idx(x, 20)];
  assert.ok(band > 0, 'route passes between the gate and the buildings');
  assert.equal(S.heat[G.idx(35, 35)], 0);
});

test('people walk through a joined wing to a door of the next building', () => {
  // west wing touches the main block on its whole east side; its own outer walls are short (< 10 m) except north/south
  const B = [{ bi: 0, name: 'main', rings: [sq(10, 0, 30, 20)], floors: 1, gfa: 600 }, { bi: 1, name: 'wing', rings: [sq(-12.5, 0, 15, 8)], floors: 1, gfa: 120 }];
  const G = CW.grid(site, B), D = CW.doors(G, { minEdge: 40 });           // only one door per building (the longest edge)
  const S = CW.evacuation(G, D, { m2pp: 6, assembly: { x: 0, z: 36 } });
  assert.equal(S.trapped.length, 0);
  S.run(0.25, 1800);
  assert.equal(S.done, S.A.length);
});

test('daily flow: a wing without its own door is entered through the building it joins', () => {
  const B = [{ bi: 0, name: 'main', rings: [sq(10, 0, 30, 20)], floors: 1, gfa: 600 }, { bi: 1, name: 'wing', rings: [sq(-12.5, 0, 15, 8)], floors: 1, gfa: 400 }];
  const G = CW.grid(site, B);
  assert.equal(G.comp[0], G.comp[1]);
  const D = CW.doors(G, { minEdge: 40 }).filter(d => d.k === 0);   // only the main block has a door
  const S = CW.dailyFlow(G, D, { count: 50, span: 20, gate: { x: 0, z: 36 } });
  assert.equal(S.unreachable.length, 0);
  S.run(0.5, 600);
  assert.equal(S.done, 50);
});
