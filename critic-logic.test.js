const test = require('node:test');
const assert = require('node:assert/strict');
const CR = require('./critic-logic.js');

const sq = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
const mass = (i, x, z, w, d, f, extra) => Object.assign({ i, name: 'M' + i, fn: 'main', x, z, w, d, rot: 0, f, h: f * 4, area: w * d, gfa: w * d * f, court: null, ring: sq(x, z, w, d) }, extra || {});
const site = { w: 100, d: 100, north: 0 };
const has = (R, re) => R.findings.some(f => re.test(f.title));

test('an east-west bar is fine, a north-south bar is flagged', () => {
  const a = CR.review({ site, masses: [mass(0, 0, 0, 50, 12, 3)] });
  const b = CR.review({ site, masses: [mass(0, 0, 0, 12, 50, 3)] });
  assert.ok(!has(a, /شرق وغرب/));
  assert.ok(has(b, /شرق وغرب/));
  assert.ok(b.score < a.score);
  // rotating the site north by 90° flips it
  assert.ok(has(CR.review({ site: { ...site, north: 90 }, masses: [mass(0, 0, 0, 50, 12, 3)] }), /شرق وغرب/));
});

test('coverage, deep plans and courtyards', () => {
  const big = CR.review({ site, masses: [mass(0, 0, 0, 90, 80, 2)] });
  assert.ok(has(big, /تغطية الأرض عالية/));
  assert.ok(has(big, /عميقة/));
  const court = CR.review({ site, masses: [mass(0, 0, 0, 40, 40, 3, { court: { w: 16, d: 16 } })] });
  assert.ok(!has(court, /عميقة/));
  assert.ok(has(court, /بنسبة جيدة/));
  const narrow = CR.review({ site, masses: [mass(0, 0, 0, 40, 40, 6, { court: { w: 6, d: 6 } })] });
  assert.ok(has(narrow, /ضيق وعميق/));
});

test('narrow gaps flagged, touching masses fine; distance helper', () => {
  assert.equal(CR.polyDist(sq(0, 0, 10, 10), sq(10, 0, 10, 10)), 0);
  assert.ok(Math.abs(CR.polyDist(sq(0, 0, 10, 10), sq(14, 0, 10, 10)) - 4) < 1e-9);
  assert.equal(CR.polyDist(sq(0, 0, 10, 10), sq(0, 0, 2, 2)), 0);
  assert.ok(has(CR.review({ site, masses: [mass(0, 0, 0, 20, 12, 2), mass(1, 24, 0, 20, 12, 2)] }), /فراغ ضيق/));
  assert.ok(has(CR.review({ site, masses: [mass(0, 0, 0, 20, 12, 2), mass(1, 20.4, 0, 20, 12, 2)] }), /شبه متلاصقة/));
  assert.ok(!has(CR.review({ site, masses: [mass(0, 0, 0, 20, 12, 2), mass(1, 20, 0, 20, 12, 2)] }), /فراغ ضيق/));
});

test('program, functions, circulation and code feed the critique', () => {
  const M = [mass(0, -30, -30, 20, 12, 2), mass(1, 30, -30, 20, 12, 3, { fn: '' }), mass(2, -30, 30, 20, 12, 4), mass(3, 30, 30, 20, 12, 2)];
  const R = CR.review({ site, masses: M, program: [{ fn: 'main', name: 'فضاءات رئيسية', target: 3000, built: 1200 }, { fn: 'adm', name: 'إدارة', target: 500, built: 900 }],
    code: { escape: { ok: false }, stairs: { ok: true }, lifts: { ok: true }, parking: { ok: true } } });
  assert.ok(has(R, /بدون وظيفة/));
  assert.ok(has(R, /ناقصة 60%/));
  assert.ok(has(R, /زايدة 80%/));
  assert.ok(has(R, /حركة ومفاصل/));
  assert.ok(has(R, /مسافة الهروب/));
  assert.equal(R.findings[0].lvl, 'bad');
  assert.ok(R.stats.coverage > 0 && R.stats.far > 0);
});

test('Gemini helpers: model pick, request, reply, safe markdown', () => {
  const pick = CR.pickTextModel([
    { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.1-flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
    { name: 'models/gemini-3.1-pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
  ]);
  assert.equal(pick, 'gemini-3.1-flash');
  assert.equal(CR.pickTextModel([]), null);
  const body = CR.buildRequest({ site, masses: [mass(0, 0, 0, 20, 12, 2)] }, [{ lvl: 'warn', title: 'x', detail: 'y' }], 'data:image/jpeg;base64,QQ', [{ role: 'model', text: 'رد' }, { role: 'user', text: 'سؤال' }]);
  assert.match(body.systemInstruction.parts[0].text, /لجنة تحكيم/);
  assert.equal(body.contents.length, 3);
  assert.equal(body.contents[0].parts[1].inline_data.data, 'QQ');
  assert.equal(body.contents[1].role, 'model');
  assert.equal(CR.parseText({ candidates: [{ content: { parts: [{ text: ' نقد ' }] } }] }), 'نقد');
  assert.throws(() => CR.parseText({ error: { message: 'bad key', status: 'INVALID_ARGUMENT' } }), /bad key/);
  const h = CR.md('## عنوان\n- **قوة** <script>\n- ثانية\nنص');
  assert.ok(!/<script>/.test(h));
  assert.match(h, /<div class="cr-h">عنوان<\/div><ul><li><b>قوة<\/b> &lt;script&gt;<\/li><li>ثانية<\/li><\/ul><p>نص<\/p>/);
});

test('unassigned designs get one program note, joints are not judged for orientation, score stays sane', () => {
  const M = [mass(0, 0, -30, 12, 50, 3, { fn: '' }), mass(1, 30, 0, 4, 20, 1, { fn: '', mat: 'joint' }), mass(2, -30, 30, 12, 30, 2, { fn: '' })];
  const R = CR.review({ site, masses: M, program: [{ fn: 'main', name: 'A', target: 1000, built: 0 }, { fn: 'adm', name: 'B', target: 500, built: 0 }] });
  assert.ok(has(R, /الكتل كلها بدون وظيفة/));
  assert.ok(!has(R, /ناقصة/));
  assert.equal(R.findings.filter(f => /شرق وغرب/.test(f.title)).length, 2);
  assert.ok(R.score >= 60, String(R.score));
});
