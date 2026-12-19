// Color Picker & Converter: pick (screen, image, input), convert, tints/shades, harmonies.
(() => {
  const T = window.T || (s => s);
  const C = window.Color;
  const root = document.getElementById("app-root");
  let rgb = C.parse(localStorage.getItem("lw-pick") || "#9bc139");
  const hasEyeDropper = "EyeDropper" in window;

  root.innerHTML = `
    <div class="cp-grid">
      <div class="card-panel cp-main">
        <label class="cp-swatch" title="${T("Click to choose a color")}"><input type="color"><span class="cp-swatch-hex"></span></label>
        <div class="cp-row">
          <input type="text" class="cp-input" spellcheck="false" placeholder="#9bc139, rgb(…), hsl(…)">
          ${hasEyeDropper ? `<button type="button" class="btn small primary cp-eye">${T("Pick from screen")}</button>` : ""}
        </div>
        <div class="cp-formats"></div>
      </div>
      <div class="card-panel">
        <h3>${T("Tints & shades")}</h3><div class="cp-scale"></div>
        <h3>${T("Harmonies")}</h3><div class="cp-harmonies"></div>
      </div>
      <div class="card-panel cp-image">
        <h3>${T("Pick from an image")}</h3>
        <label class="dropzone small-dz"><input type="file" accept="image/*" hidden><span>${T("Drop or choose an image, then click on it")}</span></label>
        <div class="cp-canvas-wrap" hidden><canvas></canvas><div class="cp-loupe" hidden></div></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const input = $(".cp-input"), native = $(".cp-swatch input");

  function set(c, from) {
    if (!c) return;
    rgb = { r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b) };
    const hex = C.toHex(rgb);
    localStorage.setItem("lw-pick", hex);
    const sw = $(".cp-swatch");
    sw.style.background = hex;
    sw.style.color = C.textOn(rgb);
    $(".cp-swatch-hex").textContent = hex.toUpperCase();
    if (from !== "native") native.value = hex;
    if (from !== "input") input.value = hex.toUpperCase();
    const f = C.formats(rgb);
    $(".cp-formats").innerHTML = Object.entries(f).map(([k, v]) => `<button type="button" class="cp-fmt" data-v="${v}"><b>${k}</b><span>${v}</span></button>`).join("");
    $(".cp-scale").innerHTML = C.shades(rgb).map(s => `<button type="button" class="chip-swatch" data-hex="${s.hex}" style="background:${s.hex};color:${C.textOn(C.parse(s.hex))}" title="${s.hex}">${s.step}</button>`).join("");
    const hsl = C.rgbToHsl(rgb);
    const harm = [["Complementary", [180]], ["Analogous", [-30, 30]], ["Triadic", [120, 240]], ["Split complementary", [150, 210]]];
    $(".cp-harmonies").innerHTML = harm.map(([name, offs]) => `<div class="cp-harm"><span>${T(name)}</span><div>${[0, ...offs].map(o => {
      const h = C.toHex(C.hslToRgb(hsl.h + o, hsl.s, hsl.l));
      return `<button type="button" class="chip-swatch" data-hex="${h}" style="background:${h}" title="${h}"></button>`;
    }).join("")}</div></div>`).join("");
  }
  root.addEventListener("click", e => {
    const f = e.target.closest(".cp-fmt");
    if (f) C.copy(f.dataset.v, f);
    const s = e.target.closest("[data-hex]");
    if (s) set(C.parse(s.dataset.hex));
  });
  native.addEventListener("input", () => set(C.parse(native.value), "native"));
  input.addEventListener("input", () => { const c = C.parse(input.value); if (c) set(c, "input"); });
  $(".cp-eye")?.addEventListener("click", async () => {
    try { const r = await new EyeDropper().open(); set(C.parse(r.sRGBHex)); } catch (_) {}
  });

  // Image picking
  const canvas = $(".cp-image canvas"), wrap = $(".cp-canvas-wrap"), loupe = $(".cp-loupe");
  const fileIn = $(".cp-image input");
  const loadFile = async f => {
    if (!f) return;
    const src = await C.loadImage(f, 1400);
    canvas.width = src.width; canvas.height = src.height;
    canvas.getContext("2d", { willReadFrequently: true }).drawImage(src, 0, 0);
    wrap.hidden = false;
  };
  fileIn.addEventListener("change", () => loadFile(fileIn.files[0]));
  const dz = $(".cp-image .dropzone");
  dz.addEventListener("dragover", e => { e.preventDefault(); dz.classList.add("over"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("over"));
  dz.addEventListener("drop", e => { e.preventDefault(); dz.classList.remove("over"); loadFile(e.dataTransfer.files[0]); });
  const sample = e => {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) * canvas.width / r.width), y = Math.floor((e.clientY - r.top) * canvas.height / r.height);
    const d = canvas.getContext("2d").getImageData(Math.max(0, x), Math.max(0, y), 1, 1).data;
    return { rgb: { r: d[0], g: d[1], b: d[2] }, px: e.clientX - r.left, py: e.clientY - r.top };
  };
  canvas.addEventListener("pointermove", e => {
    const s = sample(e);
    loupe.hidden = false;
    loupe.style.left = `${s.px + 14}px`; loupe.style.top = `${s.py + 14}px`;
    loupe.style.background = C.toHex(s.rgb);
  });
  canvas.addEventListener("pointerleave", () => loupe.hidden = true);
  canvas.addEventListener("click", e => set(sample(e).rgb));

  const fromHash = C.parse(decodeURIComponent(location.hash.slice(1)));
  set(fromHash || rgb);
})();
