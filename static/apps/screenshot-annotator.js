// Screenshot annotator: paste a screenshot, draw arrows, boxes, text, numbered steps, highlights and blur.
(() => {
  const { T, save } = window.LWX;
  const root = document.getElementById("app-root");
  const TOOLS = [["select", "↖", "Select & move (V)"], ["arrow", "➜", "Arrow (A)"], ["rect", "▭", "Box (R)"], ["ellipse", "◯", "Circle (E)"], ["line", "╱", "Line (L)"],
    ["pen", "✎", "Pen (P)"], ["hl", "▌", "Highlighter (H)"], ["text", "T", "Text (T)"], ["step", "①", "Numbered step (N)"], ["blur", "▦", "Blur area (B)"], ["crop", "⛶", "Crop (C)"]];
  const COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#111111", "#ffffff"];
  root.innerHTML = `<div class="x-stack"><div class="sa-dz"></div>
    <div class="sa-ed x-stack" hidden>
      <div class="card-panel sa-bar">
        <div class="sa-tools">${TOOLS.map(([k, i, n], j) => `<button type="button" class="sa-t${j === 1 ? " on" : ""}" data-t="${k}" title="${T(n)}">${i}</button>`).join("")}</div>
        <div class="sa-colors">${COLORS.map((c, i) => `<button type="button" class="sa-col${i ? "" : " on"}" data-c="${c}" style="background:${c}"></button>`).join("")}<input type="color" class="sa-cc" value="#ef4444"></div>
        <label class="sa-wl">${T("Size")} <input type="range" class="sa-w" min="1" max="12" value="4"></label>
        <span style="flex:1"></span>
        <button type="button" class="x-icon-btn sa-undo" title="${T("Undo")} (Ctrl+Z)">↶</button><button type="button" class="x-icon-btn sa-redo" title="${T("Redo")} (Ctrl+Y)">↷</button>
        <button type="button" class="btn ghost small sa-crop-ok" hidden>✓ ${T("Apply crop")}</button>
        <button type="button" class="btn primary small sa-copy">📋 ${T("Copy")}</button><button type="button" class="btn ghost small sa-save">⬇ PNG</button><button type="button" class="btn ghost small sa-jpg">⬇ JPG</button>
        <button type="button" class="btn ghost small sa-new">${T("New")}</button>
      </div>
      <div class="sa-stage"><canvas class="sa-c" tabindex="0"></canvas><input type="text" class="sa-input" hidden></div>
      <p class="x-faint">${T("Tip: Ctrl+V pastes a new screenshot at any time. Delete removes the selected shape.")}</p>
    </div></div>`;
  const $ = s => root.querySelector(s);
  const cv = $(".sa-c"), input = $(".sa-input");
  let base = null, shapes = [], tool = "arrow", color = "#ef4444", sel = -1, draft = null, crop = null, undo = [], redo = [], view = 1;
  const width = () => +$(".sa-w").value;
  const snap = () => { undo.push({ base, shapes: JSON.parse(JSON.stringify(shapes)) }); if (undo.length > 60) undo.shift(); redo = []; };
  const nextStep = () => shapes.filter(s => s.type === "step").length + 1;

  function arrow(x, s) {
    const a = Math.atan2(s.y2 - s.y, s.x2 - s.x), w = s.w * 2.2, head = Math.max(12, w * 4.5);
    x.lineWidth = w; x.lineCap = "round"; x.strokeStyle = s.color; x.fillStyle = s.color;
    x.beginPath(); x.moveTo(s.x, s.y); x.lineTo(s.x2 - Math.cos(a) * head * .8, s.y2 - Math.sin(a) * head * .8); x.stroke();
    x.beginPath(); x.moveTo(s.x2, s.y2); x.lineTo(s.x2 - head * Math.cos(a - .42), s.y2 - head * Math.sin(a - .42)); x.lineTo(s.x2 - head * Math.cos(a + .42), s.y2 - head * Math.sin(a + .42)); x.closePath(); x.fill();
  }
  function shape(x, s, src) {
    x.save();
    const L = Math.min(s.x, s.x2), Tp = Math.min(s.y, s.y2), W = Math.abs(s.x2 - s.x), H = Math.abs(s.y2 - s.y);
    switch (s.type) {
      case "arrow": arrow(x, s); break;
      case "rect": x.strokeStyle = s.color; x.lineWidth = s.w * 1.6; x.lineJoin = "round"; x.strokeRect(L, Tp, W, H); break;
      case "ellipse": x.strokeStyle = s.color; x.lineWidth = s.w * 1.6; x.beginPath(); x.ellipse(L + W / 2, Tp + H / 2, W / 2, H / 2, 0, 0, 7); x.stroke(); break;
      case "line": x.strokeStyle = s.color; x.lineWidth = s.w * 1.6; x.lineCap = "round"; x.beginPath(); x.moveTo(s.x, s.y); x.lineTo(s.x2, s.y2); x.stroke(); break;
      case "pen": case "hl":
        x.strokeStyle = s.color; x.lineCap = x.lineJoin = "round"; x.lineWidth = s.type === "hl" ? s.w * 6 : s.w * 1.4;
        if (s.type === "hl") { x.globalAlpha = .38; x.globalCompositeOperation = "multiply"; }
        x.beginPath(); s.pts.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); break;
      case "text": {
        const fs = 10 + s.w * 4; x.font = `600 ${fs}px Inter, system-ui, sans-serif`; x.textBaseline = "top";
        const lines = s.text.split("\n"), tw = Math.max(...lines.map(l => x.measureText(l).width));
        x.fillStyle = s.color === "#ffffff" ? "rgba(0,0,0,.65)" : "rgba(255,255,255,.85)"; x.fillRect(s.x - 5, s.y - 4, tw + 10, lines.length * fs * 1.25 + 6);
        x.fillStyle = s.color; lines.forEach((l, i) => x.fillText(l, s.x, s.y + i * fs * 1.25)); break;
      }
      case "step": {
        const r = 11 + s.w * 2.2; x.fillStyle = s.color; x.beginPath(); x.arc(s.x, s.y, r, 0, 7); x.fill();
        x.strokeStyle = "#fff"; x.lineWidth = 2; x.stroke();
        x.fillStyle = s.color === "#ffffff" ? "#111" : "#fff"; x.font = `700 ${r * 1.15}px Inter, system-ui, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(String(s.n), s.x, s.y + 1); break;
      }
      case "blur": {
        if (W < 2 || H < 2) break;
        const cells = Math.max(2, Math.round(Math.max(W, H) / (6 + s.w * 2))), t = document.createElement("canvas");
        t.width = Math.max(1, Math.round(cells * W / Math.max(W, H))); t.height = Math.max(1, Math.round(cells * H / Math.max(W, H)));
        t.getContext("2d").drawImage(src, L, Tp, W, H, 0, 0, t.width, t.height);
        x.imageSmoothingEnabled = false; x.drawImage(t, 0, 0, t.width, t.height, L, Tp, W, H); break;
      }
    }
    x.restore();
  }
  function bbox(s) {
    if (s.type === "pen" || s.type === "hl") { const xs = s.pts.map(p => p[0]), ys = s.pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
    if (s.type === "step") { const r = 11 + s.w * 2.2; return [s.x - r, s.y - r, s.x + r, s.y + r]; }
    if (s.type === "text") { const fs = 10 + s.w * 4, n = s.text.split("\n"); return [s.x - 5, s.y - 4, s.x + Math.max(...n.map(l => l.length)) * fs * .6, s.y + n.length * fs * 1.25]; }
    return [Math.min(s.x, s.x2), Math.min(s.y, s.y2), Math.max(s.x, s.x2), Math.max(s.y, s.y2)];
  }
  function flatten(withShapes = true) {
    const c = document.createElement("canvas"); c.width = base.width; c.height = base.height;
    const x = c.getContext("2d"); x.drawImage(base, 0, 0);
    if (withShapes) { shapes.filter(s => s.type === "blur").forEach(s => shape(x, s, base)); shapes.filter(s => s.type !== "blur").forEach(s => shape(x, s, base)); }
    return c;
  }
  function render() {
    if (!base) return;
    const maxW = $(".sa-stage").clientWidth - 2;
    view = Math.min(1, maxW / base.width);
    cv.width = base.width; cv.height = base.height; cv.style.width = base.width * view + "px";
    const x = cv.getContext("2d"); x.drawImage(flatten(), 0, 0);
    if (draft) shape(x, draft, base);
    if (sel >= 0 && shapes[sel]) { const [a, b, c, d] = bbox(shapes[sel]); x.save(); x.setLineDash([6, 4]); x.strokeStyle = "#1abc9c"; x.lineWidth = 2 / view; x.strokeRect(a - 6, b - 6, c - a + 12, d - b + 12); x.restore(); }
    if (crop) {
      const L = Math.min(crop.x, crop.x2), Tp = Math.min(crop.y, crop.y2), W = Math.abs(crop.x2 - crop.x), H = Math.abs(crop.y2 - crop.y);
      x.save(); x.fillStyle = "rgba(0,0,0,.5)"; x.beginPath(); x.rect(0, 0, cv.width, cv.height); x.rect(L, Tp, W, H); x.fill("evenodd");
      x.strokeStyle = "#fff"; x.setLineDash([8, 6]); x.lineWidth = 2 / view; x.strokeRect(L, Tp, W, H); x.restore();
    }
    $(".sa-crop-ok").hidden = !crop;
  }
  function setBase(img) {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; c.getContext("2d").drawImage(img, 0, 0);
    if (base) snap();
    base = c; shapes = []; sel = -1; crop = null;
    $(".sa-ed").hidden = false; $(".sa-dz").hidden = true; render(); cv.focus();
  }
  const loadBlob = b => createImageBitmap(b).then(setBase).catch(() => window.Color.toast(T("This picture could not be opened.")));
  window.ImgKit.dropzone($(".sa-dz"), { title: T("Paste a screenshot (Ctrl+V) or drop a picture"), button: T("Choose picture"), onFiles: f => loadBlob(f[0]) });
  document.addEventListener("paste", e => {
    if (e.target === input) return;
    const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith("image/"));
    if (f) { e.preventDefault(); loadBlob(f); }
  });
  const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; };
  function hitTest(px, py) {
    for (let i = shapes.length - 1; i >= 0; i--) { const [a, b, c, d] = bbox(shapes[i]); if (px >= a - 8 && px <= c + 8 && py >= b - 8 && py <= d + 8) return i; }
    return -1;
  }
  function commitText() {
    if (input.hidden) return;
    const t = input.value.trim(); input.hidden = true;
    if (t) { snap(); shapes.push({ type: "text", x: +input.dataset.x, y: +input.dataset.y, text: t, color, w: width() }); render(); }
  }
  input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitText(); } if (e.key === "Escape") { input.hidden = true; } });
  input.addEventListener("blur", commitText);
  cv.addEventListener("pointerdown", e => {
    if (!base) return;
    const [px, py] = pt(e);
    if (tool === "text") {
      commitText();
      Object.assign(input.style, { left: e.offsetX + "px", top: e.offsetY + "px", color, fontSize: (10 + width() * 4) * view + "px" });
      input.dataset.x = px; input.dataset.y = py; input.value = ""; input.hidden = false; setTimeout(() => input.focus()); return;
    }
    if (tool === "step") { snap(); shapes.push({ type: "step", x: px, y: py, n: nextStep(), color, w: width() }); render(); return; }
    cv.setPointerCapture(e.pointerId);
    let mv;
    if (tool === "select") {
      sel = hitTest(px, py); render(); if (sel < 0) return;
      snap(); const s = shapes[sel]; let lx = px, ly = py;
      mv = m => { const [qx, qy] = pt(m), dx = qx - lx, dy = qy - ly; lx = qx; ly = qy;
        if (s.pts) s.pts = s.pts.map(([a, b]) => [a + dx, b + dy]); else { s.x += dx; s.y += dy; if (s.x2 != null) { s.x2 += dx; s.y2 += dy; } } render(); };
    } else if (tool === "crop") {
      crop = { x: px, y: py, x2: px, y2: py };
      mv = m => { const [qx, qy] = pt(m); crop.x2 = Math.max(0, Math.min(cv.width, qx)); crop.y2 = Math.max(0, Math.min(cv.height, qy)); render(); };
    } else {
      draft = tool === "pen" || tool === "hl" ? { type: tool, pts: [[px, py]], color: tool === "hl" && color === "#ef4444" ? "#fde047" : color, w: width() } : { type: tool, x: px, y: py, x2: px, y2: py, color, w: width() };
      mv = m => { const [qx, qy] = pt(m); if (draft.pts) draft.pts.push([qx, qy]); else { draft.x2 = qx; draft.y2 = qy; if (m.shiftKey && (tool === "rect" || tool === "ellipse")) { const d = Math.max(Math.abs(qx - draft.x), Math.abs(qy - draft.y)); draft.x2 = draft.x + Math.sign(qx - draft.x) * d; draft.y2 = draft.y + Math.sign(qy - draft.y) * d; } } render(); };
    }
    const up = () => {
      cv.removeEventListener("pointermove", mv); cv.removeEventListener("pointerup", up);
      if (draft) { const big = draft.pts ? draft.pts.length > 1 : Math.hypot(draft.x2 - draft.x, draft.y2 - draft.y) > 4; if (big) { snap(); shapes.push(draft); } draft = null; render(); }
      if (crop && Math.abs(crop.x2 - crop.x) < 8) { crop = null; render(); }
    };
    cv.addEventListener("pointermove", mv); cv.addEventListener("pointerup", up);
  });
  function applyCrop() {
    if (!crop) return;
    const L = Math.round(Math.min(crop.x, crop.x2)), Tp = Math.round(Math.min(crop.y, crop.y2)), W = Math.round(Math.abs(crop.x2 - crop.x)), H = Math.round(Math.abs(crop.y2 - crop.y));
    const flat = flatten(), c = document.createElement("canvas"); c.width = W; c.height = H; c.getContext("2d").drawImage(flat, L, Tp, W, H, 0, 0, W, H);
    snap(); base = c; shapes = []; crop = null; sel = -1; setTool("arrow"); render();
  }
  function setTool(t) {
    commitText(); tool = t; if (t !== "crop") crop = null; if (t !== "select") sel = -1;
    root.querySelectorAll(".sa-t").forEach(b => b.classList.toggle("on", b.dataset.t === t)); cv.style.cursor = t === "select" ? "default" : t === "text" ? "text" : "crosshair"; render();
  }
  $(".sa-tools").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (b) setTool(b.dataset.t); });
  $(".sa-colors").addEventListener("click", e => { const b = e.target.closest("[data-c]"); if (!b) return; color = b.dataset.c; $(".sa-cc").value = color; root.querySelectorAll(".sa-col").forEach(x => x.classList.toggle("on", x === b)); if (sel >= 0) { snap(); shapes[sel].color = color; render(); } });
  $(".sa-cc").addEventListener("input", e => { color = e.target.value; root.querySelectorAll(".sa-col").forEach(x => x.classList.remove("on")); if (sel >= 0) { shapes[sel].color = color; render(); } });
  $(".sa-w").addEventListener("input", () => { if (sel >= 0) { shapes[sel].w = width(); render(); } });
  const doUndo = () => { if (!undo.length) return; redo.push({ base, shapes }); ({ base, shapes } = undo.pop()); sel = -1; render(); };
  const doRedo = () => { if (!redo.length) return; undo.push({ base, shapes }); ({ base, shapes } = redo.pop()); sel = -1; render(); };
  $(".sa-undo").addEventListener("click", doUndo); $(".sa-redo").addEventListener("click", doRedo);
  $(".sa-crop-ok").addEventListener("click", applyCrop);
  document.addEventListener("keydown", e => {
    if (!base || $(".sa-ed").hidden || e.target.matches("input,textarea,select")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); doRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && sel < 0) { e.preventDefault(); copy(); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && sel >= 0) { snap(); shapes.splice(sel, 1); sel = -1; render(); return; }
    if (e.key === "Enter" && crop) { applyCrop(); return; }
    if (e.key === "Escape") { crop = null; sel = -1; render(); return; }
    const k = { v: "select", a: "arrow", r: "rect", e: "ellipse", l: "line", p: "pen", h: "hl", t: "text", n: "step", b: "blur", c: "crop" }[e.key.toLowerCase()];
    if (k && !e.ctrlKey && !e.metaKey && !e.altKey) setTool(k);
  });
  async function copy() {
    const blob = await new Promise(r => flatten().toBlob(r, "image/png"));
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); window.Color.toast(T("Copied, paste it with Ctrl+V.")); }
    catch { save("screenshot.png", blob); window.Color.toast(T("Copying pictures needs HTTPS, so it was downloaded instead.")); }
  }
  $(".sa-copy").addEventListener("click", copy);
  $(".sa-save").addEventListener("click", () => flatten().toBlob(b => save("screenshot.png", b), "image/png"));
  $(".sa-jpg").addEventListener("click", () => flatten().toBlob(b => save("screenshot.jpg", b), "image/jpeg", .92));
  $(".sa-new").addEventListener("click", () => { base = null; shapes = []; undo = []; redo = []; $(".sa-ed").hidden = true; $(".sa-dz").hidden = false; });
  window.addEventListener("resize", render);
})();
