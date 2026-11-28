(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_PRES = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Jury presentation ("عرض المناقشة"): an ordered list of slides saved with the design, played full screen with
  // smooth camera moves. Slide kinds:
  //   title   – project title card over a view          view – a saved camera + display mode (colours, night, exploded)
  //   orbit   – slow turn around the building            compare – before/after split with diff colours
  //   sheet   – the presentation sheet                   evac – the evacuation simulation running
  // A slide: {id, k, title, note, cam?:{p,t,fov,o?}, mode?:{color, night, explode}, other?: design name}

  const KINDS = {
    title: 'عنوان المشروع', view: 'لقطة', orbit: 'دوران حول المبنى', compare: 'مقارنة قبل / بعد', sheet: 'اللوحة', evac: 'محاكاة الإخلاء',
  };
  const COLORS = ['white', 'fn', 'mat', 'xray'];
  let seq = 0;
  const uid = () => 's' + Date.now().toString(36) + (seq++).toString(36);

  function clean(s) {
    if (!s || typeof s !== 'object' || !KINDS[s.k]) return null;
    const o = { id: String(s.id || uid()), k: s.k, title: String(s.title || '').slice(0, 120), note: String(s.note || '').slice(0, 400) };
    if (s.cam && Array.isArray(s.cam.p) && Array.isArray(s.cam.t)) o.cam = { p: s.cam.p.slice(0, 3).map(Number), t: s.cam.t.slice(0, 3).map(Number), fov: Number(s.cam.fov) || 35, o: !!s.cam.o, om: s.cam.om || undefined, ci: s.cam.ci || undefined };
    const m = s.mode || {};
    o.mode = { color: COLORS.includes(m.color) ? m.color : 'white', night: !!m.night, explode: !!m.explode };
    if (s.k === 'compare' && s.other) o.other = String(s.other);
    return o;
  }
  function normalize(list) { return (Array.isArray(list) ? list : []).map(clean).filter(Boolean); }

  /** the auto deck: what to show, in a jury-friendly order (the app fills in the cameras) */
  function autoPlan(info) {
    const I = info || {}, L = [];
    L.push({ k: 'title', v: 'iso', title: I.title || 'المشروع', note: [I.designer, I.org].filter(Boolean).join(' · '), mode: { color: 'white' } });
    L.push({ k: 'view', v: 'top', title: 'الموقع والمسقط العام', note: 'توزيع الكتل على الموقع والفناءات والحركة', mode: { color: 'fn' } });
    L.push({ k: 'view', v: 'iso', title: 'الكتلة', note: 'التكوين العام وتدرج الارتفاعات', mode: { color: 'white' } });
    L.push({ k: 'view', v: 'eye', title: 'بمستوى الإنسان', note: 'كيف يشوف الزائر المبنى من المدخل', mode: { color: 'white' } });
    L.push({ k: 'view', v: 'iso', title: 'التوزيع الوظيفي', note: 'الوظائف بالألوان', mode: { color: 'fn', explode: true } });
    L.push({ k: 'view', v: 'iso2', title: 'المنظر الليلي', note: '', mode: { color: 'white', night: true } });
    if (I.other) L.push({ k: 'compare', title: 'تطوّر التصميم', note: 'قبل وبعد: الأخضر جديد، الأحمر محذوف، البرتقالي متغيّر', other: I.other });
    if (I.hasEvac) L.push({ k: 'evac', title: 'الإخلاء والحركة', note: 'محاكاة تقريبية لزمن الإخلاء والأبواب الأزحم' });
    L.push({ k: 'orbit', v: 'iso', title: 'الختام', note: I.title || '', mode: { color: 'white' } });
    if (I.hasSheet) L.push({ k: 'sheet', title: 'اللوحة النهائية', note: '' });
    return L;
  }

  function move(list, i, d) { const L = list.slice(), j = i + d; if (i < 0 || j < 0 || i >= L.length || j >= L.length) return L; [L[i], L[j]] = [L[j], L[i]]; return L; }

  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  /** camera in between two saved ones (positions and targets eased; field of view too) */
  function lerpCam(a, b, t) {
    const e = ease(Math.max(0, Math.min(1, t))), L = (x, y) => x + (y - x) * e;
    return { p: a.p.map((v, i) => L(v, b.p[i])), t: a.t.map((v, i) => L(v, b.t[i])), fov: L(a.fov || 35, b.fov || 35) };
  }
  /** a sensible move time: longer for far moves, 0.9–2.4 s */
  function moveTime(a, b) {
    if (!a || !b) return 0;
    const d = Math.hypot(...a.p.map((v, i) => v - b.p[i])) + Math.hypot(...a.t.map((v, i) => v - b.t[i]));
    return Math.max(0.9, Math.min(2.4, 0.9 + d / 120));
  }

  return { KINDS, normalize, clean, autoPlan, move, lerpCam, moveTime, ease, uid };
});
