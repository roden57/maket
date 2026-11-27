(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MC3D_SKIMG = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Photo / scan of a hand sketch → closed shapes (pixel contours), all in the browser.
  //   1. adaptive threshold → ink mask (works with uneven light in phone photos)
  //   2. remove specks, close small gaps in the pen lines
  //   3. flood the paper from the image border: blank areas the flood cannot reach are enclosed by lines = shapes
  //   4. each enclosed area grows back over half the line width (boundary sits on the line), then its outline is traced
  //   5. an area that sits inside another kept shape is that shape's hole (a courtyard); the sheet of paper itself
  //      (an area touching the photo border on 3+ sides) is ignored.
  // Writing and dimension lines are not closed (or are tiny), so they do not become shapes.

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function toGray(img) {
    const { width: W, height: H, data } = img, g = new Float32Array(W * H);
    for (let i = 0, j = 0; i < W * H; i++, j += 4) {
      const a = data[j + 3] / 255;
      g[i] = (0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]) * a + 255 * (1 - a);
    }
    return g;
  }

  function adaptiveInk(g, W, H, win, t) {
    const I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
    const r = win >> 1, ink = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
        const s = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
        const m = s / ((x1 - x0) * (y1 - y0)), v = g[y * W + x];
        ink[y * W + x] = (v < m * (1 - t) && v < 215) ? 1 : 0;
      }
    }
    return ink;
  }

  // square dilation / erosion with radius r (separable)
  function morph(M, W, H, r, dilate) {
    if (r <= 0) return M;
    const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
    const pass = (src, dst, horiz) => {
      for (let a = 0; a < (horiz ? H : W); a++) {
        let cnt = 0; const n = horiz ? W : H, at = k => horiz ? a * W + k : k * W + a;
        for (let k = 0; k < Math.min(n, r); k++) cnt += src[at(k)];
        for (let k = 0; k < n; k++) {
          if (k + r < n) cnt += src[at(k + r)];
          if (k - r - 1 >= 0) cnt -= src[at(k - r - 1)];
          const span = Math.min(n - 1, k + r) - Math.max(0, k - r) + 1;
          dst[at(k)] = dilate ? (cnt > 0 ? 1 : 0) : (cnt === span ? 1 : 0);
        }
      }
    };
    pass(M, tmp, true); pass(tmp, out, false);
    return out;
  }

  /** connected components (4-connectivity) of mask==1; returns {lab, comps:[{id,n,x0,y0,x1,y1}]} */
  function components(M, W, H) {
    const lab = new Int32Array(W * H), comps = [], st = new Int32Array(W * H);
    let id = 0;
    for (let s = 0; s < W * H; s++) {
      if (!M[s] || lab[s]) continue;
      id++; let sp = 0; st[sp++] = s; lab[s] = id;
      const c = { id, n: 0, x0: W, y0: H, x1: -1, y1: -1 };
      while (sp) {
        const p = st[--sp], x = p % W, y = (p / W) | 0;
        c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        if (x > 0 && M[p - 1] && !lab[p - 1]) { lab[p - 1] = id; st[sp++] = p - 1; }
        if (x < W - 1 && M[p + 1] && !lab[p + 1]) { lab[p + 1] = id; st[sp++] = p + 1; }
        if (y > 0 && M[p - W] && !lab[p - W]) { lab[p - W] = id; st[sp++] = p - W; }
        if (y < H - 1 && M[p + W] && !lab[p + W]) { lab[p + W] = id; st[sp++] = p + W; }
      }
      comps.push(c);
    }
    return { lab, comps };
  }

  /** Moore-neighbour outer boundary of the pixels where test(x,y) is true, starting at the first such pixel in raster order */
  function trace(test, W, H, sx, sy) {
    const D = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && test(x, y);
    const out = [[sx, sy]];
    let cx = sx, cy = sy, bdir = 0; // backtrack is west of the start pixel
    for (let guard = 0; guard < 4 * W * H; guard++) {
      let found = -1;
      for (let k = 1; k <= 8; k++) {
        const d = (bdir + k) % 8;
        if (inside(cx + D[d][0], cy + D[d][1])) { found = d; break; }
      }
      if (found < 0) break; // single pixel
      cx += D[found][0]; cy += D[found][1];
      bdir = (found + 5) % 8; // the direction (from the new pixel) of the last empty neighbour checked
      if (cx === sx && cy === sy) break;
      out.push([cx, cy]);
    }
    return out;
  }

  function polyArea(P) { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(a / 2); }
  function pip(P, x, y) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c; } return c; }

  /**
   * img: {width, height, data: RGBA Uint8ClampedArray}. opts: {sensitivity 0..1 (more = fainter lines count), gap (px, closing radius),
   *   keepPaper (keep an area that covers the whole photo — for a building outline drawn edge to edge)}
   * returns {W,H, stroke (px), shapes:[{id, contour:[[x,y]...], area (px²), cx, cy, holeOf (index or -1)}], paper:n}
   */
  function detect(img, opts) {
    const o = opts || {}, W = img.width, H = img.height, N = W * H;
    const sens = clamp(o.sensitivity === undefined ? 0.5 : +o.sensitivity, 0, 1);
    const g = toGray(img);
    const win = (Math.max(15, Math.round(Math.min(W, H) / 12)) | 1);
    let ink = adaptiveInk(g, W, H, win, 0.24 - 0.16 * sens);
    // remove specks (dust, paper grain)
    const ci = components(ink, W, H), minSpeck = Math.max(4, Math.round(N * 0.00004));
    const small = new Set(ci.comps.filter(c => c.n < minSpeck).map(c => c.id));
    if (small.size) for (let i = 0; i < N; i++) if (ink[i] && small.has(ci.lab[i])) ink[i] = 0;
    // close small gaps in hand-drawn lines
    const gap = o.gap !== undefined ? Math.max(0, Math.round(o.gap)) : Math.max(1, Math.round(Math.min(W, H) / 220));
    ink = morph(morph(ink, W, H, gap, true), W, H, gap, false);
    // stroke width: median horizontal ink run
    const runs = [];
    for (let y = 0; y < H; y += 3) { let r = 0; for (let x = 0; x < W; x++) { if (ink[y * W + x]) r++; else if (r) { runs.push(r); r = 0; } } }
    runs.sort((a, b) => a - b);
    const stroke = runs.length ? clamp(runs[runs.length >> 1], 1, 40) : 2;
    // flood the blank paper from the image border
    const out = new Uint8Array(N), st = new Int32Array(N); let sp = 0;
    const push = p => { if (!ink[p] && !out[p]) { out[p] = 1; st[sp++] = p; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (sp) { const p = st[--sp], x = p % W, y = (p / W) | 0; if (x > 0) push(p - 1); if (x < W - 1) push(p + 1); if (y > 0) push(p - W); if (y < H - 1) push(p + W); }
    const enclosed = new Uint8Array(N);
    for (let i = 0; i < N; i++) enclosed[i] = (!ink[i] && !out[i]) ? 1 : 0;
    const cc = components(enclosed, W, H), minArea = Math.max(30, N * 0.0015);
    const grow = Math.max(1, Math.round(stroke / 2 + gap / 2));
    const shapes = [];
    let paper = 0;
    cc.comps.forEach(c => {
      if (c.n < minArea) return;
      // the sheet of paper: covers most of the photo and runs close to its edges on 3+ sides
      const m = Math.max(2, Math.round(Math.min(W, H) * 0.08));
      const touches = (c.x0 <= m) + (c.y0 <= m) + (c.x1 >= W - 1 - m) + (c.y1 >= H - 1 - m);
      if (!o.keepPaper && touches >= 3 && (c.x1 - c.x0) > 0.7 * W && (c.y1 - c.y0) > 0.7 * H) { paper++; return; }
      // grow over the surrounding line up to half its width so the outline sits on the pen line
      const gx0 = Math.max(0, c.x0 - grow - 1), gy0 = Math.max(0, c.y0 - grow - 1), gx1 = Math.min(W - 1, c.x1 + grow + 1), gy1 = Math.min(H - 1, c.y1 + grow + 1);
      const bw = gx1 - gx0 + 1, bh = gy1 - gy0 + 1, M = new Uint8Array(bw * bh);
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (cc.lab[y * W + x] === c.id) M[(y - gy0) * bw + (x - gx0)] = 1;
      let frontier = [];
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (M[y * bw + x]) frontier.push(y * bw + x);
      for (let step = 0; step < grow; step++) {
        const next = [];
        frontier.forEach(p => { const x = p % bw, y = (p / bw) | 0; [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].forEach(([nx, ny]) => { if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) return; const q = ny * bw + nx; if (M[q]) return; if (!ink[(ny + gy0) * W + (nx + gx0)]) return; M[q] = 2; next.push(q); }); });
        frontier = next;
      }
      let sx = -1, sy = -1;
      for (let i = 0; i < bw * bh && sx < 0; i++) if (M[i]) { sx = i % bw; sy = (i / bw) | 0; }
      const raw = trace((x, y) => M[y * bw + x] > 0, bw, bh, sx, sy).map(([x, y]) => [x + gx0, y + gy0]);
      if (raw.length < 4) return;
      const contour = raw.filter((p, i) => i % 2 === 0);
      const area = polyArea(contour);
      const cx = contour.reduce((s, p) => s + p[0], 0) / contour.length, cy = contour.reduce((s, p) => s + p[1], 0) / contour.length;
      shapes.push({ id: c.id, contour, area, cx, cy, holeOf: -1 });
    });
    // holes: a shape whose centre lies inside a bigger kept shape (the smallest such) is that shape's courtyard
    shapes.forEach((s, i) => {
      let best = -1;
      shapes.forEach((p, j) => { if (j === i || p.area <= s.area * 1.2) return; if (pip(p.contour, s.cx, s.cy) && (best < 0 || p.area < shapes[best].area)) best = j; });
      s.holeOf = best;
    });
    return { W, H, stroke, gap, shapes, paper };
  }

  /** bounding box (px) of the outer shapes, for scaling the sketch to metres */
  function extent(shapes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    shapes.filter(s => s.holeOf < 0).forEach(s => s.contour.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }));
    return x1 < x0 ? null : { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }

  return { detect, extent, trace, components, morph, polyArea, pip };
});
