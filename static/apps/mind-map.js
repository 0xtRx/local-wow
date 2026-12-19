// Mind Map: keyboard-first idea tree with automatic layout (both sides), colors per branch,
// collapse, zoom/pan, save/open JSON, export PNG/SVG, import/export as an indented outline.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const FONT = "Helvetica, Arial, sans-serif";
  const BRANCH = ["#4c84f0", "#9bc139", "#f2711c", "#9b8cf2", "#1abc9c", "#e5534b", "#e6b450", "#c2418f"];
  const uid = () => Math.random().toString(36).slice(2, 9);
  const node = (text, kids = []) => ({ id: uid(), text, kids, open: true });
  root.innerHTML = `
    <div class="dg mm">
      <div class="dg-top">
        <div class="dg-grp"><button type="button" class="dg-b" data-a="new">${T("New")}</button><button type="button" class="dg-b" data-a="open">${T("Open")}</button>
          <button type="button" class="dg-b" data-a="save">${T("Save")}</button><input type="file" class="mm-file" hidden accept=".json,.txt,.md"></div>
        <div class="dg-grp"><button type="button" class="dg-b" data-a="child" title="Tab">+ ${T("Child")}</button><button type="button" class="dg-b" data-a="sibling" title="Enter">+ ${T("Sibling")}</button>
          <button type="button" class="dg-b dg-ic" data-a="del" title="Del">🗑</button><button type="button" class="dg-b dg-ic" data-a="undo" title="Ctrl+Z">↶</button></div>
        <div class="dg-grp"><button type="button" class="dg-b dg-ic" data-a="zoomout">−</button><button type="button" class="dg-b dg-zoom" data-a="fit">100%</button><button type="button" class="dg-b dg-ic" data-a="zoomin">+</button></div>
        <span class="dg-sp"></span>
        <div class="dg-grp"><span class="dg-lbl">${T("Export")}</span><button type="button" class="dg-b" data-a="png">PNG</button><button type="button" class="dg-b" data-a="svg">SVG</button>
          <button type="button" class="dg-b" data-a="outline">${T("Outline")}</button></div>
      </div>
      <div class="dg-stage mm-stage" tabindex="0"><svg class="dg-svg"><g class="mm-world"></g></svg><input class="mm-edit" hidden></div>
      <div class="mm-help">${T("Enter: sibling · Tab: child · F2 or double-click: edit · Space: fold · arrows: move around · Del: delete")}</div>
    </div>`;
  const $ = s => root.querySelector(s);
  const svg = $(".dg-svg"), world = $(".mm-world"), stage = $(".mm-stage"), edit = $(".mm-edit");
  let map, sel, z = 1, px = 0, py = 0, hist = [], editing = null, pos = {};
  const ctx = document.createElement("canvas").getContext("2d");
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function load() {
    try { map = JSON.parse(localStorage.getItem("lw-mindmap")); } catch (_) { }
    if (!map || !map.id) map = node(T("Main idea"), [node(T("First branch"), [node(T("A detail"))]), node(T("Second branch")), node(T("Third branch"), [node(T("Idea")), node(T("Another idea"))])]);
    sel = map.id;
  }
  const save = () => localStorage.setItem("lw-mindmap", JSON.stringify(map));
  const rec = () => { hist.push(JSON.stringify(map)); if (hist.length > 100) hist.shift(); };
  function find(id, n = map, parent = null) { if (n.id === id) return { n, parent }; for (const k of n.kids) { const r = find(id, k, n); if (r) return r; } return null; }
  // ---- layout ----
  function size(n, depth) {
    const fs = depth === 0 ? 20 : depth === 1 ? 15 : 13.5;
    ctx.font = `${depth < 2 ? "bold " : ""}${fs}px ${FONT}`;
    const lines = n.text.split("\n"), w = Math.max(30, ...lines.map(l => ctx.measureText(l).width));
    return { w: w + (depth === 0 ? 40 : 24), h: lines.length * fs * 1.25 + (depth === 0 ? 26 : 14), fs };
  }
  function layout() {
    pos = {};
    const GAPX = 48, GAPY = 12;
    function measure(n, depth) { const s = size(n, depth); n._s = s; n._h = n.open && n.kids.length ? Math.max(s.h, n.kids.reduce((t, k) => t + measure(k, depth + 1) + GAPY, -GAPY)) : s.h; return n._h; }
    measure(map, 0);
    const r = map._s;
    pos[map.id] = { x: -r.w / 2, y: -r.h / 2, w: r.w, h: r.h, d: 0, color: "#202020", side: 0 };
    const right = [], left = [];
    map.kids.forEach((k, i) => (map.kids.length > 3 && i % 2 ? left : right).push(k));
    function place(list, side) {
      let total = list.reduce((t, k) => t + k._h + GAPY * 2, -GAPY * 2), y = -total / 2;
      for (const k of list) { const idx = map.kids.indexOf(k); put(k, side, side > 0 ? r.w / 2 + GAPX : -r.w / 2 - GAPX, y + k._h / 2, 1, BRANCH[idx % BRANCH.length]); y += k._h + GAPY * 2; }
    }
    function put(n, side, x, cy, d, color) {
      const s = n._s, nx = side > 0 ? x : x - s.w;
      pos[n.id] = { x: nx, y: cy - s.h / 2, w: s.w, h: s.h, d, color, side, fs: s.fs };
      if (!n.open || !n.kids.length) return;
      let y = cy - n._h / 2;
      for (const k of n.kids) { put(k, side, side > 0 ? nx + s.w + GAPX : nx - GAPX, y + k._h / 2, d + 1, color); y += k._h + GAPY; }
    }
    place(right, 1); place(left, -1);
    pos[map.id].fs = map._s.fs;
  }
  function markup(forExport = false) {
    const out = [];
    (function edges(n) {
      const p = pos[n.id]; if (!p || !n.open) return;
      for (const k of n.kids) {
        const q = pos[k.id], side = q.side;
        const x1 = side > 0 ? p.x + p.w : p.x, y1 = p.y + p.h / 2, x2 = side > 0 ? q.x : q.x + q.w, y2 = q.y + q.h / 2, mx = (x1 + x2) / 2;
        out.push(`<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}" fill="none" stroke="${q.color}" stroke-width="${Math.max(1.5, 4 - q.d)}" stroke-linecap="round"/>`);
        edges(k);
      }
    })(map);
    (function nodes(n) {
      const p = pos[n.id]; if (!p) return;
      const root0 = p.d === 0, on = !forExport && n.id === sel;
      const fill = root0 ? "#202020" : p.d === 1 ? p.color : "#ffffff", tc = root0 || p.d === 1 ? "#ffffff" : "#202020";
      out.push(`<g class="mm-n" data-id="${n.id}"><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${root0 ? 14 : p.d === 1 ? 10 : 7}" fill="${fill}" stroke="${on ? "#1abc9c" : p.d > 1 ? p.color : fill}" stroke-width="${on ? 3 : p.d > 1 ? 1.5 : 0}"/>`);
      const lines = n.text.split("\n"), lh = p.fs * 1.25;
      out.push(`<text font-family="${FONT}" font-size="${p.fs}" fill="${tc}" text-anchor="middle"${p.d < 2 ? ' font-weight="bold"' : ""}>` +
        lines.map((l, i) => `<tspan x="${p.x + p.w / 2}" y="${p.y + p.h / 2 - (lines.length - 1) * lh / 2 + i * lh + p.fs * .35}">${esc(l) || " "}</tspan>`).join("") + "</text>");
      if (!forExport && n.kids.length && !root0) {
        const cx = p.side > 0 ? p.x + p.w + 9 : p.x - 9;
        out.push(`<g class="mm-fold" data-fold="${n.id}"><circle cx="${cx}" cy="${p.y + p.h / 2}" r="8" fill="#fff" stroke="${p.color}" stroke-width="1.5"/><text x="${cx}" y="${p.y + p.h / 2 + 4}" font-size="11" text-anchor="middle" fill="${p.color}" font-family="${FONT}">${n.open ? "−" : n.kids.length}</text></g>`);
      }
      out.push("</g>");
      if (n.open) n.kids.forEach(nodes);
    })(map);
    return out.join("");
  }
  function render() {
    layout();
    world.innerHTML = markup();
    world.setAttribute("transform", `translate(${px} ${py}) scale(${z})`);
    root.querySelector('[data-a="fit"]').textContent = Math.round(z * 100) + "%";
    save();
  }
  function bbox() { const ps = Object.values(pos); const x1 = Math.min(...ps.map(p => p.x)), y1 = Math.min(...ps.map(p => p.y)), x2 = Math.max(...ps.map(p => p.x + p.w)), y2 = Math.max(...ps.map(p => p.y + p.h)); return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }; }
  function fit() { layout(); const b = bbox(), r = svg.getBoundingClientRect(); z = Math.min(1.5, Math.max(.2, Math.min((r.width - 80) / b.w, (r.height - 80) / b.h))); px = r.width / 2 - (b.x + b.w / 2) * z; py = r.height / 2 - (b.y + b.h / 2) * z; render(); }
  function ensureVisible() {
    const p = pos[sel]; if (!p) return; const r = svg.getBoundingClientRect();
    const sx = p.x * z + px, sy = p.y * z + py;
    if (sx < 20) px += 20 - sx; if (sx + p.w * z > r.width - 20) px -= sx + p.w * z - r.width + 20;
    if (sy < 20) py += 20 - sy; if (sy + p.h * z > r.height - 20) py -= sy + p.h * z - r.height + 20;
    world.setAttribute("transform", `translate(${px} ${py}) scale(${z})`);
  }
  // ---- editing ----
  function addChild(id = sel) { const f = find(id); if (!f) return; rec(); const k = node(T("New idea")); f.n.kids.push(k); f.n.open = true; sel = k.id; render(); ensureVisible(); startEdit(); }
  function addSibling() { const f = find(sel); if (!f || !f.parent) return addChild(); rec(); const k = node(T("New idea")); f.parent.kids.splice(f.parent.kids.indexOf(f.n) + 1, 0, k); sel = k.id; render(); ensureVisible(); startEdit(); }
  function del() { const f = find(sel); if (!f || !f.parent) return; rec(); const i = f.parent.kids.indexOf(f.n); f.parent.kids.splice(i, 1); sel = (f.parent.kids[i] || f.parent.kids[i - 1] || f.parent).id; render(); }
  function startEdit() {
    const p = pos[sel], f = find(sel); if (!p || !f) return;
    editing = sel;
    Object.assign(edit.style, { left: p.x * z + px + "px", top: p.y * z + py + "px", width: Math.max(120, p.w * z) + "px", height: p.h * z + "px", fontSize: p.fs * z + "px" });
    edit.value = f.n.text; edit.hidden = false; edit.focus(); edit.select();
  }
  function commit(cancel) {
    if (!editing) return; const f = find(editing); editing = null; edit.hidden = true;
    if (f && !cancel && edit.value.trim() && edit.value !== f.n.text) { rec(); f.n.text = edit.value.trim(); }
    render(); stage.focus({ preventScroll: true });
  }
  edit.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); commit(); } else if (e.key === "Escape") commit(true);
    else if (e.key === "Tab") { e.preventDefault(); commit(); addChild(); }
  });
  edit.addEventListener("blur", () => commit());
  // ---- navigation ----
  function move(dir) {
    const f = find(sel); if (!f) return; const p = pos[sel];
    const visible = Object.entries(pos).filter(([id]) => id !== sel);
    let best = null, bd = Infinity;
    for (const [id, q] of visible) {
      const dx = (q.x + q.w / 2) - (p.x + p.w / 2), dy = (q.y + q.h / 2) - (p.y + p.h / 2);
      const ok = dir === "left" ? dx < -5 : dir === "right" ? dx > 5 : dir === "up" ? dy < -5 : dy > 5;
      if (!ok) continue;
      const d = dir === "left" || dir === "right" ? Math.abs(dx) + Math.abs(dy) * 3 : Math.abs(dy) + Math.abs(dx) * 3;
      if (d < bd) { bd = d; best = id; }
    }
    if (best) { sel = best; render(); ensureVisible(); }
  }
  stage.addEventListener("keydown", e => {
    if (editing) return;
    const k = e.key;
    if (k === "Tab") { e.preventDefault(); addChild(); }
    else if (k === "Enter") { e.preventDefault(); addSibling(); }
    else if (k === "F2") { e.preventDefault(); startEdit(); }
    else if (k === "Delete" || k === "Backspace") { e.preventDefault(); del(); }
    else if (k === " ") { e.preventDefault(); const f = find(sel); if (f && f.parent && f.n.kids.length) { f.n.open = !f.n.open; render(); } }
    else if (k.startsWith("Arrow")) { e.preventDefault(); move(k.slice(5).toLowerCase()); }
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "z") { e.preventDefault(); undo(); }
    else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { startEdit(); edit.value = k; }
  });
  function undo() { if (!hist.length) return; map = JSON.parse(hist.pop()); if (!find(sel)) sel = map.id; render(); }
  let drag = null, lastClick = 0;
  svg.addEventListener("pointerdown", e => {
    if (editing) commit();
    stage.focus({ preventScroll: true });
    const fold = e.target.closest("[data-fold]"), n = e.target.closest(".mm-n");
    if (fold) { const f = find(fold.dataset.fold); f.n.open = !f.n.open; render(); return; }
    if (n) {
      const dbl = n.dataset.id === sel && performance.now() - lastClick < 400; lastClick = performance.now();
      sel = n.dataset.id; render(); if (dbl) startEdit(); return;
    }
    drag = { x: e.clientX, y: e.clientY, px, py }; svg.setPointerCapture(e.pointerId); svg.classList.add("panning");
  });
  svg.addEventListener("pointermove", e => { if (!drag) return; px = drag.px + e.clientX - drag.x; py = drag.py + e.clientY - drag.y; world.setAttribute("transform", `translate(${px} ${py}) scale(${z})`); });
  svg.addEventListener("pointerup", () => { drag = null; svg.classList.remove("panning"); });
  svg.addEventListener("wheel", e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const r = svg.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, nz = Math.min(3, Math.max(.2, z * Math.exp(-e.deltaY * .002))); px = sx - (sx - px) * nz / z; py = sy - (sy - py) * nz / z; z = nz; }
    else { px -= e.deltaX; py -= e.deltaY; }
    world.setAttribute("transform", `translate(${px} ${py}) scale(${z})`); root.querySelector('[data-a="fit"]').textContent = Math.round(z * 100) + "%";
  }, { passive: false });
  // ---- files ----
  function exportSVG() {
    layout(); const b = bbox(), pad = 30;
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(b.w + pad * 2)}" height="${Math.ceil(b.h + pad * 2)}" viewBox="${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}"><rect x="${b.x - pad}" y="${b.y - pad}" width="${b.w + pad * 2}" height="${b.h + pad * 2}" fill="#ffffff"/>${markup(true)}</svg>`, w: b.w + pad * 2, h: b.h + pad * 2 };
  }
  const outline = (n, d = 0) => "  ".repeat(d) + "- " + n.text.replace(/\n/g, " ") + "\n" + n.kids.map(k => outline(k, d + 1)).join("");
  function fromOutline(txt) {
    const lines = txt.split("\n").filter(l => l.trim());
    if (!lines.length) return null;
    const stack = [];
    let rootN = null;
    for (const l of lines) {
      const ind = l.match(/^\s*/)[0].replace(/\t/g, "  ").length, text = l.trim().replace(/^([-*+]|\d+[.)]|#+)\s*/, "");
      const n = node(text);
      while (stack.length && stack[stack.length - 1].ind >= ind) stack.pop();
      if (!stack.length) { if (!rootN) rootN = n; else rootN.kids.push(n); } else stack[stack.length - 1].n.kids.push(n);
      stack.push({ ind, n });
    }
    return rootN;
  }
  const ACT = {
    new: () => { if (!confirm(T("Start a new mind map? The current one is removed (Undo brings it back)."))) return; rec(); map = node(T("Main idea")); sel = map.id; fit(); },
    open: () => $(".mm-file").click(),
    save: () => window.Color.download("mindmap.json", JSON.stringify(map), "application/json"),
    child: () => addChild(), sibling: () => addSibling(), del, undo,
    zoomin: () => { z = Math.min(3, z * 1.2); render(); }, zoomout: () => { z = Math.max(.2, z / 1.2); render(); }, fit,
    svg: () => window.Color.download("mindmap.svg", exportSVG().svg, "image/svg+xml"),
    png: async () => {
      const x = exportSVG(), img = new Image(); img.src = URL.createObjectURL(new Blob([x.svg], { type: "image/svg+xml" })); await img.decode();
      const c = document.createElement("canvas"); c.width = x.w * 2; c.height = x.h * 2; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => window.Color.download("mindmap.png", b), "image/png");
    },
    outline: () => window.Color.download("mindmap.md", outline(map), "text/markdown"),
  };
  root.querySelectorAll("[data-a]").forEach(b => b.addEventListener("click", () => ACT[b.dataset.a]()));
  $(".mm-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return; const txt = await f.text();
    let m = null;
    try { m = JSON.parse(txt); if (!m.id || !Array.isArray(m.kids)) m = null; } catch (_) { m = fromOutline(txt); }
    if (!m) { window.Color.toast(T("This file could not be read as a mind map.")); return; }
    rec(); map = m; sel = map.id; fit(); e.target.value = "";
  });
  load(); render(); setTimeout(fit, 30); window.addEventListener("resize", () => render());
})();
