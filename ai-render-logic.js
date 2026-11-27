(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_AIRENDER = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Realistic render of a massing view through the Google Gemini image models (the student's own API key, kept on his
  // device only). The model gets the captured view + a prompt that pins the camera, massing and floor count, and returns
  // an image. Pure request/response helpers here; the app does the fetch.

  const MODELS = [
    { id: 'gemini-3.1-flash-image', n: 'Nano Banana 2 (سريع)' },
    { id: 'gemini-3-pro-image', n: 'Nano Banana Pro (أدق، أغلى)' },
    { id: 'gemini-2.5-flash-image', n: 'Nano Banana (الأقدم)' },
  ];
  const MATERIALS = {
    stone: 'warm beige limestone cladding with deep-set windows, typical of contemporary Baghdad institutional buildings',
    brick: 'traditional yellow Baghdadi brick (taboug) with mashrabiya-inspired screens and shaded openings',
    concrete: 'smooth white concrete with horizontal sun-shading louvers and recessed glazing',
    modern: 'modern facades of light stone panels, vertical fins and tinted glazing in a hot-climate design',
  };
  const TIMES = {
    day: 'bright clear midday sun with crisp shadows and a pale blue sky',
    golden: 'warm late-afternoon golden-hour light with long shadows',
    dusk: 'blue-hour dusk with warm interior lights glowing through the windows',
    night: 'night scene, windows lit from inside, soft exterior lighting',
  };
  const STYLES = {
    photo: 'a photorealistic architectural photograph',
    competition: 'a high-end architectural competition rendering, photorealistic with subtle atmospheric depth',
    aerial: 'a photorealistic aerial drone photograph',
  };

  function buildPrompt(o) {
    const opt = o || {};
    const parts = [
      `Turn this screenshot of a 3D architectural massing model into ${STYLES[opt.style] || STYLES.photo}.`,
      'Keep EXACTLY the same camera angle, framing, building masses, proportions, heights, number of floors (the horizontal lines mark floors), courtyards, setbacks and site layout. Do not add, remove, move or resize any building.',
      `Facade materials: ${MATERIALS[opt.material] || MATERIALS.stone}.`,
      `Lighting: ${TIMES[opt.time] || TIMES.day}.`,
      'Setting: a medical educational and training centre in Bab al-Muadham, Baghdad, Iraq: hot dry climate, date palms and shade trees, paved plazas, people walking and some cars at realistic scale.',
      'Grey context blocks are neighbouring buildings: render them as plain existing city buildings. Flat green areas are landscaping, blue areas are water, dark grey strips are roads.',
      'No text, labels, logos or watermarks.',
    ];
    if (opt.extra && String(opt.extra).trim()) parts.push('Additional request from the architect: ' + String(opt.extra).trim());
    return parts.join('\n');
  }

  /** strips a data: URL into {mime, b64} */
  function splitDataUrl(url) {
    const m = /^data:([^;,]+);base64,(.*)$/.exec(String(url || ''));
    if (!m) throw new Error('not a base64 data URL');
    return { mime: m[1], b64: m[2] };
  }

  function endpoint(model) { return 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model || MODELS[0].id) + ':generateContent'; }

  function buildRequest(dataUrl, prompt, aspect) {
    const img = splitDataUrl(dataUrl);
    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: img.mime, data: img.b64 } }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    };
    if (aspect) body.generationConfig.imageConfig = { aspectRatio: aspect };
    return body;
  }

  /** nearest aspect ratio the image models accept */
  function nearestAspect(w, h) {
    const list = ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '5:4', '4:5', '21:9'], r = w / h;
    let best = list[0], d = Infinity;
    list.forEach(a => { const [x, y] = a.split(':').map(Number), e = Math.abs(Math.log(x / y / r)); if (e < d) { d = e; best = a; } });
    return best;
  }

  /** {image:'data:…', text} or throws Error(message, {code}) */
  function parseResponse(json) {
    const j = json || {};
    if (j.error) { const e = new Error(j.error.message || 'API error'); e.code = j.error.status || j.error.code; throw e; }
    const fb = j.promptFeedback && j.promptFeedback.blockReason;
    const c = (j.candidates || [])[0];
    if (!c) { const e = new Error(fb ? 'blocked: ' + fb : 'empty response'); e.code = fb ? 'BLOCKED' : 'EMPTY'; throw e; }
    const parts = (c.content && c.content.parts) || [];
    let image = null, text = '';
    parts.forEach(p => {
      const d = p.inlineData || p.inline_data;
      if (d && d.data && !image) image = 'data:' + (d.mimeType || d.mime_type || 'image/png') + ';base64,' + d.data;
      if (p.text) text += p.text;
    });
    if (!image) { const e = new Error(text || ('no image (' + (c.finishReason || 'unknown') + ')')); e.code = c.finishReason === 'SAFETY' || c.finishReason === 'IMAGE_SAFETY' ? 'BLOCKED' : 'NO_IMAGE'; throw e; }
    return { image, text };
  }

  /** short Iraqi-Arabic explanation for an HTTP status / error code */
  function errorText(status, code, msg) {
    const c = String(code || ''), m = String(msg || '');
    if (status === 400 && /API key|API_KEY/i.test(m)) return 'المفتاح غلط — انسخه من جديد من aistudio.google.com';
    if (status === 401 || status === 403 || /PERMISSION_DENIED|UNAUTHENTICATED/.test(c)) return 'المفتاح مرفوض أو ما مفعّل عليه الدفع لهذا الموديل';
    if (status === 404 || /NOT_FOUND/.test(c)) return 'اسم الموديل ما موجود — اختار موديل ثاني من القائمة';
    if (status === 429 || /RESOURCE_EXHAUSTED/.test(c)) return 'وصلت حد الاستخدام أو الرصيد خلص — انتظر شوية أو شوف الفوترة';
    if (status >= 500) return 'خوادم Google مشغولة هسه — جرّب بعد دقيقة';
    if (c === 'BLOCKED') return 'Google رفض الصورة لسبب أمان — غيّر الوصف وجرّب';
    if (c === 'NO_IMAGE' || c === 'EMPTY') return 'الموديل ما رجّع صورة — جرّب مرة ثانية';
    return 'صار خطأ: ' + (m || c || status);
  }

  return { MODELS, MATERIALS, TIMES, STYLES, buildPrompt, buildRequest, parseResponse, errorText, endpoint, nearestAspect, splitDataUrl };
});
