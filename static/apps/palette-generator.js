// Palette Generator: space to generate, lock, edit, reorder, shades, save, export.
(() => {
  const T = window.T || (s => s);
  const C = window.Color;
  const root = document.getElementById("app-root");
  const MODES = [["auto", "Auto"], ["analogous", "Analogous"], ["monochrome", "Monochrome"], ["complementary", "Complementary"],
    ["triadic", "Triadic"], ["split", "Split complementary"], ["pastel", "Pastel"], ["dark", "Dark & muted"]];
  const ICON = {
    lock: '<path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z"/>',
    unlock: '<path d="M7 11V8a5 5 0 0 1 9.6-2M5 11h14v10H5z"/>',
    copy: '<path d="M9 9h11v11H9zM5 15H4V4h11v1"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    shades: '<path d="M4 4h16v4H4zM4 10h16v4H4zM4 16h16v4H4z"/>',
    move: '<path d="M8 6h.01M8 12h.01M8 18h.01M16 6h.01M16 12h.01M16 18h.01"/>',
    edit: '<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/>',
  };
  const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

  let colors = [];
  let mode = localStorage.getItem("lw-pal-mode") || "auto";
  const undoStack = [];
  let shadesOpen = -1;
  let dragFrom = null;

  // ---------- generation ----------
  const rand = (a, b) => a + Math.random() * (b - a);
  function hueSet(base, n, scheme) {
    const offsets = {
      analogous: [0, 25, -25, 50, -50],
      complementary: [0, 180, 20, 200, -20],
      triadic: [0, 120, 240, 20, 140],
      split: [0, 150, 210, 30, 180],
      tetradic: [0, 90, 180, 270, 30],
      monochrome: [0, 0, 0, 0, 0],
    }[scheme] || [0, 30, 180, 210, 60];
    return Array.from({ length: n }, (_, i) => (base + offsets[i % offsets.length] + rand(-8, 8) + 360) % 360);
  }
  function generate() {
    pushHistory();
    const n = colors.length || 5;
    const locked = colors.filter(c => c.locked);
    const base = locked.length ? C.rgbToOklch(C.parse(locked[0].hex)).h : rand(0, 360);
    const scheme = mode === "auto" || mode === "pastel" || mode === "dark"
      ? ["analogous", "complementary", "triadic", "split", "monochrome", "tetradic"][Math.floor(Math.random() * 6)] : mode;
    const hues = hueSet(base, n, scheme).sort(() => Math.random() - 0.5);
    // Lightness spread from dark to light so palettes always have range.
    let Ls = Array.from({ length: n }, (_, i) => 0.28 + (0.66 * i) / Math.max(1, n - 1) + rand(-0.05, 0.05));
    if (mode === "pastel") Ls = Ls.map(() => rand(0.82, 0.94));
    if (mode === "dark") Ls = Ls.map((l, i) => 0.18 + (0.4 * i) / Math.max(1, n - 1));
    if (Math.random() < 0.5 && mode !== "monochrome") Ls.reverse();
    colors = colors.length ? colors : Array.from({ length: n }, () => ({ hex: "#000000", locked: false }));
    colors = colors.map((c, i) => {
      if (c.locked) return c;
      const chroma = mode === "pastel" ? rand(0.04, 0.09) : mode === "dark" ? rand(0.02, 0.08) : scheme === "monochrome" ? rand(0.05, 0.14) : rand(0.06, 0.18);
      return { hex: C.toHex(C.oklchToRgb(C.clamp(Ls[i], 0.12, 0.97), chroma, hues[i])), locked: false };
    });
    render();
  }

  function pushHistory() { if (colors.length) { undoStack.push(JSON.stringify(colors)); if (undoStack.length > 50) undoStack.shift(); } }
  function undo() { if (undoStack.length) { colors = JSON.parse(undoStack.pop()); shadesOpen = -1; render(); } }

  // ---------- UI ----------
  root.innerHTML = `
    <div class="pg-toolbar">
      <span class="pg-hint">${T("Press <kbd>Space</kbd> to generate")}</span>
      <div class="pg-actions">
        <select class="pg-mode" title="${T("Style")}">${MODES.map(([v, l]) => `<option value="${v}">${T(l)}</option>`).join("")}</select>
        <button type="button" class="btn small ghost" data-act="undo" title="Ctrl+Z">${T("Undo")}</button>
        <button type="button" class="btn small ghost" data-act="add">${T("+ Color")}</button>
        <button type="button" class="btn small ghost" data-act="link">${T("Copy link")}</button>
        <button type="button" class="btn small ghost" data-act="save">${T("Save")}</button>
        <button type="button" class="btn small ghost" data-act="export">${T("Export")}</button>
        <button type="button" class="btn small primary" data-act="generate">${T("Generate")}</button>
      </div>
    </div>
    <div class="pg-palette"></div>
    <div class="pg-saved"><h3>${T("Saved palettes")}</h3><div class="pg-saved-list"></div></div>`;
  const pal = root.querySelector(".pg-palette");
  const modeSel = root.querySelector(".pg-mode");
  modeSel.value = mode;
  modeSel.onchange = () => { mode = modeSel.value; localStorage.setItem("lw-pal-mode", mode); generate(); };
  root.querySelector(".pg-toolbar").addEventListener("click", e => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "generate") generate();
    if (act === "undo") undo();
    if (act === "add") addColor();
    if (act === "link") C.copy(location.href.split("#")[0] + "#" + colors.map(c => c.hex.slice(1)).join("-"));
    if (act === "save") save();
    if (act === "export") openExport();
  });

  function addColor(at = colors.length) {
    if (colors.length >= 10) return C.toast(T("Up to 10 colors"));
    pushHistory();
    const a = C.parse(colors[Math.max(0, at - 1)]?.hex || "#888888"), b = C.parse(colors[at]?.hex || colors[at - 1]?.hex || "#cccccc");
    colors.splice(at, 0, { hex: C.toHex({ r: (a.r + b.r) / 2, g: (a.g + b.g) / 2, b: (a.b + b.b) / 2 }), locked: false });
    render();
  }

  function render() {
    window.history.replaceState(null, "", "#" + colors.map(c => c.hex.slice(1)).join("-"));
    pal.innerHTML = "";
    colors.forEach((c, i) => {
      const rgb = C.parse(c.hex), fg = C.textOn(rgb), hsl = C.rgbToHsl(rgb);
      const col = document.createElement("div");
      col.className = "pg-col" + (c.locked ? " locked" : "");
      col.style.background = c.hex;
      col.style.color = fg;
      col.draggable = true;
      col.dataset.i = i;
      if (shadesOpen === i) {
        col.classList.add("show-shades");
        col.innerHTML = `<div class="pg-shades">${C.shades(rgb).map(s => `<button type="button" data-hex="${s.hex}" style="background:${s.hex};color:${C.textOn(C.parse(s.hex))}"><span>${s.step}</span>${s.hex.toUpperCase()}</button>`).join("")}</div>`;
        col.querySelectorAll("[data-hex]").forEach(b => b.onclick = () => { pushHistory(); c.hex = b.dataset.hex; shadesOpen = -1; render(); });
        pal.appendChild(col);
        return;
      }
      col.innerHTML = `
        <div class="pg-tools">
          <button type="button" data-a="remove" title="${T("Remove")}" ${colors.length <= 2 ? "hidden" : ""}>${svg("x")}</button>
          <button type="button" data-a="shades" title="${T("Shades")}">${svg("shades")}</button>
          <button type="button" data-a="move" title="${T("Drag to move")}" class="grab">${svg("move")}</button>
          <button type="button" data-a="copy" title="${T("Copy")}">${svg("copy")}</button>
          <label title="${T("Adjust")}">${svg("edit")}<input type="color" value="${c.hex}"></label>
          <button type="button" data-a="lock" title="${c.locked ? T("Unlock") : T("Lock")}" class="${c.locked ? "on" : ""}">${svg(c.locked ? "lock" : "unlock")}</button>
        </div>
        <button type="button" class="pg-hex" data-a="copy">${c.hex.toUpperCase().slice(1)}</button>
        <span class="pg-sub">hsl ${Math.round(hsl.h)} ${Math.round(hsl.s * 100)}% ${Math.round(hsl.l * 100)}%</span>
        ${colors.length < 10 ? `<button type="button" class="pg-insert" data-a="insert" title="${T("Add color")}">+</button>` : ""}`;
      col.addEventListener("click", e => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "lock") { c.locked = !c.locked; render(); }
        if (a === "copy") C.copy(c.hex.toUpperCase(), col);
        if (a === "remove") { pushHistory(); colors.splice(i, 1); render(); }
        if (a === "shades") { shadesOpen = i; render(); }
        if (a === "insert") addColor(i + 1);
      });
      const picker = col.querySelector("input[type=color]");
      picker.addEventListener("focus", pushHistory, { once: true });
      picker.addEventListener("input", () => {
        c.hex = picker.value;
        col.style.background = c.hex;
        const f = C.textOn(C.parse(c.hex));
        col.style.color = f;
        col.querySelector(".pg-hex").textContent = c.hex.toUpperCase().slice(1);
      });
      picker.addEventListener("change", render);
      col.addEventListener("dragstart", e => { dragFrom = i; col.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
      col.addEventListener("dragend", () => col.classList.remove("dragging"));
      col.addEventListener("dragover", e => e.preventDefault());
      col.addEventListener("drop", e => {
        e.preventDefault();
        if (dragFrom === null || dragFrom === i) return;
        pushHistory();
        const [m] = colors.splice(dragFrom, 1);
        colors.splice(i, 0, m);
        dragFrom = null;
        render();
      });
      pal.appendChild(col);
    });
    pal.style.gridTemplateColumns = `repeat(${colors.length}, 1fr)`;
  }

  // ---------- saved palettes ----------
  const loadSaved = () => { try { return JSON.parse(localStorage.getItem("lw-palettes") || "[]"); } catch (_) { return []; } };
  function save() {
    const list = loadSaved();
    list.unshift({ colors: colors.map(c => c.hex), at: Date.now() });
    localStorage.setItem("lw-palettes", JSON.stringify(list.slice(0, 60)));
    C.toast(T("Palette saved"));
    renderSaved();
  }
  function renderSaved() {
    const list = loadSaved();
    const box = root.querySelector(".pg-saved-list");
    root.querySelector(".pg-saved").hidden = !list.length;
    box.innerHTML = list.map((p, i) => `<div class="pg-mini" data-i="${i}" title="${T("Open")}">
      <div class="pg-mini-strip">${p.colors.map(h => `<span style="background:${h}"></span>`).join("")}</div>
      <button type="button" class="pg-mini-del" data-del="${i}" title="${T("Delete")}">×</button></div>`).join("");
    box.querySelectorAll(".pg-mini").forEach(el => el.addEventListener("click", e => {
      const l = loadSaved();
      if (e.target.dataset.del !== undefined) { l.splice(+e.target.dataset.del, 1); localStorage.setItem("lw-palettes", JSON.stringify(l)); renderSaved(); return; }
      pushHistory();
      colors = l[+el.dataset.i].colors.map(hex => ({ hex, locked: false }));
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }));
  }

  // ---------- export ----------
  function exportText(fmt) {
    const hexes = colors.map(c => c.hex.toLowerCase());
    if (fmt === "css") return `:root {\n${hexes.map((h, i) => `  --color-${i + 1}: ${h};`).join("\n")}\n}`;
    if (fmt === "scss") return hexes.map((h, i) => `$color-${i + 1}: ${h};`).join("\n");
    if (fmt === "tailwind") return `// tailwind.config.js -> theme.extend.colors\npalette: {\n${hexes.map((h, i) => `  ${(i + 1) * 100}: "${h}",`).join("\n")}\n}`;
    if (fmt === "json") return JSON.stringify(hexes, null, 2);
    if (fmt === "rgb") return colors.map(c => C.formats(C.parse(c.hex)).RGB).join("\n");
    if (fmt === "hsl") return colors.map(c => C.formats(C.parse(c.hex)).HSL).join("\n");
    if (fmt === "svg") return paletteSvg();
    return hexes.join(", ");
  }
  function paletteSvg() {
    const w = 200, h = 300;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * colors.length}" height="${h}">` +
      colors.map((c, i) => `<rect x="${i * w}" y="0" width="${w}" height="${h}" fill="${c.hex}"/><text x="${i * w + w / 2}" y="${h - 24}" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle" fill="${C.textOn(C.parse(c.hex))}">${c.hex.toUpperCase()}</text>`).join("") + "</svg>";
  }
  function palettePng() {
    const w = 400, h = 600, cv = document.createElement("canvas");
    cv.width = w * colors.length; cv.height = h;
    const x = cv.getContext("2d");
    colors.forEach((c, i) => {
      x.fillStyle = c.hex; x.fillRect(i * w, 0, w, h);
      x.fillStyle = C.textOn(C.parse(c.hex)); x.font = "700 40px sans-serif"; x.textAlign = "center";
      x.fillText(c.hex.toUpperCase(), i * w + w / 2, h - 50);
    });
    cv.toBlob(b => C.download("palette.png", b));
  }
  function openExport() {
    const modal = document.createElement("div");
    modal.className = "modal";
    const fmts = [["hex", "HEX list"], ["css", "CSS variables"], ["scss", "SCSS"], ["tailwind", "Tailwind"], ["json", "JSON"], ["rgb", "RGB"], ["hsl", "HSL"], ["svg", "SVG"]];
    modal.innerHTML = `<div class="modal-card">
      <h3>${T("Export palette")}</h3>
      <div class="pg-export-strip">${colors.map(c => `<span style="background:${c.hex}"></span>`).join("")}</div>
      <div class="tabs-row wrap">${fmts.map(([v, l], i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-f="${v}">${T(l)}</button>`).join("")}</div>
      <textarea class="code-out" readonly rows="8"></textarea>
      <div class="actions">
        <button type="button" class="btn ghost" data-x="png">${T("Download PNG")}</button>
        <button type="button" class="btn ghost" data-x="file">${T("Download file")}</button>
        <button type="button" class="btn ghost" data-x="close">${T("Close")}</button>
        <button type="button" class="btn primary" data-x="copy">${T("Copy")}</button>
      </div></div>`;
    document.body.appendChild(modal);
    const ta = modal.querySelector("textarea");
    let fmt = "hex";
    const show = () => { ta.value = exportText(fmt); };
    show();
    modal.addEventListener("click", e => {
      if (e.target === modal) return modal.remove();
      const f = e.target.closest("[data-f]");
      if (f) { fmt = f.dataset.f; modal.querySelectorAll("[data-f]").forEach(b => b.classList.toggle("active", b === f)); show(); }
      const x = e.target.closest("[data-x]")?.dataset.x;
      if (x === "copy") C.copy(ta.value);
      if (x === "close") modal.remove();
      if (x === "png") palettePng();
      if (x === "file") {
        const ext = { css: "css", scss: "scss", json: "json", svg: "svg", tailwind: "js" }[fmt] || "txt";
        C.download(`palette.${ext}`, ta.value, fmt === "svg" ? "image/svg+xml" : "text/plain");
      }
    });
  }

  // ---------- keyboard & start ----------
  document.addEventListener("keydown", e => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.querySelector(".modal")) return;
    if (e.code === "Space") { e.preventDefault(); shadesOpen = -1; generate(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    if (e.key === "Escape" && shadesOpen >= 0) { shadesOpen = -1; render(); }
  });
  const fromHash = location.hash.slice(1).split("-").map(h => C.parse(h)).filter(Boolean);
  if (fromHash.length >= 2) { colors = fromHash.slice(0, 10).map(rgb => ({ hex: C.toHex(rgb), locked: false })); render(); }
  else { colors = Array.from({ length: 5 }, () => ({ hex: "#000000", locked: false })); generate(); undoStack.length = 0; }
  renderSaved();
})();
