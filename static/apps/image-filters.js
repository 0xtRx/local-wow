// Photo filters: 40+ presets, fine-tuning, before/after slider, .cube LUT import and batch export. All in the browser.
(() => {
  const { T, esc, save, zip, size } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="if-dz"></div>
    <div class="if-ed x-stack" hidden>
      <div class="if-strip"></div>
      <div class="lp-main">
        <div class="card-panel x-stack">
          <div class="lp-cmp if-cmp"><canvas class="lp-a"></canvas><canvas class="lp-b"></canvas><div class="lp-line"><span>${T("Before")}</span><span>${T("After")}</span></div></div>
          <div class="if-sliders">
            <label>${T("Strength")} <b class="if-v" data-for="strength">100</b><input type="range" data-k="strength" min="0" max="100" value="100"></label>
            <label>${T("Exposure")} <b class="if-v" data-for="exposure">0</b><input type="range" data-k="exposure" min="-100" max="100" value="0"></label>
            <label>${T("Contrast")} <b class="if-v" data-for="contrast">0</b><input type="range" data-k="contrast" min="-100" max="100" value="0"></label>
            <label>${T("Saturation")} <b class="if-v" data-for="saturation">0</b><input type="range" data-k="saturation" min="-100" max="100" value="0"></label>
            <label>${T("Warmth")} <b class="if-v" data-for="warmth">0</b><input type="range" data-k="warmth" min="-100" max="100" value="0"></label>
            <label>${T("Fade")} <b class="if-v" data-for="fade">0</b><input type="range" data-k="fade" min="0" max="100" value="0"></label>
            <label>${T("Vignette")} <b class="if-v" data-for="vignette">0</b><input type="range" data-k="vignette" min="0" max="100" value="0"></label>
            <label>${T("Grain")} <b class="if-v" data-for="grain">0</b><input type="range" data-k="grain" min="0" max="100" value="0"></label>
          </div>
          <div class="x-row"><button type="button" class="btn ghost small if-reset">${T("Reset adjustments")}</button><span class="x-faint if-hint">${T("Drag across the picture to compare. Hold the picture to see the original.")}</span></div>
          <div class="x-row if-export">
            <select class="if-fmt" style="width:auto"><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select>
            <select class="if-max" style="width:auto"><option value="0">${T("Original size")}</option><option value="3840">${T("Max. {n} px", { n: 3840 })}</option><option value="2048">${T("Max. {n} px", { n: 2048 })}</option><option value="1080">${T("Max. {n} px", { n: 1080 })}</option></select>
            <button type="button" class="btn primary if-save">⬇ ${T("Download photo")}</button>
            <button type="button" class="btn primary if-all" hidden>⬇ ${T("Download all ({n})", { n: 0 })}</button>
            <button type="button" class="btn ghost if-cube">${T("Save look as LUT (.cube)")}</button>
            <label class="btn ghost if-more">＋ ${T("Add photos")}<input type="file" accept="image/*" multiple hidden></label>
          </div>
          <div class="x-bar if-prog" hidden><i style="width:0"></i></div>
        </div>
        <div class="card-panel x-stack lp-side">
          <input type="search" class="if-q" placeholder="${T("Search filters")}">
          <div class="x-tabs if-cats"></div>
          <div class="lp-grid if-grid"></div>
          <label class="btn ghost small">＋ ${T("Import .cube LUTs")}<input type="file" class="if-luts" accept=".cube" multiple hidden></label>
        </div>
      </div>
    </div></div>`;
  const $ = s => root.querySelector(s);
  const ca = $(".lp-a"), cb = $(".lp-b");

  // ---------- color math ----------
  const clamp = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const lum = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
  const mix = (a, b, t) => a + (b - a) * t;
  const scurve = (x, k) => { const y = 1 / (1 + Math.exp(-k * (x - .5))), lo = 1 / (1 + Math.exp(k * .5)), hi = 1 / (1 + Math.exp(-k * .5)); return (y - lo) / (hi - lo); };
  const hex = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  function hueRot(deg) {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return [.213 + c * .787 - s * .213, .715 - c * .715 - s * .715, .072 - c * .072 + s * .928,
      .213 - c * .213 + s * .143, .715 + c * .285 + s * .140, .072 - c * .072 - s * .283,
      .213 - c * .213 - s * .787, .715 - c * .715 + s * .715, .072 + c * .928 + s * .072];
  }
  // A look is a plain object; colorFn turns it into (r,g,b)=>[r,g,b]. Spatial parts (vignette, grain, glow) are drawn after.
  function colorFn(p) {
    const ex = Math.pow(2, p.exposure || 0), hm = p.hue ? hueRot(p.hue) : null;
    const lift = p.lift || [0, 0, 0], gain = p.gain || [1, 1, 1], gam = p.gamma || [1, 1, 1];
    const duo = p.duotone && [hex(p.duotone[0]), hex(p.duotone[1])], tone = p.tone && hex(p.tone);
    const sh = p.split && hex(p.split[0]), hl = p.split && hex(p.split[1]), sa = p.split ? p.split[2] : 0;
    return (r, g, b) => {
      r *= ex; g *= ex; b *= ex;
      if (p.temp) { r += p.temp * .08; b -= p.temp * .08; }
      if (p.tint) { g -= p.tint * .06; }
      if (p.contrast) { const k = p.contrast; if (k > 0) { r = mix(r, scurve(clamp(r), 7), k); g = mix(g, scurve(clamp(g), 7), k); b = mix(b, scurve(clamp(b), 7), k); } else { r = .5 + (r - .5) * (1 + k); g = .5 + (g - .5) * (1 + k); b = .5 + (b - .5) * (1 + k); } }
      r = clamp(r); g = clamp(g); b = clamp(b);
      if (gam[0] !== 1 || gam[1] !== 1 || gam[2] !== 1) { r = Math.pow(r, gam[0]); g = Math.pow(g, gam[1]); b = Math.pow(b, gam[2]); }
      r = lift[0] + r * (gain[0] - lift[0]); g = lift[1] + g * (gain[1] - lift[1]); b = lift[2] + b * (gain[2] - lift[2]);
      if (hm) { const x = r, y = g, z = b; r = hm[0] * x + hm[1] * y + hm[2] * z; g = hm[3] * x + hm[4] * y + hm[5] * z; b = hm[6] * x + hm[7] * y + hm[8] * z; }
      if (p.sat != null && p.sat !== 1) { const l = lum(r, g, b); r = mix(l, r, p.sat); g = mix(l, g, p.sat); b = mix(l, b, p.sat); }
      if (p.vib) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = 1 + p.vib * (1 - (mx - mn)), l = lum(r, g, b); r = mix(l, r, s); g = mix(l, g, s); b = mix(l, b, s); }
      if (p.bw) { const w = p.bw, l = clamp(r * w[0] + g * w[1] + b * w[2]); r = g = b = l; }
      if (tone) { const l = lum(r, g, b), t = p.toneAmt ?? 1; r = mix(r, l * tone[0] * 1.25, t); g = mix(g, l * tone[1] * 1.25, t); b = mix(b, l * tone[2] * 1.25, t); }
      if (duo) { const l = clamp(lum(r, g, b)); r = mix(duo[0][0], duo[1][0], l); g = mix(duo[0][1], duo[1][1], l); b = mix(duo[0][2], duo[1][2], l); }
      if (sa) { const l = clamp(lum(r, g, b)), ws = (1 - l) * sa, wh = l * sa; r += (sh[0] - .5) * ws + (hl[0] - .5) * wh; g += (sh[1] - .5) * ws + (hl[1] - .5) * wh; b += (sh[2] - .5) * ws + (hl[2] - .5) * wh; }
      if (p.fade) { r = p.fade + r * (1 - p.fade * 1.15); g = p.fade + g * (1 - p.fade * 1.15); b = p.fade + b * (1 - p.fade * 1.15); }
      if (p.post) [r, g, b] = p.post(r, g, b);
      return [clamp(r), clamp(g), clamp(b)];
    };
  }
  const BW = [.3, .59, .11];
  // name, category, look
  const PRESETS = [
    ["Original", "natural", {}],
    ["Vivid", "natural", { contrast: .25, vib: .5, sat: 1.1 }],
    ["Bright & airy", "natural", { exposure: .25, contrast: -.15, sat: .9, temp: -.1, lift: [.04, .04, .05] }],
    ["Warm", "natural", { temp: .45, vib: .15 }],
    ["Cool", "natural", { temp: -.45, tint: .05 }],
    ["Punchy", "natural", { contrast: .5, vib: .4, vignette: .25 }],
    ["Soft", "natural", { contrast: -.25, sat: .85, glow: .25, lift: [.03, .03, .03] }],
    ["Golden hour", "natural", { temp: .6, tint: -.1, contrast: .15, split: ["#3a2a5a", "#ffb347", .25], vib: .2 }],
    ["Food", "natural", { temp: .25, vib: .55, contrast: .2, exposure: .1 }],
    ["Portrait", "natural", { temp: .15, sat: .9, contrast: .1, glow: .15, lift: [.02, .015, .01] }],
    ["Vintage", "vintage", { sat: .7, fade: .1, temp: .3, lift: [.08, .05, .02], gain: [1, .95, .82], vignette: .35, grain: .2 }],
    ["Retro 70s", "vintage", { sat: .8, temp: .5, tint: -.15, fade: .12, gamma: [.92, 1, 1.15], grain: .2 }],
    ["Polaroid", "vintage", { contrast: -.1, fade: .08, lift: [.06, .07, .09], gain: [1, .97, .9], sat: .85, vignette: .2 }],
    ["Faded", "vintage", { fade: .18, sat: .75, contrast: -.15 }],
    ["Sepia", "vintage", { bw: BW, tone: "#c8a27a", grain: .15, vignette: .3 }],
    ["Old photo", "vintage", { bw: BW, tone: "#b89464", fade: .12, contrast: .15, grain: .45, vignette: .55 }],
    ["Lomo", "vintage", { contrast: .6, sat: 1.25, vignette: .7, gamma: [.95, .95, 1.1] }],
    ["Cross process", "vintage", { gamma: [.85, .9, 1.3], gain: [1, 1.03, .82], lift: [0, 0, .12], contrast: .3 }],
    ["Kodak-like warm film", "film", { temp: .25, contrast: .25, lift: [.03, .02, 0], split: ["#1d4b5c", "#ffcf8f", .2], grain: .15 }],
    ["Fuji-like greens", "film", { tint: .1, gamma: [1, .95, 1], contrast: .2, sat: 1.05, split: ["#1f4f45", "#ffe6c7", .15], grain: .12 }],
    ["Portra-style", "film", { temp: .2, sat: .85, contrast: .05, lift: [.04, .035, .03], glow: .1, grain: .1 }],
    ["Cinestill-style", "film", { temp: -.2, contrast: .3, glow: .35, split: ["#123f55", "#ff8c5a", .2], grain: .15 }],
    ["Expired film", "film", { tint: -.2, gamma: [.9, 1.05, 1.1], fade: .1, sat: .8, grain: .35, vignette: .3 }],
    ["Matte film", "film", { fade: .08, contrast: .2, sat: .9, grain: .12 }],
    ["Black & white", "bw", { bw: BW, contrast: .25 }],
    ["High-contrast B&W", "bw", { bw: BW, contrast: .8, vignette: .2 }],
    ["Soft B&W", "bw", { bw: BW, contrast: -.15, fade: .06 }],
    ["Noir", "bw", { bw: [.2, .55, .25], contrast: .9, exposure: -.2, vignette: .6, grain: .2 }],
    ["Red filter B&W", "bw", { bw: [.8, .2, 0], contrast: .35 }],
    ["Silver", "bw", { bw: BW, tone: "#bcc6d0", toneAmt: .6, contrast: .3 }],
    ["Selenium", "bw", { bw: BW, tone: "#a88b9c", toneAmt: .7, contrast: .3 }],
    ["Teal & orange", "cinematic", { contrast: .3, split: ["#008080", "#ff9f40", .45], vib: .15 }],
    ["Blockbuster", "cinematic", { contrast: .45, split: ["#0a5e7a", "#ffb070", .35], sat: .9, vignette: .3 }],
    ["Moody", "cinematic", { exposure: -.2, sat: .7, contrast: .3, temp: -.15, fade: .05, vignette: .4 }],
    ["Bleach bypass", "cinematic", { sat: .45, contrast: .7, gain: [1, 1, .98] }],
    ["Night blue", "cinematic", { exposure: -.25, temp: -.7, sat: .7, contrast: .2, vignette: .4 }],
    ["Desert heat", "cinematic", { temp: .8, tint: -.1, contrast: .25, sat: .9, fade: .04 }],
    ["Arctic", "cinematic", { temp: -.6, sat: .7, exposure: .1, contrast: .1 }],
    ["Duotone blue", "duotone", { duotone: ["#0b1d51", "#8fd3ff"] }],
    ["Duotone pink", "duotone", { duotone: ["#3d0a4f", "#ff8ac2"] }],
    ["Duotone green", "duotone", { duotone: ["#202020", "#9bc139"] }],
    ["Duotone sunset", "duotone", { duotone: ["#4b1248", "#f0c27b"] }],
    ["Duotone teal", "duotone", { duotone: ["#0f2027", "#1abc9c"] }],
    ["Pop art", "creative", { contrast: .8, sat: 1.8, post: (r, g, b) => [Math.round(r * 4) / 4, Math.round(g * 4) / 4, Math.round(b * 4) / 4] }],
    ["Infrared", "creative", { post: (r, g, b) => { const l = clamp(g * 1.2 + r * .2 - b * .2); return [l, l * .95, l * .9]; }, contrast: .3, glow: .3 }],
    ["Dreamy", "creative", { glow: .55, exposure: .15, contrast: -.15, sat: .9, temp: .1 }],
    ["Neon", "creative", { hue: 20, sat: 1.6, contrast: .5, split: ["#5a00ff", "#00ffd5", .35] }],
    ["Invert", "creative", { post: (r, g, b) => [1 - r, 1 - g, 1 - b] }],
    ["Hue shift", "creative", { hue: 60 }],
    ["Posterize", "creative", { post: (r, g, b) => [Math.round(r * 5) / 5, Math.round(g * 5) / 5, Math.round(b * 5) / 5] }],
  ].map(([name, cat, look]) => ({ name: T(name), cat, look }));
  const CATS = [["all", "All"], ["natural", "Natural"], ["vintage", "Vintage"], ["film", "Film"], ["bw", "B&W"], ["cinematic", "Cinematic"], ["duotone", "Duotone"], ["creative", "Creative"], ["lut", "My LUTs"]];

  // ---------- .cube LUTs ----------
  function parseCube(text, name) {
    let n = 0, min = [0, 0, 0], max = [1, 1, 1]; const vals = [];
    for (const raw of text.split(/\r?\n/)) {
      const l = raw.trim(); if (!l || l[0] === "#") continue;
      let m;
      if ((m = /^LUT_3D_SIZE\s+(\d+)/i.exec(l))) n = +m[1];
      else if ((m = /^TITLE\s+"?([^"]*)/i.exec(l))) name = m[1] || name;
      else if ((m = /^DOMAIN_MIN\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(l))) min = [+m[1], +m[2], +m[3]];
      else if ((m = /^DOMAIN_MAX\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(l))) max = [+m[1], +m[2], +m[3]];
      else if (/^LUT_1D_SIZE/i.test(l)) throw new Error(T("1D LUTs are not supported, please use a 3D .cube LUT."));
      else if (/^-?[\d.]/.test(l)) { const p = l.split(/\s+/); vals.push(+p[0], +p[1], +p[2]); }
    }
    if (!n || vals.length !== n * n * n * 3) throw new Error(T("{x} is not a complete 3D .cube LUT.", { x: name }));
    const d = new Float32Array(vals.length);
    for (let i = 0; i < vals.length; i++) { const c = i % 3; d[i] = (vals[i] - min[c]) / (max[c] - min[c]); }
    return (r, g, b) => {
      const n1 = n - 1, x = r * n1, y = g * n1, z = b * n1, x0 = Math.min(x | 0, n1), y0 = Math.min(y | 0, n1), z0 = Math.min(z | 0, n1);
      const x1 = Math.min(x0 + 1, n1), y1 = Math.min(y0 + 1, n1), z1 = Math.min(z0 + 1, n1), fx = x - x0, fy = y - y0, fz = z - z0, o = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const at = (i, j, k) => d[((k * n + j) * n + i) * 3 + c];
        const c00 = mix(at(x0, y0, z0), at(x1, y0, z0), fx), c10 = mix(at(x0, y1, z0), at(x1, y1, z0), fx);
        const c01 = mix(at(x0, y0, z1), at(x1, y0, z1), fx), c11 = mix(at(x0, y1, z1), at(x1, y1, z1), fx);
        o[c] = mix(mix(c00, c10, fy), mix(c01, c11, fy), fz);
      }
      return o;
    };
  }

  // ---------- state ----------
  const ADJ0 = { strength: 100, exposure: 0, contrast: 0, saturation: 0, warmth: 0, fade: 0, vignette: 0, grain: 0 };
  let adj = { ...ADJ0 }, cur = 0, cat = "all", photos = [], sel = 0, img = null, src = null, table = null, tableKey = "";

  function current() {
    const p = PRESETS[cur], look = p.look, fn = p.fn || colorFn(look), k = adj.strength / 100;
    const a = adj, extra = colorFn({ exposure: a.exposure / 100, contrast: a.contrast / 100, sat: 1 + a.saturation / 100, temp: a.warmth / 100, fade: a.fade / 300 });
    const plain = !a.exposure && !a.contrast && !a.saturation && !a.warmth && !a.fade;
    return {
      color: (r, g, b) => { const o = fn(r, g, b), m = [mix(r, o[0], k), mix(g, o[1], k), mix(b, o[2], k)]; return plain ? m : extra(m[0], m[1], m[2]); },
      vignette: (look.vignette || 0) * k + a.vignette / 100, grain: (look.grain || 0) * k + a.grain / 100, glow: (look.glow || 0) * k,
    };
  }
  // 64^3 table turns the color function into a fast lookup for big photos.
  function buildTable(fn, Q = 64) {
    const tab = new Uint8ClampedArray(Q * Q * Q * 3), s = 1 / (Q - 1);
    for (let b = 0, i = 0; b < Q; b++) for (let g = 0; g < Q; g++) for (let r = 0; r < Q; r++, i += 3) {
      const o = fn(r * s, g * s, b * s); tab[i] = o[0] * 255 + .5; tab[i + 1] = o[1] * 255 + .5; tab[i + 2] = o[2] * 255 + .5;
    }
    return { tab, Q };
  }
  function applyTable(data, { tab, Q }) {
    const d = data.data, q = (Q - 1) / 255;
    for (let p = 0; p < d.length; p += 4) {
      const i = ((Math.round(d[p + 2] * q) * Q + Math.round(d[p + 1] * q)) * Q + Math.round(d[p] * q)) * 3;
      d[p] = tab[i]; d[p + 1] = tab[i + 1]; d[p + 2] = tab[i + 2];
    }
  }
  // Renders an image into canvas c with the look; scale is the canvas size relative to the photo (for grain size).
  function renderTo(c, im, look, tbl) {
    const x = c.getContext("2d", { willReadFrequently: true }), w = c.width, h = c.height;
    x.globalCompositeOperation = "source-over"; x.filter = "none"; x.drawImage(im, 0, 0, w, h);
    const data = x.getImageData(0, 0, w, h); applyTable(data, tbl); x.putImageData(data, 0, 0);
    if (look.glow > 0) {
      // soft glow: shrink and enlarge smoothly (a blur that works in every browser)
      const f = Math.max(2, Math.max(w, h) / 160), s = document.createElement("canvas"); s.width = Math.max(2, Math.round(w / f)); s.height = Math.max(2, Math.round(h / f));
      const sx = s.getContext("2d"); sx.imageSmoothingQuality = "high"; sx.drawImage(c, 0, 0, s.width, s.height);
      const t = document.createElement("canvas"); t.width = w; t.height = h;
      const tx = t.getContext("2d"); tx.imageSmoothingQuality = "high"; tx.drawImage(s, 0, 0, w, h);
      x.globalAlpha = Math.min(.8, look.glow); x.globalCompositeOperation = "screen"; x.drawImage(t, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over";
    }
    if (look.vignette > 0) {
      const g = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .25, w / 2, h / 2, Math.hypot(w, h) / 2);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${Math.min(.9, look.vignette * .85)})`);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    }
    if (look.grain > 0) {
      const d2 = x.getImageData(0, 0, w, h), d = d2.data, a = look.grain * 46;
      let seed = 1234567;
      for (let p = 0; p < d.length; p += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const n = ((seed >> 8) / 8388608 - .5) * a; d[p] += n; d[p + 1] += n; d[p + 2] += n;
      }
      x.putImageData(d2, 0, 0);
    }
  }

  // ---------- UI ----------
  function cats() {
    $(".if-cats").innerHTML = CATS.filter(([k]) => k !== "lut" || PRESETS.some(p => p.cat === "lut"))
      .map(([k, n]) => `<button type="button" class="tab-btn${k === cat ? " active" : ""}" data-c="${k}">${T(n)}</button>`).join("");
  }
  function thumbs() {
    if (!img) return;
    const tw = 110, th = Math.round(tw * img.height / img.width), c = document.createElement("canvas"); c.width = tw; c.height = th;
    const q = $(".if-q").value.trim().toLowerCase();
    $(".if-grid").innerHTML = PRESETS.map((p, i) => {
      if ((cat !== "all" && p.cat !== cat) || (q && !p.name.toLowerCase().includes(q))) return "";
      if (!p.thumb || p.thumbFor !== img) {
        const fn = p.fn || colorFn(p.look);
        renderTo(c, img, { glow: p.look.glow || 0, vignette: p.look.vignette || 0, grain: 0 }, buildTable(fn, 20));
        p.thumb = c.toDataURL("image/jpeg", .8); p.thumbFor = img;
      }
      return `<button type="button" class="lp-look${i === cur ? " on" : ""}" data-i="${i}"><img src="${p.thumb}" alt=""><span>${esc(p.name)}</span></button>`;
    }).join("") || `<p class="x-faint">${T("No filters found.")}</p>`;
  }
  let rq = 0;
  function render() {
    if (!img) return;
    cancelAnimationFrame(rq);
    rq = requestAnimationFrame(() => {
      const w = Math.min(1600, $(".if-cmp").clientWidth * devicePixelRatio), s = Math.min(1, w / img.width, 1400 / img.height);
      [ca, cb].forEach(c => { c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); });
      ca.getContext("2d").drawImage(img, 0, 0, ca.width, ca.height);
      const look = current(), key = cur + JSON.stringify(adj);
      if (key !== tableKey) { table = buildTable(look.color); tableKey = key; }
      renderTo(cb, img, look, table);
    });
  }
  let pos = .5;
  const setPos = p => { pos = Math.max(0, Math.min(1, p)); cb.style.clipPath = `inset(0 0 0 ${pos * 100}%)`; $(".if-cmp .lp-line").style.left = pos * 100 + "%"; };
  $(".if-cmp").addEventListener("pointerdown", e => {
    const el = $(".if-cmp"); el.setPointerCapture(e.pointerId);
    const mv = m => { const r = el.getBoundingClientRect(); setPos((m.clientX - r.left) / r.width); };
    mv(e); const up = () => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up);
  });
  function strip() {
    $(".if-strip").hidden = photos.length < 2;
    $(".if-strip").innerHTML = photos.map((p, i) => `<button type="button" class="if-ph${i === sel ? " on" : ""}" data-p="${i}" title="${esc(p.name)}"><img src="${p.url}" alt=""><span class="if-x" data-x="${i}">×</span></button>`).join("");
    const all = $(".if-all"); all.hidden = photos.length < 2; all.textContent = "⬇ " + T("Download all ({n})", { n: photos.length });
  }
  function select(i) {
    sel = i; img = photos[i].img; $(".if-ed").hidden = false; $(".if-dz").hidden = true;
    strip(); render(); thumbs(); setPos(pos);
  }
  function addFiles(files) {
    const list = [...files].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name));
    const cubes = [...files].filter(f => /\.cube$/i.test(f.name));
    if (cubes.length) addCubes(cubes);
    let left = list.length; const start = photos.length;
    list.forEach(f => {
      const url = URL.createObjectURL(f), im = new Image();
      const p = { name: f.name.replace(/\.[^.]+$/, ""), url, img: im }; photos.push(p);
      im.onload = () => { if (--left === 0) select(Math.min(start, photos.length - 1)); else strip(); };
      im.onerror = () => { photos.splice(photos.indexOf(p), 1); window.Color.toast(T("{x} could not be opened.", { x: f.name })); if (--left === 0 && photos.length) select(Math.min(start, photos.length - 1)); };
      im.src = url;
    });
  }
  window.ImgKit.dropzone($(".if-dz"), { multiple: true, accept: "image/*,.cube", title: T("Drop one or more photos"), button: T("Choose photos"), onFiles: addFiles });
  $(".if-more input").addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });
  $(".if-strip").addEventListener("click", e => {
    const x = e.target.closest("[data-x]");
    if (x) { e.stopPropagation(); const i = +x.dataset.x; URL.revokeObjectURL(photos[i].url); photos.splice(i, 1); if (!photos.length) { $(".if-ed").hidden = true; $(".if-dz").hidden = false; img = null; return; } select(Math.min(sel, photos.length - 1)); return; }
    const b = e.target.closest("[data-p]"); if (b) select(+b.dataset.p);
  });
  async function addCubes(files) {
    for (const f of files) {
      try { const name = f.name.replace(/\.cube$/i, ""); PRESETS.push({ name, cat: "lut", look: {}, fn: parseCube(await f.text(), name) }); cur = PRESETS.length - 1; cat = "lut"; }
      catch (e) { window.Color.toast(e.message); }
    }
    cats(); if (img) { render(); thumbs(); }
  }
  $(".if-luts").addEventListener("change", e => { addCubes([...e.target.files]); e.target.value = ""; });
  $(".if-cats").addEventListener("click", e => { const b = e.target.closest("[data-c]"); if (!b) return; cat = b.dataset.c; cats(); thumbs(); });
  $(".if-q").addEventListener("input", thumbs);
  $(".if-grid").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (!b) return; cur = +b.dataset.i; root.querySelectorAll(".if-grid .lp-look").forEach(x => x.classList.toggle("on", x === b)); render(); });
  root.querySelectorAll(".if-sliders input").forEach(inp => inp.addEventListener("input", () => {
    adj[inp.dataset.k] = +inp.value; root.querySelector(`.if-v[data-for="${inp.dataset.k}"]`).textContent = inp.value; render();
  }));
  $(".if-reset").addEventListener("click", () => {
    adj = { ...ADJ0 };
    root.querySelectorAll(".if-sliders input").forEach(inp => { inp.value = adj[inp.dataset.k]; root.querySelector(`.if-v[data-for="${inp.dataset.k}"]`).textContent = inp.value; });
    render();
  });
  // hold to see the original
  let holdT = 0;
  $(".if-cmp").addEventListener("pointerdown", () => { holdT = setTimeout(() => { cb.style.visibility = "hidden"; }, 350); });
  $(".if-cmp").addEventListener("pointermove", e => { if (e.buttons && Math.abs(e.movementX) + Math.abs(e.movementY) > 1) clearTimeout(holdT); });
  ["pointerup", "pointerleave", "pointercancel"].forEach(ev => $(".if-cmp").addEventListener(ev, () => { clearTimeout(holdT); cb.style.visibility = ""; }));
  window.addEventListener("resize", () => { if (img) render(); });

  function full(im) {
    const m = +$(".if-max").value, s = m ? Math.min(1, m / Math.max(im.width, im.height)) : 1;
    const c = document.createElement("canvas"); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
    const look = current(); if (!table || tableKey !== cur + JSON.stringify(adj)) { table = buildTable(look.color); tableKey = cur + JSON.stringify(adj); }
    renderTo(c, im, look, table);
    const f = $(".if-fmt").value, mime = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[f];
    return new Promise(res => c.toBlob(b => res({ blob: b, ext: f }), mime, .93));
  }
  const slug = s => s.replace(/[\\/:*?"<>|]+/g, "").trim();
  $(".if-save").addEventListener("click", async () => { const p = photos[sel], r = await full(p.img); save(`${p.name} (${slug(PRESETS[cur].name)}).${r.ext}`, r.blob); });
  $(".if-all").addEventListener("click", async () => {
    const bar = $(".if-prog"), btn = $(".if-all"); bar.hidden = false; btn.disabled = true;
    try {
      const entries = [], names = new Set();
      for (let i = 0; i < photos.length; i++) {
        const r = await full(photos[i].img); let n = `${photos[i].name}.${r.ext}`, k = 2;
        while (names.has(n)) n = `${photos[i].name} (${k++}).${r.ext}`;
        names.add(n); entries.push({ name: n, data: r.blob });
        bar.querySelector("i").style.width = ((i + 1) / photos.length * 100) + "%";
        await new Promise(r2 => setTimeout(r2));
      }
      const z = await zip(entries); save(`${slug(PRESETS[cur].name)}.zip`, z);
      window.Color.toast(T("{n} photos saved ({s}).", { n: photos.length, s: size(z.size) }));
    } finally { bar.hidden = true; btn.disabled = false; }
  });
  $(".if-cube").addEventListener("click", () => {
    const fn = current().color, n = 33; let s = `TITLE "${PRESETS[cur].name}"\n# Made with LocalWOW\nLUT_3D_SIZE ${n}\n`;
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const o = fn(r / (n - 1), g / (n - 1), b / (n - 1)); s += `${o[0].toFixed(5)} ${o[1].toFixed(5)} ${o[2].toFixed(5)}\n`; }
    save(`${slug(PRESETS[cur].name)}.cube`, new Blob([s], { type: "text/plain" }));
  });
  cats();
  window.ImageFilters = { PRESETS, colorFn };
})();
