// Whiteboard: an endless canvas shared live between browsers (the server keeps the elements and an operation log).
(() => {
  const { T, esc, get, post, save, ago } = window.LWX;
  const root = document.getElementById("app-root");
  const TOOLS = [["select", "↖", "Select & move (V)"], ["hand", "✋", "Move the board (Space)"], ["pen", "✎", "Pen (P)"], ["hl", "▌", "Highlighter (H)"], ["line", "╱", "Line (L)"], ["arrow", "➜", "Arrow (A)"],
    ["rect", "▭", "Box (R)"], ["ellipse", "◯", "Circle (E)"], ["text", "T", "Text (T)"], ["note", "🗒", "Sticky note (N)"], ["eraser", "⌫", "Eraser (X)"]];
  const COLORS = ["#e6e6e6", "#111111", "#ef4444", "#f59e0b", "#9bc139", "#1abc9c", "#3b82f6", "#a855f7"];
  const NOTE = ["#fde68a", "#bbf7d0", "#bfdbfe", "#fbcfe8", "#fed7aa"];
  root.innerHTML = `<div class="x-stack">
    <div class="wb-boards card-panel x-stack"><div class="x-row"><input type="text" class="wb-title-new" placeholder="${T("Name of the new board")}"><button type="button" class="btn primary wb-create">＋ ${T("New board")}</button></div><div class="wb-blist"></div></div>
    <div class="wb-ed x-stack" hidden>
      <div class="card-panel wb-bar sa-bar">
        <button type="button" class="btn ghost small wb-back">‹ ${T("Boards")}</button><input type="text" class="wb-title" style="width:180px">
        <div class="sa-tools">${TOOLS.map(([k, i, n]) => `<button type="button" class="sa-t${k === "pen" ? " on" : ""}" data-t="${k}" title="${T(n)}">${i}</button>`).join("")}</div>
        <div class="sa-colors">${COLORS.map((c, i) => `<button type="button" class="sa-col${i ? "" : " on"}" data-c="${c}" style="background:${c}"></button>`).join("")}</div>
        <label class="sa-wl">${T("Size")} <input type="range" class="wb-w" min="1" max="12" value="3"></label>
        <span style="flex:1"></span>
        <span class="x-faint wb-sync"></span>
        <button type="button" class="x-icon-btn wb-undo" title="${T("Undo")} (Ctrl+Z)">↶</button>
        <button type="button" class="x-icon-btn wb-fit" title="${T("Show everything")}">⤢</button>
        <button type="button" class="btn ghost small wb-png">⬇ PNG</button><button type="button" class="btn ghost small wb-svg">⬇ SVG</button>
        <button type="button" class="btn ghost small wb-link">🔗 ${T("Link")}</button><button type="button" class="btn ghost small wb-clear">${T("Clear")}</button>
      </div>
      <div class="wb-stage"><canvas class="wb-c"></canvas><textarea class="wb-edit" hidden></textarea></div>
      <p class="x-faint">${T("Scroll to zoom, hold Space or the middle mouse button to move. Double-click text or a note to edit it. Paste pictures with Ctrl+V.")}</p>
    </div></div>`;
  const $ = s => root.querySelector(s);
  const cv = $(".wb-c"), stage = $(".wb-stage"), ed = $(".wb-edit");
  let board = null, els = new Map(), order = [], seq = 0, queue = [], tool = "pen", color = COLORS[0], cam = { x: 0, y: 0, z: 1 }, sel = null, draft = null, mine = [], pollT = 0, flushT = 0, space = false;
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const width = () => +$(".wb-w").value;

  // ---------- board list ----------
  async function boards() {
    const j = await get("/api/x/whiteboard/list");
    $(".wb-blist").innerHTML = j.boards.length ? `<div class="wb-grid">${j.boards.map(b => `<div class="wb-card" data-id="${b.id}"><b>${esc(b.title)}</b><span class="x-faint">${T("{n} elements", { n: b.count })} · ${ago(b.updated)}</span>
      <div class="x-row"><button type="button" class="btn small primary" data-open="${b.id}">${T("Open")}</button><button type="button" class="x-icon-btn" data-del="${b.id}" title="${T("Delete")}">✕</button></div></div>`).join("")}</div>`
      : `<div class="x-empty">${T("No boards yet.")}</div>`;
  }
  $(".wb-blist").addEventListener("click", async e => {
    const o = e.target.closest("[data-open]"), d = e.target.closest("[data-del]");
    if (o) open(o.dataset.open);
    if (d && confirm(T("Delete this board for everyone?"))) { await post(`/api/x/whiteboard/${d.dataset.del}/delete`, {}); boards(); }
  });
  $(".wb-create").addEventListener("click", async () => { const j = await post("/api/x/whiteboard/create", { title: $(".wb-title-new").value || T("Whiteboard") }); $(".wb-title-new").value = ""; open(j.id); });
  async function open(id) {
    const j = await get(`/api/x/whiteboard/${id}`);
    board = id; seq = j.seq; els = new Map(j.elements.map(e => [e.id, e])); order = j.elements.map(e => e.id); mine = [];
    $(".wb-title").value = j.title; $(".wb-boards").hidden = true; $(".wb-ed").hidden = false;
    history.replaceState(null, "", `${location.pathname}?b=${id}`);
    resize(); fit(); poll();
  }
  $(".wb-back").addEventListener("click", () => { flush(); board = null; clearTimeout(pollT); $(".wb-ed").hidden = true; $(".wb-boards").hidden = false; history.replaceState(null, "", location.pathname); boards(); });
  $(".wb-title").addEventListener("change", e => post(`/api/x/whiteboard/${board}/rename`, { title: e.target.value }));

  // ---------- sync ----------
  function apply(op) {
    if (op.type === "add" || op.type === "update") { if (!els.has(op.el.id)) order.push(op.el.id); els.set(op.el.id, op.el); }
    else if (op.type === "del") op.ids.forEach(i => { els.delete(i); order = order.filter(x => x !== i); });
    else if (op.type === "clear") { els.clear(); order = []; }
  }
  function send(op) { apply(op); queue.push(op); clearTimeout(flushT); flushT = setTimeout(flush, 250); draw(); }
  async function flush() {
    if (!queue.length || !board) return;
    const ops = queue; queue = [];
    try { const r = await post(`/api/x/whiteboard/${board}/ops`, { ops: JSON.stringify(ops) }); $(".wb-sync").textContent = "✓ " + T("Saved"); void r; }
    catch (e) { queue = ops.concat(queue); $(".wb-sync").textContent = "⚠ " + e.message; flushT = setTimeout(flush, 2000); }
  }
  async function poll() {
    clearTimeout(pollT);
    if (!board) return;
    try {
      const j = await get(`/api/x/whiteboard/${board}?since=${seq}`);
      if (j.full) { els = new Map(j.elements.map(e => [e.id, e])); order = j.elements.map(e => e.id); queue.forEach(apply); }
      else { j.ops.forEach(apply); queue.forEach(apply); }
      if (j.full || j.ops.length) draw();
      seq = j.seq;
    } catch { /* offline for a moment */ }
    pollT = setTimeout(poll, document.hidden ? 5000 : 1000);
  }

  // ---------- drawing ----------
  function resize() { const r = stage.getBoundingClientRect(); cv.width = r.width * devicePixelRatio; cv.height = r.height * devicePixelRatio; draw(); }
  const toWorld = (sx, sy) => [(sx - cam.x) / cam.z, (sy - cam.y) / cam.z];
  function arrowHead(x, e) {
    const a = Math.atan2(e.y2 - e.y, e.x2 - e.x), h = 8 + e.w * 3;
    x.beginPath(); x.moveTo(e.x2, e.y2); x.lineTo(e.x2 - h * Math.cos(a - .45), e.y2 - h * Math.sin(a - .45)); x.lineTo(e.x2 - h * Math.cos(a + .45), e.y2 - h * Math.sin(a + .45)); x.closePath(); x.fill();
  }
  const imgs = new Map();
  function paint(x, e) {
    x.save(); x.strokeStyle = x.fillStyle = e.color || "#e6e6e6"; x.lineWidth = e.w || 3; x.lineCap = x.lineJoin = "round";
    switch (e.kind) {
      case "pen": case "hl":
        if (e.kind === "hl") { x.globalAlpha = .35; x.lineWidth = (e.w || 3) * 5; }
        x.beginPath(); e.pts.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); if (e.pts.length === 1) x.lineTo(e.pts[0][0] + .1, e.pts[0][1]); x.stroke(); break;
      case "line": case "arrow": x.beginPath(); x.moveTo(e.x, e.y); x.lineTo(e.x2, e.y2); x.stroke(); if (e.kind === "arrow") arrowHead(x, e); break;
      case "rect": x.strokeRect(Math.min(e.x, e.x2), Math.min(e.y, e.y2), Math.abs(e.x2 - e.x), Math.abs(e.y2 - e.y)); break;
      case "ellipse": x.beginPath(); x.ellipse((e.x + e.x2) / 2, (e.y + e.y2) / 2, Math.abs(e.x2 - e.x) / 2, Math.abs(e.y2 - e.y) / 2, 0, 0, 7); x.stroke(); break;
      case "text": x.font = `${e.size || 22}px Inter, system-ui, sans-serif`; x.textBaseline = "top"; (e.text || "").split("\n").forEach((l, i) => x.fillText(l, e.x, e.y + i * (e.size || 22) * 1.25)); break;
      case "note": {
        x.shadowColor = "rgba(0,0,0,.3)"; x.shadowBlur = 8; x.shadowOffsetY = 3; x.fillStyle = e.color; x.fillRect(e.x, e.y, e.w2, e.h2); x.shadowColor = "transparent";
        x.fillStyle = "#222"; x.font = "17px Inter, system-ui, sans-serif"; x.textBaseline = "top";
        const words = (e.text || "").split(/(\s+)/); let line = "", yy = e.y + 12; const max = e.w2 - 24;
        for (const w of words) { if (w === "\n" || x.measureText(line + w).width > max) { x.fillText(line, e.x + 12, yy); yy += 22; line = w.trim() ? w : ""; if (yy > e.y + e.h2 - 22) break; } else line += w; }
        if (yy <= e.y + e.h2 - 22) x.fillText(line, e.x + 12, yy); break;
      }
      case "image": {
        let im = imgs.get(e.id); if (!im) { im = new Image(); im.onload = draw; im.src = e.src; imgs.set(e.id, im); }
        if (im.complete) x.drawImage(im, e.x, e.y, e.w2, e.h2); break;
      }
    }
    x.restore();
  }
  function bbox(e) {
    if (e.pts) { const xs = e.pts.map(p => p[0]), ys = e.pts.map(p => p[1]), p = (e.w || 3) * (e.kind === "hl" ? 3 : 1); return [Math.min(...xs) - p, Math.min(...ys) - p, Math.max(...xs) + p, Math.max(...ys) + p]; }
    if (e.kind === "text") { const n = (e.text || "").split("\n"), s = e.size || 22; return [e.x, e.y, e.x + Math.max(...n.map(l => l.length)) * s * .55, e.y + n.length * s * 1.25]; }
    if (e.w2) return [e.x, e.y, e.x + e.w2, e.y + e.h2];
    return [Math.min(e.x, e.x2), Math.min(e.y, e.y2), Math.max(e.x, e.x2), Math.max(e.y, e.y2)];
  }
  function draw() {
    if (!board) return;
    const x = cv.getContext("2d"), d = devicePixelRatio;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height);
    // dot grid
    x.setTransform(d, 0, 0, d, 0, 0); const g = 40 * cam.z; x.fillStyle = "rgba(128,128,128,.25)";
    if (g > 8) for (let gx = cam.x % g; gx < cv.width / d; gx += g) for (let gy = cam.y % g; gy < cv.height / d; gy += g) x.fillRect(gx, gy, 1.5, 1.5);
    x.setTransform(d * cam.z, 0, 0, d * cam.z, d * cam.x, d * cam.y);
    for (const id of order) { const e = els.get(id); if (e) paint(x, e); }
    if (draft) paint(x, draft);
    if (sel && els.has(sel)) { const [a, b, c, dd] = bbox(els.get(sel)); x.save(); x.setLineDash([6 / cam.z, 4 / cam.z]); x.strokeStyle = "#1abc9c"; x.lineWidth = 1.5 / cam.z; x.strokeRect(a - 6, b - 6, c - a + 12, dd - b + 12); x.restore(); }
  }
  function hit(wx, wy) {
    for (let i = order.length - 1; i >= 0; i--) { const e = els.get(order[i]); if (!e) continue; const [a, b, c, d] = bbox(e); if (wx >= a - 6 && wx <= c + 6 && wy >= b - 6 && wy <= d + 6) return e; }
    return null;
  }
  function fit() {
    if (!els.size) { cam = { x: stage.clientWidth / 2, y: stage.clientHeight / 2, z: 1 }; draw(); return; }
    let A = Infinity, B = Infinity, C = -Infinity, D = -Infinity;
    for (const e of els.values()) { const [a, b, c, d] = bbox(e); A = Math.min(A, a); B = Math.min(B, b); C = Math.max(C, c); D = Math.max(D, d); }
    const z = Math.min(2, (stage.clientWidth - 80) / (C - A || 1), (stage.clientHeight - 80) / (D - B || 1));
    cam = { z, x: stage.clientWidth / 2 - (A + C) / 2 * z, y: stage.clientHeight / 2 - (B + D) / 2 * z }; draw();
  }
  // ---------- input ----------
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener("wheel", e => {
    e.preventDefault(); const [sx, sy] = local(e);
    if (e.ctrlKey || !e.shiftKey) { const f = Math.exp(-e.deltaY * .0015), z = Math.max(.1, Math.min(6, cam.z * f)); cam.x = sx - (sx - cam.x) * z / cam.z; cam.y = sy - (sy - cam.y) * z / cam.z; cam.z = z; }
    else { cam.x -= e.deltaX; cam.y -= e.deltaY; }
    draw();
  }, { passive: false });
  function editText(e) {
    const [a, b, c, d] = bbox(e);
    Object.assign(ed.style, { left: a * cam.z + cam.x + "px", top: b * cam.z + cam.y + "px", width: Math.max(160, (c - a) * cam.z + 20) + "px", height: Math.max(60, (d - b) * cam.z + 20) + "px",
      background: e.kind === "note" ? e.color : "var(--surface)", color: e.kind === "note" ? "#222" : e.color, fontSize: (e.kind === "note" ? 17 : e.size || 22) * cam.z + "px" });
    ed.value = e.text || ""; ed.dataset.id = e.id; ed.hidden = false; setTimeout(() => ed.focus());
  }
  function commitEdit() {
    if (ed.hidden) return; ed.hidden = true; const e = els.get(ed.dataset.id); if (!e) return;
    if (!ed.value.trim() && e.kind === "text") { send({ type: "del", ids: [e.id] }); return; }
    if (ed.value !== e.text) { send({ type: "update", el: { ...e, text: ed.value } }); }
  }
  ed.addEventListener("blur", commitEdit);
  ed.addEventListener("keydown", e => { if (e.key === "Escape") ed.blur(); });
  cv.addEventListener("dblclick", e => { const [wx, wy] = toWorld(...local(e)); const h = hit(wx, wy); if (h && (h.kind === "text" || h.kind === "note")) editText(h); });
  cv.addEventListener("pointerdown", e => {
    if (!board) return;
    commitEdit();
    const [sx, sy] = local(e), [wx, wy] = toWorld(sx, sy);
    cv.setPointerCapture(e.pointerId);
    let mv, up2 = null;
    if (tool === "hand" || space || e.button === 1) {
      const cx = cam.x, cy = cam.y; mv = m => { const [qx, qy] = local(m); cam.x = cx + qx - sx; cam.y = cy + qy - sy; draw(); };
    } else if (tool === "select") {
      const h = hit(wx, wy); sel = h ? h.id : null; draw(); if (!h) return;
      const orig = JSON.parse(JSON.stringify(h)); let moved = false;
      mv = m => { const [qx, qy] = toWorld(...local(m)), dx = qx - wx, dy = qy - wy; moved = true; const n = JSON.parse(JSON.stringify(orig));
        if (n.pts) n.pts = n.pts.map(([a, b]) => [a + dx, b + dy]); else { n.x += dx; n.y += dy; if (n.x2 != null) { n.x2 += dx; n.y2 += dy; } }
        els.set(n.id, n); draw(); };
      up2 = () => { if (moved) send({ type: "update", el: els.get(orig.id) }); };
    } else if (tool === "eraser") {
      const kill = (qx, qy) => { const h = hit(qx, qy); if (h) send({ type: "del", ids: [h.id] }); };
      kill(wx, wy); mv = m => kill(...toWorld(...local(m)));
    } else if (tool === "text") {
      const el = { id: uid(), kind: "text", x: wx, y: wy, text: "", color, size: 14 + width() * 4 }; apply({ type: "add", el }); queue.push({ type: "add", el }); editText(el); return;
    } else if (tool === "note") {
      const el = { id: uid(), kind: "note", x: wx - 100, y: wy - 75, w2: 200, h2: 150, text: "", color: NOTE[Math.floor(Math.random() * NOTE.length)] }; send({ type: "add", el }); editText(el); return;
    } else {
      draft = tool === "pen" || tool === "hl" ? { id: uid(), kind: tool, pts: [[wx, wy]], color, w: width() } : { id: uid(), kind: tool, x: wx, y: wy, x2: wx, y2: wy, color, w: width() };
      mv = m => { const [qx, qy] = toWorld(...local(m)); if (draft.pts) { const l = draft.pts[draft.pts.length - 1]; if (Math.hypot(qx - l[0], qy - l[1]) * cam.z > 1.5) draft.pts.push([Math.round(qx * 10) / 10, Math.round(qy * 10) / 10]); } else { draft.x2 = qx; draft.y2 = qy; } draw(); };
      up2 = () => { const ok = draft.pts ? true : Math.hypot(draft.x2 - draft.x, draft.y2 - draft.y) > 3; if (ok) { mine.push(draft.id); send({ type: "add", el: draft }); } draft = null; draw(); };
    }
    const up = () => { cv.removeEventListener("pointermove", mv); cv.removeEventListener("pointerup", up); if (up2) up2(); };
    cv.addEventListener("pointermove", mv); cv.addEventListener("pointerup", up);
  });
  function setTool(t) { commitEdit(); tool = t; root.querySelectorAll(".wb-bar .sa-t").forEach(b => b.classList.toggle("on", b.dataset.t === t)); cv.style.cursor = t === "hand" ? "grab" : t === "select" ? "default" : t === "text" ? "text" : "crosshair"; if (t !== "select") { sel = null; draw(); } }
  $(".wb-bar .sa-tools").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (b) setTool(b.dataset.t); });
  $(".wb-bar .sa-colors").addEventListener("click", e => { const b = e.target.closest("[data-c]"); if (!b) return; color = b.dataset.c; root.querySelectorAll(".wb-bar .sa-col").forEach(x => x.classList.toggle("on", x === b));
    if (sel && els.has(sel) && els.get(sel).kind !== "note") send({ type: "update", el: { ...els.get(sel), color } }); });
  document.addEventListener("keydown", e => {
    if (!board || e.target.matches("input,textarea,select")) return;
    if (e.code === "Space") { space = true; cv.style.cursor = "grab"; e.preventDefault(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); const id = mine.pop(); if (id && els.has(id)) send({ type: "del", ids: [id] }); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && sel) { send({ type: "del", ids: [sel] }); sel = null; return; }
    const k = { v: "select", p: "pen", h: "hl", l: "line", a: "arrow", r: "rect", e: "ellipse", t: "text", n: "note", x: "eraser" }[e.key.toLowerCase()];
    if (k && !e.ctrlKey && !e.metaKey && !e.altKey) setTool(k);
  });
  document.addEventListener("keyup", e => { if (e.code === "Space" && space) { space = false; cv.style.cursor = tool === "hand" ? "grab" : tool === "select" ? "default" : tool === "text" ? "text" : "crosshair"; } });
  document.addEventListener("paste", async e => {
    if (!board || e.target.matches("input,textarea")) return;
    const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith("image/")); if (!f) return;
    e.preventDefault();
    const bm = await createImageBitmap(f), s = Math.min(1, 1600 / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
    c.width = Math.round(bm.width * s); c.height = Math.round(bm.height * s); c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
    const [wx, wy] = toWorld(stage.clientWidth / 2, stage.clientHeight / 2), w = c.width / Math.max(1, cam.z * 1.5), h = c.height / Math.max(1, cam.z * 1.5);
    const el = { id: uid(), kind: "image", x: wx - w / 2, y: wy - h / 2, w2: w, h2: h, src: c.toDataURL("image/jpeg", .85) };
    mine.push(el.id); send({ type: "add", el });
  });
  $(".wb-undo").addEventListener("click", () => { const id = mine.pop(); if (id && els.has(id)) send({ type: "del", ids: [id] }); });
  $(".wb-fit").addEventListener("click", fit);
  $(".wb-clear").addEventListener("click", () => { if (confirm(T("Clear the board for everyone?"))) send({ type: "clear" }); });
  $(".wb-link").addEventListener("click", () => { const u = location.href; (navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => window.Color.toast(T("Link copied"))).catch(() => prompt(T("Link to this board"), u)); });
  function bounds() { let A = Infinity, B = Infinity, C = -Infinity, D = -Infinity; for (const e of els.values()) { const [a, b, c, d] = bbox(e); A = Math.min(A, a); B = Math.min(B, b); C = Math.max(C, c); D = Math.max(D, d); } return [A - 30, B - 30, C + 30, D + 30]; }
  $(".wb-png").addEventListener("click", () => {
    if (!els.size) return; const [A, B, C, D] = bounds(), s = Math.min(2, 6000 / Math.max(C - A, D - B)), c = document.createElement("canvas");
    c.width = (C - A) * s; c.height = (D - B) * s; const x = c.getContext("2d"); x.fillStyle = getComputedStyle(document.body).getPropertyValue("--bg") || "#202020"; x.fillRect(0, 0, c.width, c.height);
    x.setTransform(s, 0, 0, s, -A * s, -B * s); order.forEach(id => paint(x, els.get(id)));
    c.toBlob(b => save(($(".wb-title").value || "whiteboard") + ".png", b), "image/png");
  });
  $(".wb-svg").addEventListener("click", () => {
    if (!els.size) return; const [A, B, C, D] = bounds(), q = s => esc(String(s));
    const parts = order.map(id => els.get(id)).map(e => {
      const st = `stroke="${q(e.color)}" stroke-width="${e.w || 3}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
      switch (e.kind) {
        case "pen": return `<polyline points="${e.pts.map(p => p.join(",")).join(" ")}" ${st}/>`;
        case "hl": return `<polyline points="${e.pts.map(p => p.join(",")).join(" ")}" stroke="${q(e.color)}" stroke-width="${(e.w || 3) * 5}" fill="none" stroke-linecap="round" opacity=".35"/>`;
        case "line": return `<line x1="${e.x}" y1="${e.y}" x2="${e.x2}" y2="${e.y2}" ${st}/>`;
        case "arrow": { const a = Math.atan2(e.y2 - e.y, e.x2 - e.x), h = 8 + e.w * 3; return `<line x1="${e.x}" y1="${e.y}" x2="${e.x2}" y2="${e.y2}" ${st}/><polygon points="${e.x2},${e.y2} ${e.x2 - h * Math.cos(a - .45)},${e.y2 - h * Math.sin(a - .45)} ${e.x2 - h * Math.cos(a + .45)},${e.y2 - h * Math.sin(a + .45)}" fill="${q(e.color)}"/>`; }
        case "rect": return `<rect x="${Math.min(e.x, e.x2)}" y="${Math.min(e.y, e.y2)}" width="${Math.abs(e.x2 - e.x)}" height="${Math.abs(e.y2 - e.y)}" ${st}/>`;
        case "ellipse": return `<ellipse cx="${(e.x + e.x2) / 2}" cy="${(e.y + e.y2) / 2}" rx="${Math.abs(e.x2 - e.x) / 2}" ry="${Math.abs(e.y2 - e.y) / 2}" ${st}/>`;
        case "text": return `<text x="${e.x}" y="${e.y}" fill="${q(e.color)}" font-family="Inter, sans-serif" font-size="${e.size || 22}">${(e.text || "").split("\n").map((l, i) => `<tspan x="${e.x}" dy="${i ? (e.size || 22) * 1.25 : (e.size || 22)}">${q(l)}</tspan>`).join("")}</text>`;
        case "note": return `<rect x="${e.x}" y="${e.y}" width="${e.w2}" height="${e.h2}" fill="${q(e.color)}"/><foreignObject x="${e.x + 12}" y="${e.y + 10}" width="${e.w2 - 24}" height="${e.h2 - 20}"><div xmlns="http://www.w3.org/1999/xhtml" style="font:17px Inter,sans-serif;color:#222;white-space:pre-wrap">${q(e.text || "")}</div></foreignObject>`;
        case "image": return `<image href="${e.src}" x="${e.x}" y="${e.y}" width="${e.w2}" height="${e.h2}"/>`;
      }
      return "";
    }).join("\n");
    save(($(".wb-title").value || "whiteboard") + ".svg", new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${A} ${B} ${C - A} ${D - B}" width="${C - A}" height="${D - B}">\n${parts}\n</svg>`], { type: "image/svg+xml" }));
  });
  window.addEventListener("resize", () => { if (board) resize(); });
  window.addEventListener("beforeunload", flush);
  const want = new URLSearchParams(location.search).get("b");
  boards().then(() => { if (want) open(want).catch(() => { history.replaceState(null, "", location.pathname); window.Color.toast(T("This board does not exist any more.")); }); });
})();
