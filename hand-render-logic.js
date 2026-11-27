(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MC3D_HANDRENDER = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Hand-drawn look for a rendered view: pure pixel filters on ImageData-like {width,height,data(RGBA)}.
  //  pencil:     wobbly graphite outlines (Sobel edges), cross-hatching by tone, paper grain.
  //  watercolor: soft washes (blur + posterise), warm light / cool shadow tint, wet darker edges, pigment grain,
  //              light pencil lines on top; near-white areas stay bare paper.
  // Deterministic: same input + seed → same output.

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  /** smooth value noise in [0,1) at a cell size in px */
  function noise(x, y, cell, s) {
    const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  function lum(img) { const n = img.width * img.height, d = img.data, L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255; return L; }
  /** separable box blur of one float channel, radius r (sliding window) */
  function blur1(src, W, H, r) {
    if (r < 1) return src.slice();
    const tmp = new Float32Array(W * H), out = new Float32Array(W * H), k = 1 / (2 * r + 1);
    for (let y = 0; y < H; y++) { let s = 0; const o = y * W; for (let x = -r; x <= r; x++) s += src[o + clamp(x, 0, W - 1)];
      for (let x = 0; x < W; x++) { tmp[o + x] = s * k; s += src[o + Math.min(W - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, H - 1) * W + x];
      for (let y = 0; y < H; y++) { out[y * W + x] = s * k; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
    return out;
  }
  /** Sobel magnitude, sampled at a wobbly offset (hand jitter) */
  function edges(L, W, H, wob, seed) {
    const E = new Float32Array(W * H), at = (x, y) => L[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
    const cell = Math.max(8, W / 60);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ox = wob ? Math.round((noise(x, y, cell, seed) - 0.5) * 2 * wob) : 0, oy = wob ? Math.round((noise(x, y, cell, seed + 7) - 0.5) * 2 * wob) : 0;
      const X = x + ox, Y = y + oy;
      const gx = -at(X - 1, Y - 1) - 2 * at(X - 1, Y) - at(X - 1, Y + 1) + at(X + 1, Y - 1) + 2 * at(X + 1, Y) + at(X + 1, Y + 1);
      const gy = -at(X - 1, Y - 1) - 2 * at(X, Y - 1) - at(X + 1, Y - 1) + at(X - 1, Y + 1) + 2 * at(X, Y + 1) + at(X + 1, Y + 1);
      E[y * W + x] = Math.hypot(gx, gy);
    }
    return E;
  }
  const PAPER = [250, 247, 240];
  /** auto-contrast: stretch so the 2nd..99th percentile of luminance fills 0..1 (a pale white model gets real shading) */
  function stretch(L) {
    const hist = new Uint32Array(256); for (let i = 0; i < L.length; i++) hist[Math.min(255, Math.max(0, Math.round(L[i] * 255)))]++;
    const at = q => { let s = 0, lim = L.length * q; for (let k = 0; k < 256; k++) { s += hist[k]; if (s >= lim) return k / 255; } return 1; };
    const lo = at(0.02), hi = at(0.99);
    if (hi - lo < 0.15) return { lo: 0, k: 1, f: v => clamp(v, 0, 1) };        // (nearly) flat image: leave it
    const k = 1 / (hi - lo);
    return { lo, k, f: v => clamp((v - lo) * k, 0, 1) };
  }

  /**
   * shared prep: lightness field (auto-contrast; with opts.normal — a view-space normal pass, black = empty — the faces
   * are shaded from a fixed upper-left light so a plain white model still reads), edges, model mask.
   */
  function prep(img, o, wob, seed) {
    const W = img.width, H = img.height, n = W * H, L0 = lum(img), st = stretch(L0), Lf = new Float32Array(n), mask = new Uint8Array(n);
    const N = o.normal && o.normal.width === W && o.normal.height === H ? o.normal.data : null;
    const lx = -0.45, ly = 0.75, lz = 0.5, ll = Math.hypot(lx, ly, lz);
    for (let i = 0; i < n; i++) {
      let v = st.f(L0[i]);
      if (N) {
        const r = N[i * 4], g = N[i * 4 + 1], b = N[i * 4 + 2];
        if (r + g + b > 24) {
          mask[i] = 1;
          const nx = r / 127.5 - 1, ny = g / 127.5 - 1, nz = b / 127.5 - 1, nl = Math.hypot(nx, ny, nz) || 1;
          const sh = 0.28 + 0.72 * Math.max(0, (nx * lx + ny * ly + nz * lz) / (nl * ll));
          v = Math.min(v, sh);
        }
      } else mask[i] = v < 0.985 ? 1 : 0;
      Lf[i] = v;
    }
    const E = edges(Lf, W, H, wob, seed), E0 = edges(L0, W, H, wob, seed);
    for (let i = 0; i < n; i++) E[i] = Math.max(E[i], E0[i]);
    return { W, H, n, L0, st, Lf, E, mask };
  }

  function pencil(img, opts) {
    const o = opts || {}, W = img.width, H = img.height, seed = o.seed | 0 || 1, str = clamp(o.strength === undefined ? 0.6 : o.strength, 0, 1);
    const sc = Math.max(1, W / 1200);                                 // scale details with the image size
    const P = prep(img, o, 1.6 * sc, seed), E = P.E, Ls = blur1(P.Lf, W, H, Math.round(1.5 * sc));
    const out = new Uint8ClampedArray(W * H * 4), sp = 5.5 * sc, G = [58, 60, 70];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, dark = 1 - Ls[i];
      const e = clamp((E[i] - 0.12) / 0.5, 0, 1);
      const jit = (noise(x, y, 30 * sc, seed + 3) - 0.5) * sp * 0.8;
      const line = (u, w) => { const f = ((u + jit) / sp) % 1, d = Math.abs((f < 0 ? f + 1 : f) - 0.5) * 2; return clamp((w - d) / 0.25 + 0.5, 0, 1); }; // stripe profile
      let hatch = 0;
      if (dark > 0.18) hatch = Math.max(hatch, line(x + y, 0.22 + 0.25 * str) * clamp((dark - 0.18) * 3, 0, 1) * 0.55);
      if (dark > 0.42) hatch = Math.max(hatch, line(x - y + 1000, 0.22 + 0.25 * str) * clamp((dark - 0.42) * 3, 0, 1) * 0.6);
      if (dark > 0.68) hatch = Math.max(hatch, line(y * 1.0, 0.25) * clamp((dark - 0.68) * 3, 0, 1) * 0.6);
      hatch *= 0.65 + 0.35 * noise(x, y, 6 * sc, seed + 11);           // broken, uneven pressure
      const tone = dark * 0.18 * str;                                 // a light smudge under the hatching
      const v = clamp(Math.max(e * (0.75 + 0.25 * str), hatch, tone), 0, 1);
      const grain = (hash(x, y, seed + 5) - 0.5) * 0.06 + (noise(x, y, 3 * sc, seed + 9) - 0.5) * 0.05;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = clamp(PAPER[c] * (1 - v) + G[c] * v + grain * 255 * (1 - v * 0.6), 0, 255);
      out[i * 4 + 3] = 255;
    }
    return { width: W, height: H, data: out };
  }

  function watercolor(img, opts) {
    const o = opts || {}, W = img.width, H = img.height, seed = o.seed | 0 || 1, str = clamp(o.strength === undefined ? 0.6 : o.strength, 0, 1);
    const sc = Math.max(1, W / 1200), d = img.data;
    const P = prep(img, o, 1.2 * sc, seed), n = P.n, E = P.E;
    // colour carried with the shading: keep the hue of the source, take the lightness from the shaded field
    const ch = [0, 1, 2].map(c => { const a = new Float32Array(n); for (let i = 0; i < n; i++) { const lc = Math.max(0.05, P.st.f(P.L0[i])); a[i] = clamp(P.st.f(d[i * 4 + c] / 255) * P.Lf[i] / lc, 0, 1); } return a; });
    const sat = new Float32Array(n); for (let i = 0; i < n; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; sat[i] = (Math.max(r, g, b) - Math.min(r, g, b)) / 255; }
    // 1. soft washes: blur, posterise, blur a little again (patchy pools of colour)
    const r1 = Math.round(3 * sc), q = 7;
    const wash = ch.map(a => { const b = blur1(a, W, H, r1); for (let i = 0; i < n; i++) b[i] = Math.round(b[i] * q) / q; return blur1(b, W, H, Math.round(1.5 * sc)); });
    const wl = new Float32Array(n); for (let i = 0; i < n; i++) wl[i] = 0.299 * wash[0][i] + 0.587 * wash[1][i] + 0.114 * wash[2][i];
    const WE = edges(wl, W, H, 0, seed);                              // wet edges = where the washes meet
    const mk = new Float32Array(n); for (let i = 0; i < n; i++) mk[i] = P.mask[i]; const mb = blur1(mk, W, H, Math.round(2 * sc)); // soft-edged bleed
    const warm = [0.93, 0.80, 0.58], cool = [0.42, 0.50, 0.70];        // ochre light, blue-violet shadow
    const out = new Uint8ClampedArray(n * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, l = 0.35 + 0.65 * wl[i];
      const bare = Math.max(1 - clamp(mb[i] * 1.6 * (0.8 + 0.4 * noise(x, y, 14 * sc, seed + 8)), 0, 1), clamp((l - 0.97) / 0.03, 0, 1)); // empty: bare paper
      const vary = 0.85 + 0.3 * noise(x, y, 70 * sc, seed + 1);         // uneven wash
      const gran = 1 - (noise(x, y, 2.5 * sc, seed + 2) * 0.10 + hash(x, y, seed + 4) * 0.05) * str;
      const we = clamp((WE[i] - 0.05) / 0.35, 0, 1) * 0.35 * str;
      const pen = clamp((E[i] - 0.15) / 0.6, 0, 1) * 0.55;
      const tw = clamp(0.45 * str + 0.4 * (1 - clamp(sat[i] * 4, 0, 1)), 0, 0.9);  // grey (white-mode) models get more tint
      for (let c = 0; c < 3; c++) {
        const tint = cool[c] + (warm[c] - cool[c]) * clamp((l - 0.25) / 0.65, 0, 1);
        let v = wash[c][i] * (1 - tw) + tint * (0.55 + 0.5 * l) * tw;  // pigment = source colour pulled towards warm/cool
        v = 1 - (1 - v) * vary * (0.42 + 0.3 * str);                      // diluted: light, airy washes
        v = v * gran * (1 - we);
        v = v * (1 - bare) + bare;
        v = v * (1 - pen) + 0.24 * pen;                                   // pencil underdrawing
        const paper = (noise(x, y, 3 * sc, seed + 6) - 0.5) * 0.04;
        out[i * 4 + c] = clamp((v * (PAPER[c] / 255) + paper) * 255, 0, 255);
      }
      out[i * 4 + 3] = 255;
    }
    return { width: W, height: H, data: out };
  }

  function render(img, style, opts) { return style === 'watercolor' ? watercolor(img, opts) : pencil(img, opts); }
  return { render, pencil, watercolor, noise, blur1 };
});
