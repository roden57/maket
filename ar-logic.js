(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_AR = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // AR on the phone: scale presets, the phone link (a published review link + &ar=1 opens the AR viewer straight
  // away), and the size text shown before placing the model. The GLB itself is built in the app (three.js exporter)
  // and shown with <model-viewer> (WebXR on Android, Quick Look on iPhone).

  const SCALES = [
    { k: 500, n: 'ماكيت طاولة 1:500' },
    { k: 200, n: 'ماكيت كبير 1:200' },
    { k: 100, n: '1:100' },
    { k: 1, n: 'حجم حقيقي 1:1 (بالموقع)' },
  ];

  /** phone link for a published review id */
  function link(pub, id) {
    const base = String(pub || '').replace(/[?#].*$/, '');
    return base + (base.includes('?') ? '&' : '?') + 'r=' + encodeURIComponent(id) + '&ar=1';
  }

  /** does this page address ask to open AR straight away? */
  function wants(search) {
    try { const q = new URLSearchParams(search || ''); return !!q.get('r') && q.get('ar') === '1'; } catch (e) { return false; }
  }

  /** model size at a scale: {w,d,h} in metres + Arabic text ("62 × 48 سم، ارتفاع 4 سم") */
  function sizeAt(box, k) {
    const s = 1 / Math.max(1, Number(k) || 1), w = (box.x1 - box.x0) * s, d = (box.z1 - box.z0) * s, h = (box.y1 - box.y0) * s;
    const f = v => (v >= 1 ? v.toFixed(v >= 10 ? 0 : 1) + ' م' : Math.max(1, Math.round(v * 100)) + ' سم');
    return { w, d, h, text: `${f(w)} × ${f(d)}، ارتفاع ${f(h)}` };
  }

  /** move a bounding box so its footprint is centred on 0,0 and it stands on y = 0: returns the offset to add */
  function centreOffset(box) { return { x: -(box.x0 + box.x1) / 2, y: -box.y0, z: -(box.z0 + box.z1) / 2 }; }

  return { SCALES, link, wants, sizeAt, centreOffset };
});
