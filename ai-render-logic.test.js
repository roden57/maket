const test = require('node:test');
const assert = require('node:assert/strict');
const AI = require('./ai-render-logic.js');

test('prompt pins the massing and carries the chosen options', () => {
  const p = AI.buildPrompt({ material: 'brick', time: 'dusk', style: 'aerial', extra: 'add a fountain' });
  assert.match(p, /same camera angle/);
  assert.match(p, /number of floors/);
  assert.match(p, /Baghdadi brick/);
  assert.match(p, /blue-hour/);
  assert.match(p, /aerial drone/);
  assert.match(p, /add a fountain/);
  assert.match(AI.buildPrompt({}), /limestone/);
});

test('request body carries the image inline and asks for an image back', () => {
  const b = AI.buildRequest('data:image/jpeg;base64,QUJD', 'hello', '4:3');
  const parts = b.contents[0].parts;
  assert.equal(parts[0].text, 'hello');
  assert.deepEqual(parts[1].inline_data, { mime_type: 'image/jpeg', data: 'QUJD' });
  assert.ok(b.generationConfig.responseModalities.includes('IMAGE'));
  assert.equal(b.generationConfig.imageConfig.aspectRatio, '4:3');
  assert.throws(() => AI.buildRequest('nope', 'x'));
});

test('endpoint never carries the key', () => {
  const u = AI.endpoint('gemini-3.1-flash-image');
  assert.equal(u, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent');
  assert.ok(!/key=/.test(u));
});

test('response: image found (both casings), errors classified', () => {
  const r = AI.parseResponse({ candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: 'WFla' } }] } }] });
  assert.equal(r.image, 'data:image/png;base64,WFla'); assert.equal(r.text, 'ok');
  assert.equal(AI.parseResponse({ candidates: [{ content: { parts: [{ inline_data: { mime_type: 'image/jpeg', data: 'Q' } }] } }] }).image, 'data:image/jpeg;base64,Q');
  assert.throws(() => AI.parseResponse({ error: { message: 'API key not valid', status: 'INVALID_ARGUMENT' } }), /API key/);
  assert.throws(() => AI.parseResponse({ promptFeedback: { blockReason: 'SAFETY' } }), e => e.code === 'BLOCKED');
  assert.throws(() => AI.parseResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'sorry' }] } }] }), e => e.code === 'NO_IMAGE');
});

test('error messages and aspect ratios', () => {
  assert.match(AI.errorText(429, 'RESOURCE_EXHAUSTED'), /حد الاستخدام/);
  assert.match(AI.errorText(400, 'INVALID_ARGUMENT', 'API key not valid'), /المفتاح غلط/);
  assert.match(AI.errorText(404), /الموديل/);
  assert.equal(AI.nearestAspect(1600, 1200), '4:3');
  assert.equal(AI.nearestAspect(1920, 1080), '16:9');
  assert.equal(AI.nearestAspect(1000, 1000), '1:1');
});
