(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_CRITIC = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Design critic. 1) Offline rules for a hot-dry-climate (Baghdad) institutional massing: coverage, orientation,
  // daylight depth, courtyard proportion, gaps between masses, compactness, height variety, program vs targets,
  // circulation joints, code checks. 2) Helpers to ask a Gemini text model for a jury-style critique and follow-ups.
  // Input summary (built by the app):
  //  { site:{w,d,north}, fh, masses:[{i,name,fn,w,d,rot,f,h,area,gfa,court:{w,d}|null,ring:[[x,z]..]}],
  //    program:[{fn,name,target,built}], code:{parking,escape,lifts,stairs:{ok}} | null }

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const r0 = v => Math.round(v);

  // ---------- geometry ----------
  function segDist(a, b, c, d) {
    const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const s1 = cross(a, b, c), s2 = cross(a, b, d), s3 = cross(c, d, a), s4 = cross(c, d, b);
    if (((s1 > 0) !== (s2 > 0)) && ((s3 > 0) !== (s4 > 0)) && s1 && s2 && s3 && s4) return 0;
    const pd = (p, u, v) => { const dx = v[0] - u[0], dz = v[1] - u[1], L = dx * dx + dz * dz; let t = L ? ((p[0] - u[0]) * dx + (p[1] - u[1]) * dz) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - u[0] - t * dx, p[1] - u[1] - t * dz); };
    return Math.min(pd(a, c, d), pd(b, c, d), pd(c, a, b), pd(d, a, b));
  }
  function pip(P, x, z) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c; } return c; }
  /** smallest distance between two outlines (0 when they touch or overlap) */
  function polyDist(A, B) {
    if (pip(B, A[0][0], A[0][1]) || pip(A, B[0][0], B[0][1])) return 0;
    let m = Infinity;
    for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) m = Math.min(m, segDist(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length]));
    return m;
  }
  const perim = R => R.reduce((s, p, i) => { const q = R[(i + 1) % R.length]; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);

  // ---------- rules ----------
  const CAT = { climate: 'المناخ والتوجيه', light: 'الإضاءة والتهوية', mass: 'الكتلة والتكوين', prog: 'البرنامج والمساحات', move: 'الحركة والأنظمة' };

  function review(sum) {
    const S = sum || {}, site = S.site || {}, M = (S.masses || []).filter(m => m && m.ring && m.ring.length > 2), F = [];
    const add = (lvl, cat, title, detail, fix, bi) => F.push({ lvl, cat, title, detail: detail || '', fix: fix || '', bi: bi === undefined ? -1 : bi });
    if (!M.length) { add('bad', 'mass', 'ما اكو كتل مباني', 'ارسم كتل المشروع أول.', ''); return finish(F); }
    const siteA = Math.max(1, num(site.w, 100) * num(site.d, 100)), foot = M.reduce((s, m) => s + num(m.area, 0), 0), gfa = M.reduce((s, m) => s + num(m.gfa, 0), 0);
    const cov = foot / siteA;
    // coverage
    if (cov > 0.6) add('bad', 'climate', `تغطية الأرض عالية (${r0(cov * 100)}%)`, 'ما يبقى فراغ مفتوح كافي للتشجير والظل والتهوية، وهذا مهم بمناخ بغداد.', 'قلّل البصمة وزيد الطوابق، أو افتح فناءات وسطية.');
    else if (cov < 0.15) add('warn', 'mass', `المشروع متبعثر (التغطية ${r0(cov * 100)}%)`, 'كتل قليلة على أرض كبيرة تطوّل المسافات وتكشف الواجهات للشمس.', 'جمّع الكتل حول فناءات أو ساحات مظللة.');
    else add('good', 'climate', `تغطية الأرض متوازنة (${r0(cov * 100)}%)`, 'تبقى مساحة مفتوحة للساحات والتشجير.', '');
    // orientation of elongated masses: long faces should look north / south
    const north = num(site.north, 0);
    M.forEach(m => {
      const w = num(m.w, 0), d = num(m.d, 0), L = Math.max(w, d), Sx = Math.min(w, d);
      if (Sx <= 0 || L / Sx < 1.6 || L < 15 || m.fn === 'circ' || m.mat === 'joint' || num(m.area, 0) < 150) return;   // joints / small links don't count
      const axis = (num(m.rot, 0) + (w >= d ? 0 : 90) - north) * Math.PI / 180;      // long axis, from east
      if (Math.abs(Math.sin(axis)) > 0.7) add('warn', 'climate', `«${m.name || 'كتلة'}» واجهاتها الطويلة شرق وغرب`, `طولها ${r0(L)} م باتجاه شمال–جنوب، فالشمس الواطية الصبحية والعصرية تضرب الواجهات الطويلة (أصعب شي تظليله).`, 'لفّها حتى يصير طولها شرق–غرب، أو حط كاسرات عمودية وقلّل الشبابيك بالغرب. جرّب «المحسّن الشمسي».', m.i);
    });
    // daylight depth
    M.forEach(m => { const dd = Math.min(num(m.w, 0), num(m.d, 0)); if (dd > 20 && !m.court && num(m.f, 1) >= 1) add('warn', 'light', `«${m.name || 'كتلة'}» عميقة (${r0(dd)} م) بدون فناء`, 'الضوء الطبيعي يوصل تقريباً 6–8 م من الشباك، فالوسط يبقى مظلم ويحتاج إنارة طول اليوم.', 'افتح فناء أو ممر ضوئي بالوسط، أو قلّل العمق لحدود 14–18 م.', m.i); });
    // courtyard proportion (width / height)
    M.forEach(m => {
      if (!m.court) return; const cw = Math.min(num(m.court.w, 0), num(m.court.d, 0)), h = num(m.h, 0); if (!(cw > 0 && h > 0)) return;
      const k = cw / h;
      if (k < 0.4) add('warn', 'light', `فناء «${m.name || 'كتلة'}» ضيق وعميق (العرض/الارتفاع = ${k.toFixed(2)})`, 'يظل مظلل بس الهواء يركد بيه والطوابق الواطية ضوءها قليل.', 'وسّع الفناء أو قلّل الطوابق حوله، النسبة المريحة تقريباً 0.6–1.5.', m.i);
      else if (k > 3) add('warn', 'climate', `فناء «${m.name || 'كتلة'}» مفتوح هواية (النسبة ${k.toFixed(1)})`, 'بالصيف الشمس توصل لأرضيته أغلب النهار فيفقد دوره كمنطقة باردة.', 'صغّره، أو ظلّله بتشجير ومظلات.', m.i);
      else add('good', 'climate', `فناء «${m.name || 'كتلة'}» بنسبة جيدة (${k.toFixed(2)})`, 'يعطي ظل وتهوية ويشتغل كرئة للمبنى.', '', m.i);
    });
    // gaps between masses: almost touching (< 1 m: a drawing slip) and narrow (1–6 m), each grouped in one note
    const near = [], narrow = [];
    for (let a = 0; a < M.length; a++) for (let b = a + 1; b < M.length; b++) {
      const dd = polyDist(M[a].ring, M[b].ring);
      if (dd > 0.05 && dd < 1) near.push({ a: M[a], b: M[b], dd }); else if (dd >= 1 && dd < 6) narrow.push({ a: M[a], b: M[b], dd });
    }
    const pairs = L => L.sort((x, y) => x.dd - y.dd).slice(0, 4).map(g => `«${g.a.name || 'كتلة'}» و«${g.b.name || 'كتلة'}» (${g.dd.toFixed(1)} م)`).join('، ') + (L.length > 4 ? ' …' : '');
    if (near.length) add('warn', 'mass', `${near.length} زوج كتل شبه متلاصقة (أقل من متر)`, 'غالباً خطأ رسم: ' + pairs(near) + '. هاي الشقوق الصغيرة تبين بالمقاطع والماكيت وتخرب الحسابات.', 'لصقها (المحاذاة الذكية) أو بعّدها بشكل واضح.', near[0].a.i);
    if (narrow.length) add('warn', 'move', `${narrow.length} فراغ ضيق بين الكتل (1–6 م)`, pairs(narrow) + '. مسافة أقل من 6 م ما تكفي للإطفاء والضوء وتصير زاوية مهملة.', 'إما تلصقهم بمفصل، أو تبعّدهم 6 م أو أكثر وتسوي ممر واضح.', narrow[0].a.i);
    // compactness (envelope / volume)
    let env = 0, vol = 0; M.forEach(m => { const h = num(m.h, 0), A = num(m.area, 0); env += perim(m.ring) * h + A; vol += A * h; });
    const sv = vol > 0 ? env / vol : 0;
    if (sv > 0.4) add('warn', 'climate', `الكتلة مفرّقة حرارياً (الغلاف/الحجم = ${sv.toFixed(2)})`, 'غلاف خارجي كبير نسبة للحجم يعني اكتساب حراري أكثر وكلفة تبريد أعلى.', 'جمّع الكتل الصغيرة أو صل بينها بمفاصل.');
    else if (sv && sv < 0.25) add('good', 'climate', `الكتلة مدمجة (الغلاف/الحجم = ${sv.toFixed(2)})`, 'غلاف أقل يعني تبريد أقل.', '');
    // height variety
    const hs = [...new Set(M.map(m => r0(num(m.h, 0))))];
    if (M.length >= 4 && hs.length === 1) add('warn', 'mass', 'كل الكتل بنفس الارتفاع', 'التكوين يطلع رتيب وما يبيّن أهمية الفضاءات الرئيسية أو المدخل.', 'ارفع الكتلة الرئيسية أو المدخل، ونزّل الأجزاء الخدمية.');
    else if (hs.length >= 3) add('good', 'mass', `تدرّج بالارتفاعات (${hs.length} مستويات)`, 'يعطي هرمية واضحة للكتلة.', '');
    // program
    const un = M.filter(m => !m.fn);
    if (un.length === M.length) add('warn', 'prog', 'الكتل كلها بدون وظيفة', 'ما نكدر نقارن المساحات بالبرنامج قبل ما تتحدد وظيفة كل كتلة.', 'حدد الوظائف من «تعديل الكتلة» أو من لوحة «البرنامج الوظيفي».', un[0].i);
    else if (un.length) add('warn', 'prog', `${un.length} كتلة بدون وظيفة`, 'ما نكدر نقارن المساحات بالبرنامج إذا الكتل ما محددة وظيفتها.', 'حدد وظيفة كل كتلة من «تعديل الكتلة».', un[0].i);
    const anyFn = M.some(m => m.fn);
    if (anyFn) (S.program || []).forEach(p => {
      const t = num(p.target, 0), b = num(p.built, 0); if (!(t > 0)) return;
      const r = (b - t) / t;
      if (r < -0.15) add(r < -0.4 ? 'bad' : 'warn', 'prog', `«${p.name}» ناقصة ${r0(-r * 100)}%`, `المبني ${r0(b)} م² من المطلوب ${r0(t)} م².`, 'زيد طوابق أو كتلة لهاي الوظيفة.');
      else if (r > 0.25) add('warn', 'prog', `«${p.name}» زايدة ${r0(r * 100)}%`, `المبني ${r0(b)} م² والمطلوب ${r0(t)} م².`, 'حوّل جزء منها لوظيفة ناقصة أو قلّل الطوابق.');
      else if (b > 0) add('good', 'prog', `«${p.name}» قريبة من المطلوب`, `${r0(b)} من ${r0(t)} م².`, '');
    });
    if (anyFn && M.length >= 4 && !M.some(m => m.fn === 'circ' || m.mat === 'joint')) add('warn', 'move', 'ما اكو كتل حركة ومفاصل', 'بمشروع بيه كتل متعددة لازم مفاصل واضحة تربطها (ممرات، أروقة، بهو).', 'حدد كتل الربط بوظيفة «حركة ومفاصل» أو أضف أروقة مظللة.');
    // code checks
    const C = S.code;
    if (C) {
      if (C.escape && C.escape.ok === false) add('bad', 'move', 'مسافة الهروب للدرج أطول من المسموح', 'بعض أجزاء الطوابق بعيدة عن أقرب نواة درج.', 'أضف نوى درج (من «فحص الكود» زر اقتراح النوى).');
      if (C.stairs && C.stairs.ok === false) add('bad', 'move', 'تحتاج درجين هروب على الأقل', 'المبنى متعدد الطوابق ويحتاج مخرجين منفصلين.', 'أضف نواة درج ثانية بعيدة عن الأولى.');
      if (C.lifts && C.lifts.ok === false) add('warn', 'move', 'المصاعد ما تكفي', `المطلوب تقريباً ${num(C.lifts.required, 0)} مصعد.`, 'زيد نوى المصاعد أو وزّعها.');
      if (C.parking && C.parking.ok === false) add('warn', 'move', 'المواقف ما تكفي', 'عدد المواقف أقل من المطلوب للمساحة الطابقية.', 'أضف ساحة وقوف أو طابق تحت الأرض.');
    }
    const res = finish(F);
    res.stats = { coverage: cov, far: gfa / siteA, gfa, foot, sv, masses: M.length };
    return res;
  }

  function finish(F) {
    // penalties capped per category, so one topic (say five program lines) can't sink the whole score
    const CAP = { climate: 25, light: 20, mass: 15, prog: 20, move: 25 }, pen = {};
    F.forEach(f => { const v = f.lvl === 'bad' ? 12 : f.lvl === 'warn' ? 5 : 0; pen[f.cat] = (pen[f.cat] || 0) + v; });
    let score = 100; Object.keys(pen).forEach(k => { score -= Math.min(CAP[k] || 20, pen[k]); });
    const order = { bad: 0, warn: 1, good: 2 };
    F.sort((a, b) => order[a.lvl] - order[b.lvl]);
    return { score: Math.max(0, Math.min(100, score)), findings: F, CAT };
  }

  // ---------- Gemini ----------
  /** best text model from a /v1beta/models listing: newest "flash" that can generateContent (no image / tts / live / embedding) */
  function pickTextModel(list) {
    const ok = (list || []).filter(m => m && /generateContent/.test((m.supportedGenerationMethods || []).join(',')) && /gemini/i.test(m.name || '') && !/image|tts|audio|live|embed|vision|aqa|exp|preview|lite|thinking/i.test(m.name || ''));
    const ver = n => { const v = /gemini-(\d+(?:\.\d+)?)/.exec(n); return v ? parseFloat(v[1]) : 0; };
    const score = m => ver(m.name) * 10 + (/flash/.test(m.name) ? 2 : /pro/.test(m.name) ? 1 : 0);
    ok.sort((a, b) => score(b) - score(a));
    return ok.length ? String(ok[0].name).replace(/^models\//, '') : null;
  }

  function systemText() {
    return 'انت أستاذ عمارة بلجنة تحكيم مشاريع تخرج بقسم العمارة بجامعة واسط. تحچي بالعربي باللهجة العراقية، مختصر وعملي ومحترم، وتنقد مثل الأستاذ: '
      + 'نقاط قوة، مشاكل رئيسية مرتبة بالأهمية، وتوصيات محددة ينفذها الطالب على الماكيت (أرقام وأبعاد إذا تكدر). '
      + 'المشروع: المركز التعليمي والتدريبي الطبي، باب المعظم، بغداد (مناخ حار جاف، رياح شمالية غربية). '
      + 'اعتمد على الأرقام اللي تنطاك وعلى صورة الماكيت، ولا تخترع معلومات ما موجودة. اكتب بنقاط قصيرة وبدون مقدمات طويلة.';
  }

  /** request body: summary + offline findings + optional view image, then the chat history */
  function buildRequest(sum, findings, imageDataUrl, history, question) {
    const parts = [{ text: 'ملخص التصميم (JSON):\n' + JSON.stringify(compact(sum)) + '\n\nملاحظات الفحص التلقائي:\n' + (findings || []).map(f => `- [${f.lvl}] ${f.title}: ${f.detail}`).join('\n') }];
    const m = /^data:([^;,]+);base64,(.*)$/.exec(String(imageDataUrl || ''));
    if (m) parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
    parts.push({ text: question || 'انقد التصميم كأستاذ بلجنة التحكيم: نقاط القوة، أهم 5 مشاكل، وشنو أسوي بالضبط بالخطوة الجاية.' });
    const contents = [{ role: 'user', parts }];
    (history || []).forEach(h => contents.push({ role: h.role === 'model' ? 'model' : 'user', parts: [{ text: String(h.text || '') }] }));
    return { systemInstruction: { parts: [{ text: systemText() }] }, contents, generationConfig: { temperature: 0.6, maxOutputTokens: 1800 } };
  }
  function compact(sum) {
    const S = sum || {};
    return { site: S.site, floorHeight: S.fh, masses: (S.masses || []).map(m => ({ name: m.name, fn: m.fn, w: r0(m.w), d: r0(m.d), rot: r0(num(m.rot, 0)), floors: m.f, height: r0(m.h), area: r0(m.area), gfa: r0(m.gfa), court: m.court ? { w: r0(m.court.w), d: r0(m.court.d) } : undefined })), program: S.program, code: S.code };
  }

  function parseText(json) {
    const j = json || {};
    if (j.error) { const e = new Error(j.error.message || 'API error'); e.code = j.error.status; throw e; }
    const c = (j.candidates || [])[0], parts = (c && c.content && c.content.parts) || [];
    const t = parts.map(p => p.text || '').join('').trim();
    if (!t) { const e = new Error('empty'); e.code = 'EMPTY'; throw e; }
    return t;
  }

  /** safe, tiny markdown → HTML (escape first; **bold**, headings, bullet lists, line breaks) */
  function md(t) {
    const esc = String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const lines = esc.split(/\r?\n/), out = []; let inList = false;
    lines.forEach(l => {
      const b = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
      const li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(b), h = /^\s*#{1,4}\s+(.*)$/.exec(b);
      if (li) { if (!inList) { out.push('<ul>'); inList = true; } out.push('<li>' + li[1] + '</li>'); return; }
      if (inList) { out.push('</ul>'); inList = false; }
      if (h) out.push('<div class="cr-h">' + h[1] + '</div>'); else if (b.trim()) out.push('<p>' + b + '</p>');
    });
    if (inList) out.push('</ul>');
    return out.join('');
  }

  return { review, polyDist, pickTextModel, buildRequest, parseText, md, CAT, systemText };
});
