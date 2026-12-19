// LUT color grading: .cube LUTs and built-in looks on photos (in the browser) and videos (FFmpeg on the server).
(() => {
  const { T, esc, upload, size, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="lp-dz"></div><p class="sn-err lp-err"></p>
    <div class="lp-ed x-stack" hidden><div class="lp-main">
      <div class="card-panel x-stack"><div class="lp-cmp"><canvas class="lp-a"></canvas><canvas class="lp-b"></canvas><div class="lp-line"><span>${T("Before")}</span><span>${T("After")}</span></div></div>
        <div class="x-row"><label style="flex:1">${T("Strength")} <span class="lp-sv">100 %</span><input type="range" class="lp-str" min="0" max="100" value="100"></label></div>
        <div class="x-row"><select class="lp-fmt" style="width:auto"><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select><button type="button" class="btn primary lp-save">⬇ ${T("Download photo")}</button><button type="button" class="btn ghost lp-cube">${T("Download LUT (.cube)")}</button><button type="button" class="btn ghost lp-new">${T("Other picture")}</button></div></div>
      <div class="card-panel x-stack lp-side"><h3>${T("Looks")}</h3><div class="lp-grid"></div>
        <label class="btn ghost small lp-add">＋ ${T("Add .cube files")}<input type="file" accept=".cube" multiple hidden></label></div></div>
      <div class="card-panel x-stack"><h3>${T("Apply to a video")}</h3><p class="x-faint">${T("The selected look and strength are applied to the whole video on the server (H.264 MP4).")}</p>
        <div class="x-row"><label class="btn ghost">${T("Choose video")}<input type="file" class="lp-vid" accept="video/*,.mkv,.mov,.avi,.m4v,.ts" hidden></label><span class="x-faint lp-vn"></span></div>
        <div class="x-bar lp-vp" hidden><i style="width:0"></i></div><div class="x-row lp-vd" hidden></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  const ca = $(".lp-a"), cb = $(".lp-b");
  let img = null, src = null, luts = [], cur = 0, strength = 1, vidResult = null;

  // ---- LUTs: {name, n, data: Float32Array(n^3*3), text?} ----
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
    const data = new Float32Array(vals.length);
    for (let i = 0; i < vals.length; i++) { const c = i % 3; data[i] = (vals[i] - min[c]) / (max[c] - min[c]); }
    return { name, n, data, text };
  }
  function bake(name, fn, n = 17) {
    const data = new Float32Array(n * n * n * 3); let i = 0;
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const o = fn(r / (n - 1), g / (n - 1), b / (n - 1));
      data[i++] = Math.min(1, Math.max(0, o[0])); data[i++] = Math.min(1, Math.max(0, o[1])); data[i++] = Math.min(1, Math.max(0, o[2]));
    }
    return { name, n, data };
  }
  const lum = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
  const mix = (a, b, t) => a + (b - a) * t;
  const sc = (x, k) => { const y = 1 / (1 + Math.exp(-k * (x - .5))), lo = 1 / (1 + Math.exp(k * .5)), hi = 1 / (1 + Math.exp(-k * .5)); return (y - lo) / (hi - lo); };
  const sat = (r, g, b, s) => { const l = lum(r, g, b); return [mix(l, r, s), mix(l, g, s), mix(l, b, s)]; };
  const BUILTIN = [
    [T("Original"), (r, g, b) => [r, g, b]],
    [T("Teal & Orange"), (r, g, b) => { const l = lum(r, g, b), w = sc(l, 4); return sat(mix(r, mix(.05, 1.0, l) * 1.05, .25), mix(g, mix(.35, .75, l), .15), mix(b, mix(.45, .4, w), .3), 1.15); }],
    [T("Warm"), (r, g, b) => [r * 1.06 + .02, g * 1.01 + .01, b * .9]],
    [T("Cool"), (r, g, b) => [r * .92, g * 1.0 + .01, b * 1.08 + .02]],
    [T("Vintage fade"), (r, g, b) => { const [x, y, z] = sat(r, g, b, .75); return [.08 + x * .88 + .03, .06 + y * .84, .1 + z * .74]; }],
    [T("Black & white"), (r, g, b) => { const l = sc(lum(r, g, b), 5.5); return [l, l, l]; }],
    [T("High contrast"), (r, g, b) => sat(sc(r, 6.5), sc(g, 6.5), sc(b, 6.5), 1.1)],
    [T("Bleach bypass"), (r, g, b) => { const l = sc(lum(r, g, b), 6); return sat(mix(r, l, .55), mix(g, l, .55), mix(b, l, .55), 1).map(v => sc(v, 5)); }],
    [T("Cross process"), (r, g, b) => [sc(r, 6), Math.pow(g, .9), b * .75 + .12]],
    [T("Matte film"), (r, g, b) => sat(.06 + sc(r, 4.5) * .88, .06 + sc(g, 4.5) * .87, .08 + sc(b, 4.5) * .82, .9)],
    [T("Moody green"), (r, g, b) => { const [x, y, z] = sat(r, g, b, .7); return [x * .92, y * 1.02 + .02, z * .95 + .03].map(v => sc(v, 4.5)); }],
    [T("Sunset"), (r, g, b) => { const l = lum(r, g, b); return [r * 1.08 + .04, g * .98 + .02 * l, b * .82 + .06 * (1 - l)]; }],
  ];
  luts = BUILTIN.map(([n, f]) => bake(n, f));

  function sample(L, r, g, b, out) {
    const n1 = L.n - 1, x = r * n1, y = g * n1, z = b * n1, x0 = x | 0, y0 = y | 0, z0 = z | 0;
    const x1 = Math.min(x0 + 1, n1), y1 = Math.min(y0 + 1, n1), z1 = Math.min(z0 + 1, n1), fx = x - x0, fy = y - y0, fz = z - z0, d = L.data, n = L.n;
    for (let c = 0; c < 3; c++) {
      const at = (i, j, k) => d[((k * n + j) * n + i) * 3 + c];
      const c00 = at(x0, y0, z0) + (at(x1, y0, z0) - at(x0, y0, z0)) * fx, c10 = at(x0, y1, z0) + (at(x1, y1, z0) - at(x0, y1, z0)) * fx;
      const c01 = at(x0, y0, z1) + (at(x1, y0, z1) - at(x0, y0, z1)) * fx, c11 = at(x0, y1, z1) + (at(x1, y1, z1) - at(x0, y1, z1)) * fx;
      const c0 = c00 + (c10 - c00) * fy, c1 = c01 + (c11 - c01) * fy;
      out[c] = c0 + (c1 - c0) * fz;
    }
  }
  function grade(srcData, L, k) {
    const out = new ImageData(srcData.width, srcData.height), s = srcData.data, o = out.data, t = [0, 0, 0];
    // per-pixel cache keyed by 18-bit color would be overkill; a 64^3 table makes big photos fast
    const Q = 64, tab = new Uint8ClampedArray(Q * Q * Q * 3);
    for (let b = 0, i = 0; b < Q; b++) for (let g = 0; g < Q; g++) for (let r = 0; r < Q; r++, i += 3) {
      sample(L, r / (Q - 1), g / (Q - 1), b / (Q - 1), t);
      tab[i] = t[0] * 255 + .5; tab[i + 1] = t[1] * 255 + .5; tab[i + 2] = t[2] * 255 + .5;
    }
    const q = (Q - 1) / 255;
    for (let p = 0; p < s.length; p += 4) {
      const r = s[p] * q, g = s[p + 1] * q, b = s[p + 2] * q, ri = Math.round(r), gi = Math.round(g), bi = Math.round(b), i = ((bi * Q + gi) * Q + ri) * 3;
      o[p] = s[p] + (tab[i] - s[p]) * k; o[p + 1] = s[p + 1] + (tab[i + 1] - s[p + 1]) * k; o[p + 2] = s[p + 2] + (tab[i + 2] - s[p + 2]) * k; o[p + 3] = s[p + 3];
    }
    return out;
  }
  function toCube(L) {
    if (L.text) return L.text;
    let s = `TITLE "${L.name}"\n# Made with LocalWOW\nLUT_3D_SIZE ${L.n}\n`;
    for (let i = 0; i < L.data.length; i += 3) s += `${L.data[i].toFixed(6)} ${L.data[i + 1].toFixed(6)} ${L.data[i + 2].toFixed(6)}\n`;
    return s;
  }
  // ---- preview ----
  function fit(c, w) { const s = Math.min(1, w / img.width, 1400 / img.height); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); }
  function render() {
    if (!img) return;
    const w = Math.min(1600, $(".lp-cmp").clientWidth * devicePixelRatio);
    fit(ca, w); fit(cb, w);
    const cx = ca.getContext("2d"); cx.drawImage(img, 0, 0, ca.width, ca.height);
    src = cx.getImageData(0, 0, ca.width, ca.height);
    cb.getContext("2d").putImageData(grade(src, luts[cur], strength), 0, 0);
  }
  function thumbs() {
    const tw = 120, th = Math.round(tw * img.height / img.width), c = document.createElement("canvas"); c.width = tw; c.height = th;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0, tw, th); const d = x.getImageData(0, 0, tw, th);
    $(".lp-grid").innerHTML = luts.map((L, i) => {
      x.putImageData(grade(d, L, 1), 0, 0);
      return `<button type="button" class="lp-look${i === cur ? " on" : ""}" data-i="${i}"><img src="${c.toDataURL("image/jpeg", .8)}" alt=""><span>${esc(L.name)}</span></button>`;
    }).join("");
  }
  let pos = .5;
  const setPos = p => { pos = Math.max(0, Math.min(1, p)); cb.style.clipPath = `inset(0 0 0 ${pos * 100}%)`; $(".lp-line").style.left = pos * 100 + "%"; };
  $(".lp-cmp").addEventListener("pointerdown", e => {
    const el = $(".lp-cmp"); el.setPointerCapture(e.pointerId);
    const mv = m => { const r = el.getBoundingClientRect(); setPos((m.clientX - r.left) / r.width); };
    mv(e); const up = () => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up);
  });
  function load(file) {
    $(".lp-err").textContent = "";
    if (/^video\//.test(file.type) || /\.(mp4|mkv|mov|avi|webm|m4v|ts)$/i.test(file.name)) { vid(file); return; }
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { img = im; img.fname = file.name.replace(/\.[^.]+$/, ""); $(".lp-ed").hidden = false; $(".lp-dz").hidden = true; render(); thumbs(); setPos(.5); };
    im.onerror = () => { $(".lp-err").textContent = T("This picture could not be opened."); };
    im.src = u;
  }
  window.ImgKit.dropzone($(".lp-dz"), { accept: "image/*,video/*,.cube", title: T("Drop a photo (or a video)"), button: T("Choose file"), onFiles: f => {
    const cubes = [...f].filter(x => /\.cube$/i.test(x.name)); if (cubes.length) addCubes(cubes);
    const other = [...f].find(x => !/\.cube$/i.test(x.name)); if (other) load(other);
  } });
  async function addCubes(files) {
    for (const f of files) {
      try { luts.push(parseCube(await f.text(), f.name.replace(/\.cube$/i, ""))); cur = luts.length - 1; }
      catch (e) { window.Color.toast(e.message); }
    }
    if (img) { render(); thumbs(); }
  }
  $(".lp-add input").addEventListener("change", e => { addCubes([...e.target.files]); e.target.value = ""; });
  $(".lp-grid").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (!b) return; cur = +b.dataset.i; root.querySelectorAll(".lp-look").forEach(x => x.classList.toggle("on", x === b)); render(); });
  $(".lp-str").addEventListener("input", e => { strength = e.target.value / 100; $(".lp-sv").textContent = e.target.value + " %"; render(); });
  window.addEventListener("resize", () => { if (img) render(); });
  $(".lp-new").addEventListener("click", () => { $(".lp-ed").hidden = true; $(".lp-dz").hidden = false; img = null; });
  $(".lp-save").addEventListener("click", () => {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0); x.putImageData(grade(x.getImageData(0, 0, c.width, c.height), luts[cur], strength), 0, 0);
    const f = $(".lp-fmt").value, mime = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[f];
    c.toBlob(b => save(`${img.fname} (${luts[cur].name}).${f}`, b), mime, .95);
  });
  $(".lp-cube").addEventListener("click", () => save(`${luts[cur].name}.cube`, new Blob([toCube(luts[cur])], { type: "text/plain" })));
  // ---- video on the server ----
  async function vid(file) {
    if (!img) { $(".lp-ed").hidden = false; $(".lp-dz").hidden = true; $(".lp-main").hidden = true; $(".lp-grid").innerHTML = ""; }
    $(".lp-vd").hidden = true; $(".lp-vp").hidden = false; $(".lp-vn").textContent = esc(file.name);
    try {
      vidResult = await upload("/api/x/lut-preview/video", { file, cube: toCube(luts[cur]), strength: Math.round(strength * 100) }, p => {
        $(".lp-vp i").style.width = p * 100 + "%"; $(".lp-vn").textContent = p < 1 ? T("Uploading… {p} %", { p: Math.round(p * 100) }) : T("Grading the video… this can take a while.");
      }, true);
      $(".lp-vn").textContent = "";
      $(".lp-vd").hidden = false; $(".lp-vd").innerHTML = `<button type="button" class="btn primary lp-vdl">⬇ ${T("Download")}</button><span class="x-faint">${esc(vidResult.name)} · ${size(vidResult.blob.size)}</span>`;
    } catch (e) { $(".lp-vn").textContent = e.message; }
    finally { $(".lp-vp").hidden = true; }
  }
  root.addEventListener("click", e => { if (e.target.closest(".lp-vdl") && vidResult) save(vidResult.name, vidResult.blob); });
  $(".lp-vid").addEventListener("change", e => { if (e.target.files[0]) vid(e.target.files[0]); e.target.value = ""; });
})();
