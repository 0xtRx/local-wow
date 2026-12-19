// Layer editor used by "Add Text to Image" and "Add Images to Image".
// Layers live in the base image's pixel space, so the download is always full resolution.
window.LayerEditor = (root, { mode }) => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const FONTS = ["Arial", "Helvetica", "Verdana", "Trebuchet MS", "Georgia", "Times New Roman", "Courier New", "Impact", "Comic Sans MS", "system-ui"];
  root.innerHTML = `
    <div class="ik-start card-panel"></div>
    <div class="ik-grid" hidden>
      <div class="card-panel ik-stage-wrap"><div class="ik-stage le-stage"><canvas class="le-canvas"></canvas></div>
        <p class="hint-line">${T("Drag to move. Use the corner handle to resize and the round handle to rotate.")}</p></div>
      <div class="card-panel ik-side">
        <div class="ik-chips">
          <button type="button" class="btn small ${mode === "text" ? "primary" : "ghost"} le-add-text">+ ${T("Text")}</button>
          <button type="button" class="btn small ${mode === "image" ? "primary" : "ghost"} le-add-img">+ ${T("Image")}</button>
          <input type="file" accept="${K.ACCEPT}" class="le-img-in" multiple hidden>
        </div>
        <h3>${T("Layers")}</h3>
        <ul class="le-list"></ul>
        <div class="le-props"></div>
        <h3>${T("Download")}</h3>
        <div class="ik-save"></div>
        <div class="actions left"><button type="button" class="btn small ghost ik-new">${T("Choose another image")}</button></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const canvas = $(".le-canvas"), ctx = canvas.getContext("2d");
  let base = null, name = "image", layers = [], sel = null, view = 1;

  const pick = K.dropzone($(".ik-start"), {
    title: T("Drop the main image here"),
    onImages([img], [file]) {
      base = img; name = K.baseName(file); layers = []; sel = null;
      $(".ik-start").hidden = true; $(".ik-grid").hidden = false;
      if (mode === "text") addText(); else { layout(); $(".le-img-in").click(); }
    },
  });
  $(".ik-new").addEventListener("click", () => pick.open());

  const W = () => base.naturalWidth, H = () => base.naturalHeight;
  function addText() {
    const size = Math.max(16, Math.round(Math.min(W(), H()) / 9));
    sel = { type: "text", text: T("Your text"), x: W() / 2, y: H() / 2, size, font: "Arial", color: "#ffffff", bold: true, italic: false,
      align: "center", outline: "#000000", outlineW: Math.round(size / 14), shadow: true, bg: false, bgColor: "#000000", opacity: 100, rot: 0 };
    layers.push(sel); layout(); panel();
  }
  $(".le-add-text").addEventListener("click", addText);
  $(".le-add-img").addEventListener("click", () => $(".le-img-in").click());
  $(".le-img-in").addEventListener("change", async e => {
    for (const f of e.target.files) {
      try {
        const img = await K.loadFile(f);
        const w = Math.min(img.naturalWidth, W() * 0.35);
        sel = { type: "image", img, name: K.baseName(f), x: W() / 2 + layers.length * W() * 0.03, y: H() / 2 + layers.length * H() * 0.03, w, opacity: 100, rot: 0 };
        layers.push(sel);
      } catch (err) { window.Color.toast(err.message); }
    }
    e.target.value = "";
    layout(); panel();
  });

  // ---- drawing ----
  function fontOf(l, s) { return `${l.italic ? "italic " : ""}${l.bold ? 700 : 400} ${l.size * s}px "${l.font}", sans-serif`; }
  function measure(l) {
    if (l.type === "image") return { w: l.w, h: l.w * l.img.naturalHeight / l.img.naturalWidth };
    ctx.save(); ctx.font = fontOf(l, 1);
    const lines = String(l.text).split("\n");
    const w = Math.max(1, ...lines.map(t => ctx.measureText(t).width));
    ctx.restore();
    const pad = l.bg ? l.size * 0.35 : 0;
    return { w: w + pad * 2, h: lines.length * l.size * 1.2 + pad * 2, lines, pad, tw: w };
  }
  function drawLayer(c, l, s) {
    const m = measure(l);
    c.save();
    c.translate(l.x * s, l.y * s); c.rotate(l.rot * Math.PI / 180); c.globalAlpha = l.opacity / 100;
    if (l.type === "image") {
      c.drawImage(l.img, -m.w / 2 * s, -m.h / 2 * s, m.w * s, m.h * s);
    } else {
      if (l.bg) { c.fillStyle = l.bgColor; roundRect(c, -m.w / 2 * s, -m.h / 2 * s, m.w * s, m.h * s, l.size * 0.2 * s); c.fill(); }
      c.font = fontOf(l, s); c.textBaseline = "middle"; c.textAlign = l.align; c.lineJoin = "round";
      const ax = { left: -m.tw / 2, center: 0, right: m.tw / 2 }[l.align] * s;
      m.lines.forEach((t, i) => {
        const y = (-m.h / 2 + m.pad + l.size * 1.2 * (i + 0.5)) * s;
        if (l.shadow) Object.assign(c, { shadowColor: "rgba(0,0,0,.55)", shadowBlur: l.size * 0.18 * s, shadowOffsetY: l.size * 0.05 * s });
        if (l.outlineW > 0) { c.strokeStyle = l.outline; c.lineWidth = l.outlineW * 2 * s; c.strokeText(t, ax, y); c.shadowColor = "transparent"; }
        c.fillStyle = l.color; c.fillText(t, ax, y); c.shadowColor = "transparent";
      });
    }
    c.restore();
    return m;
  }
  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
  function render(c, s, ui) {
    c.clearRect(0, 0, W() * s, H() * s);
    c.drawImage(base, 0, 0, W() * s, H() * s);
    layers.forEach(l => drawLayer(c, l, s));
    if (ui && sel) {
      const m = measure(sel);
      c.save(); c.translate(sel.x * s, sel.y * s); c.rotate(sel.rot * Math.PI / 180);
      const hw = m.w / 2 * s + 6, hh = m.h / 2 * s + 6;
      c.setLineDash([6, 4]); c.strokeStyle = "#1abc9c"; c.lineWidth = 1.5; c.strokeRect(-hw, -hh, hw * 2, hh * 2); c.setLineDash([]);
      c.fillStyle = "#1abc9c"; c.fillRect(hw - 7, hh - 7, 14, 14);
      c.beginPath(); c.moveTo(0, -hh); c.lineTo(0, -hh - 22); c.stroke();
      c.beginPath(); c.arc(0, -hh - 28, 7, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  }
  function layout() {
    const wrap = $(".le-stage").getBoundingClientRect();
    const f = K.fit(W(), H(), Math.max(200, wrap.width), Math.max(240, window.innerHeight * 0.72));
    view = f.w / W();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(f.w * dpr); canvas.height = Math.round(f.h * dpr);
    canvas.style.width = f.w + "px"; canvas.style.height = f.h + "px";
    paint();
  }
  function paint() {
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render(ctx, view, true);
    list();
  }
  window.addEventListener("resize", () => base && layout());

  // ---- interaction ----
  function local(l, px, py) {
    const a = -l.rot * Math.PI / 180, dx = px - l.x, dy = py - l.y;
    return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
  }
  function hit(px, py) {
    if (sel) {
      const m = measure(sel), p = local(sel, px, py), pad = 6 / view, r = 12 / view;
      if (Math.hypot(p.x - (m.w / 2 + pad), p.y - (m.h / 2 + pad)) < r) return { l: sel, act: "resize" };
      if (Math.hypot(p.x, p.y + m.h / 2 + pad + 28 / view) < r) return { l: sel, act: "rotate" };
    }
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i], m = measure(l), p = local(l, px, py);
      if (Math.abs(p.x) <= m.w / 2 + 4 / view && Math.abs(p.y) <= m.h / 2 + 4 / view) return { l, act: "move" };
    }
    return null;
  }
  const pt = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / view, y: (e.clientY - r.top) / view }; };
  let act = null, st = null;
  K.drag(canvas, {
    start(e) {
      const p = pt(e), h = hit(p.x, p.y);
      if (!h) { sel = null; paint(); panel(); return false; }
      if (sel !== h.l) { sel = h.l; panel(); }
      act = h.act; st = { ...sel, p, d: Math.hypot(p.x - sel.x, p.y - sel.y) };
      paint();
    },
    move(dx, dy, e) {
      const p = pt(e);
      if (act === "move") { sel.x = st.x + dx / view; sel.y = st.y + dy / view; }
      if (act === "resize") {
        const f = Math.max(0.05, Math.hypot(p.x - sel.x, p.y - sel.y) / Math.max(1, st.d));
        if (sel.type === "text") { sel.size = Math.max(4, Math.round(st.size * f)); sel.outlineW = Math.round(st.outlineW * f); } else sel.w = Math.max(4, st.w * f);
      }
      if (act === "rotate") {
        let a = Math.atan2(p.y - sel.y, p.x - sel.x) * 180 / Math.PI + 90;
        a = ((a + 540) % 360) - 180;
        if (Math.abs(a) < 4) a = 0;
        sel.rot = Math.round(a);
      }
      paint(); syncPanel();
    },
  });
  canvas.addEventListener("pointermove", e => {
    if (e.buttons) return;
    const p = pt(e), h = hit(p.x, p.y);
    canvas.style.cursor = !h ? "default" : h.act === "resize" ? "nwse-resize" : h.act === "rotate" ? "grab" : "move";
  });
  document.addEventListener("keydown", e => {
    if (!sel || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const step = e.shiftKey ? 10 : 1;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv) { e.preventDefault(); sel.x += mv[0]; sel.y += mv[1]; paint(); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(sel); }
  });
  function remove(l) { layers = layers.filter(x => x !== l); if (sel === l) sel = null; paint(); panel(); }

  // ---- side panel ----
  function list() {
    $(".le-list").innerHTML = layers.length ? layers.slice().reverse().map(l => {
      const i = layers.indexOf(l);
      const label = l.type === "text" ? `T · ${K.esc(String(l.text).split("\n")[0].slice(0, 22) || "…")}` : `🖼 · ${K.esc(l.name)}`;
      return `<li class="${l === sel ? "active" : ""}" data-i="${i}"><span>${label}</span>
        <button type="button" data-a="up" title="${T("Move up")}">↑</button><button type="button" data-a="down" title="${T("Move down")}">↓</button>
        <button type="button" data-a="del" title="${T("Delete")}">✕</button></li>`;
    }).join("") : `<li class="empty">${T("No layers yet.")}</li>`;
  }
  $(".le-list").addEventListener("click", e => {
    const li = e.target.closest("li[data-i]");
    if (!li) return;
    const i = +li.dataset.i, l = layers[i], a = e.target.dataset.a;
    if (a === "del") return remove(l);
    if (a === "up" && i < layers.length - 1) [layers[i], layers[i + 1]] = [layers[i + 1], layers[i]];
    if (a === "down" && i > 0) [layers[i], layers[i - 1]] = [layers[i - 1], layers[i]];
    sel = l; paint(); panel();
  });
  const field = (k, label, html) => `<div class="opt" data-f="${k}"><label>${label}</label>${html}</div>`;
  const num = (k, min, max) => `<input type="number" data-k="${k}" min="${min}" ${max ? `max="${max}"` : ""}>`;
  const range = (k, min, max) => `<input type="range" data-k="${k}" min="${min}" max="${max}">`;
  const color = k => `<input type="color" data-k="${k}">`;
  const check = (k, label) => `<label class="check"><input type="checkbox" data-k="${k}"> ${label}</label>`;
  function panel() {
    const p = $(".le-props");
    if (!sel) { p.innerHTML = layers.length ? `<p class="hint-line">${T("Click a layer to edit it.")}</p>` : ""; return; }
    if (sel.type === "text") {
      p.innerHTML = `<h3>${T("Text")}</h3>
        <div class="opt"><textarea data-k="text" rows="2"></textarea></div>
        <div class="ik-fields">
          ${field("font", T("Font"), `<select data-k="font">${FONTS.map(f => `<option style="font-family:'${f}'">${f}</option>`).join("")}</select>`)}
          ${field("size", T("Size (px)"), num("size", 4))}
          ${field("color", T("Color"), color("color"))}
          ${field("align", T("Align"), `<select data-k="align"><option value="left">${T("Left")}</option><option value="center">${T("Center")}</option><option value="right">${T("Right")}</option></select>`)}
          ${field("outline", T("Outline"), color("outline"))}
          ${field("outlineW", T("Outline width"), num("outlineW", 0, 200))}
        </div>
        <div class="ik-checks">${check("bold", T("Bold"))}${check("italic", T("Italic"))}${check("shadow", T("Shadow"))}${check("bg", T("Background box"))}</div>
        <div class="ik-fields">${field("bgColor", T("Box color"), color("bgColor"))}
          ${field("opacity", T("Opacity (%)"), range("opacity", 5, 100))}${field("rot", T("Rotation (°)"), num("rot", -180, 180))}</div>`;
    } else {
      p.innerHTML = `<h3>${T("Image")}</h3><div class="ik-fields">
          ${field("w", T("Width (px)"), num("w", 4))}${field("rot", T("Rotation (°)"), num("rot", -180, 180))}
          ${field("opacity", T("Opacity (%)"), range("opacity", 5, 100))}</div>`;
    }
    p.innerHTML += `<div class="ik-chips"><button type="button" class="btn small ghost le-center">${T("Center")}</button>
      <button type="button" class="btn small ghost le-dup">${T("Duplicate")}</button>
      <button type="button" class="btn small ghost le-del">${T("Delete")}</button></div>`;
    p.querySelectorAll("[data-k]").forEach(el => el.addEventListener("input", () => {
      const k = el.dataset.k;
      sel[k] = el.type === "checkbox" ? el.checked : el.type === "number" || el.type === "range" ? (parseFloat(el.value) || 0) : el.value;
      paint();
    }));
    p.querySelector(".le-center").addEventListener("click", () => { sel.x = W() / 2; sel.y = H() / 2; paint(); });
    p.querySelector(".le-dup").addEventListener("click", () => { sel = { ...sel, x: sel.x + W() * 0.03, y: sel.y + H() * 0.03 }; layers.push(sel); paint(); panel(); });
    p.querySelector(".le-del").addEventListener("click", () => remove(sel));
    syncPanel();
  }
  function syncPanel() {
    if (!sel) return;
    root.querySelectorAll(".le-props [data-k]").forEach(el => {
      if (document.activeElement === el) return;
      const v = sel[el.dataset.k];
      if (el.type === "checkbox") el.checked = !!v; else el.value = typeof v === "number" ? Math.round(v) : v;
    });
    const bg = root.querySelector('.le-props [data-f="bgColor"]');
    if (bg) bg.hidden = !sel.bg;
  }

  K.exportBar($(".ik-save"), () => {
    const c = document.createElement("canvas");
    c.width = W(); c.height = H();
    render(c.getContext("2d"), 1, false);
    return c;
  }, () => `${name}-edited`, { def: "JPG" });
};
