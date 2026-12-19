// Visual PDF editor used by Edit PDF, Annotate PDF, Add Text, eSign PDF and Create PDF.
// Items are kept in PDF points (1/72 inch) relative to the page's top-left corner and
// sent to the server, which draws them into the PDF.
(() => {
  const T = window.T || (s => s);
  const LW = window.LW;
  const ws = LW.workspace;
  const TOOLSETS = {
    "edit-pdf": ["select", "text", "image", "signature", "whiteout", "highlight", "rect", "ellipse", "line", "pen"],
    "annotate-pdf": ["select", "highlight", "pen", "rect", "ellipse", "line", "note", "text"],
    "add-text-pdf": ["select", "text"],
    "esign-pdf": ["select", "signature", "text"],
    "create-pdf": ["select", "text", "image", "rect", "ellipse", "line", "pen"],
  };
  const DEFAULT_TOOL = { "edit-pdf": "text", "annotate-pdf": "highlight", "add-text-pdf": "text", "esign-pdf": "signature", "create-pdf": "text" };
  const LABELS = {
    select: ["Select", "M5 3l14 8-6 2-2 6z"], text: ["Text", "M5 6V4.5h14V6M12 4.5v15M9 19.5h6"],
    image: ["Image", "M3.5 4.5h17v15h-17zM4 18l5-5 4 4 2.5-2.5L20 19"], signature: ["Sign", "M4 18c3-1 4-9 6-9s-1 8 1 8 2-3 3-3 1 2 2 2 2-1 4-1M4 21h16"],
    whiteout: ["Whiteout", "M7 21l-4-4L14 6l6 6-9 9zM21 21H7"], highlight: ["Highlight", "M9 11l-5 5v3h3l5-5M14 6l4 4-6 6-4-4z"],
    rect: ["Box", "M4 5h16v14H4z"], ellipse: ["Circle", "M12 5a8 7 0 1 0 0.01 0z"], line: ["Line", "M5 19L19 5"],
    pen: ["Draw", "M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"], note: ["Note", "M5 4h14v11l-5 5H5zM14 20v-5h5"],
  };
  const FONTS = {
    helv: "Helvetica, Arial, sans-serif", "helv-bold": "Helvetica, Arial, sans-serif",
    times: "'Times New Roman', Times, serif", "times-bold": "'Times New Roman', Times, serif",
    courier: "'Courier New', Courier, monospace", "courier-bold": "'Courier New', Courier, monospace",
  };
  const BOX_TYPES = ["image", "whiteout", "highlight", "rect", "ellipse"];
  const isCreate = LW.slug === "create-pdf";
  const tools = TOOLSETS[LW.slug] || TOOLSETS["edit-pdf"];

  let pages = [];
  let tool = DEFAULT_TOOL[LW.slug] || "select";
  let selected = null; // {page, item}
  const style = { color: "#000000", size: 14, width: 2, font: "helv", highlight: "#ffeb3b" };

  // ---------- setup ----------
  if (isCreate) {
    pages = [blankPage()];
    build();
  }
  LW.onFiles.push(async files => {
    ws.innerHTML = "";
    selected = null;
    if (!files.length) return;
    ws.innerHTML = `<div class="loading"><div class="spinner small"></div> ${T("Loading pages…")}</div>`;
    try {
      const data = await LW.preview(files[0], 1.4, 150);
      pages = data.pages.map(p => ({ w: p.w, h: p.h, img: p.src, items: [] }));
      if (data.count > data.pages.length) LW.error(T("Only the first {a} of {b} pages can be edited here.", { a: data.pages.length, b: data.count }));
      build();
    } catch (err) { ws.innerHTML = ""; LW.error(err.message); }
  });

  function blankPage() { return { w: 595.28, h: 841.89, img: null, items: [] }; }

  function build() {
    ws.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "ed-toolbar";
    bar.innerHTML = `
      <div class="ed-tools">${tools.map(t => `<button type="button" class="ed-tool" data-tool="${t}" title="${T(LABELS[t][0])}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${LABELS[t][1]}"/></svg><span>${T(LABELS[t][0])}</span></button>`).join("")}</div>
      <div class="ed-style">
        <label title="${T("Color")}"><input type="color" id="ed-color" value="${style.color}"></label>
        <label class="ed-size" title="${T("Font size")}"><span>${T("Size")}</span><input type="number" id="ed-size" min="4" max="200" value="${style.size}"></label>
        <label class="ed-width" title="${T("Line width")}"><span>${T("Line")}</span><input type="number" id="ed-width" min="1" max="30" value="${style.width}"></label>
        <select id="ed-font" title="${T("Font")}">
          <option value="helv">${T("Sans")}</option><option value="helv-bold">${T("Sans bold")}</option>
          <option value="times">${T("Serif")}</option><option value="times-bold">${T("Serif bold")}</option>
          <option value="courier">${T("Mono")}</option><option value="courier-bold">${T("Mono bold")}</option>
        </select>
        <button type="button" class="ed-tool danger" id="ed-delete" title="${T("Delete selected (Del)")}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
      </div>`;
    ws.appendChild(bar);
    bar.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => setTool(b.dataset.tool));
    bar.querySelector("#ed-color").oninput = e => { style.color = e.target.value; applyStyle("color", e.target.value); };
    bar.querySelector("#ed-size").oninput = e => { style.size = Number(e.target.value) || 14; applyStyle("size", style.size); };
    bar.querySelector("#ed-width").oninput = e => { style.width = Number(e.target.value) || 2; applyStyle("width", style.width); };
    bar.querySelector("#ed-font").onchange = e => { style.font = e.target.value; applyStyle("font", e.target.value); };
    bar.querySelector("#ed-delete").onclick = deleteSelected;

    const doc = document.createElement("div");
    doc.className = "ed-doc";
    ws.appendChild(doc);
    pages.forEach((p, i) => doc.appendChild(pageEl(p, i)));
    if (isCreate) {
      const row = document.createElement("div");
      row.className = "ed-pagebtns";
      row.innerHTML = `<button type="button" class="btn small ghost" id="ed-add">${T("+ Add page")}</button>
        <button type="button" class="btn small ghost" id="ed-remove">${T("Remove last page")}</button>`;
      ws.appendChild(row);
      row.querySelector("#ed-add").onclick = () => { pages.push(blankPage()); build(); };
      row.querySelector("#ed-remove").onclick = () => { if (pages.length > 1) { pages.pop(); build(); } };
    }
    setTool(tool);
  }

  function pageEl(p, index) {
    const wrap = document.createElement("div");
    wrap.className = "ed-page-wrap";
    wrap.innerHTML = `<div class="ed-page-num">${pages.length > 1 ? T("Page {i} of {n}", { i: index + 1, n: pages.length }) : T("Page {i}", { i: index + 1 })}</div>`;
    const page = document.createElement("div");
    page.className = "ed-page";
    page.style.aspectRatio = `${p.w} / ${p.h}`;
    if (p.img) page.style.backgroundImage = `url(${p.img})`;
    page.innerHTML = `<svg class="ed-svg" viewBox="0 0 ${p.w} ${p.h}" preserveAspectRatio="none"></svg>`;
    wrap.appendChild(page);
    p.el = page;
    p.index = index;
    bindPage(p);
    requestAnimationFrame(() => p.items.forEach(it => renderItem(p, it)));
    return wrap;
  }

  const scaleOf = p => p.el.clientWidth / p.w;
  function pt(p, e) {
    const r = p.el.getBoundingClientRect();
    const s = r.width / p.w;
    return { x: Math.min(Math.max((e.clientX - r.left) / s, 0), p.w), y: Math.min(Math.max((e.clientY - r.top) / s, 0), p.h) };
  }

  function setTool(t) {
    tool = t;
    ws.querySelectorAll("[data-tool]").forEach(b => b.classList.toggle("active", b.dataset.tool === t));
    ws.querySelector(".ed-doc")?.setAttribute("data-tool", t);
    const showSize = ["text", "select", "note"].includes(t);
    ws.querySelector(".ed-size")?.toggleAttribute("hidden", !showSize && !(selected && selected.item.type === "text"));
    ws.querySelector(".ed-width")?.toggleAttribute("hidden", !["rect", "ellipse", "line", "pen", "select"].includes(t));
    ws.querySelector("#ed-font")?.toggleAttribute("hidden", !["text", "select"].includes(t));
    if (t === "signature") openSignature();
    if (t === "image") pickImage();
  }

  // ---------- creating items ----------
  function bindPage(p) {
    p.el.addEventListener("pointerdown", e => {
      if (e.target.closest(".ed-item") || e.target.closest(".ed-svg-item")) return; // handled by the item
      const start = pt(p, e);
      select(null);
      if (tool === "text") {
        const it = { type: "text", x: start.x, y: start.y - style.size * 0.6, text: "", size: style.size, color: style.color, font: style.font };
        addItem(p, it);
        setTimeout(() => it.el.querySelector(".ed-text").focus(), 0);
        return;
      }
      if (tool === "note") {
        const it = { type: "note", x: start.x, y: start.y, text: "", color: "#ffcc00" };
        addItem(p, it);
        setTimeout(() => it.el.querySelector(".ed-text").focus(), 0);
        return;
      }
      if (["whiteout", "highlight", "rect", "ellipse", "line", "pen"].includes(tool)) {
        e.preventDefault();
        p.el.setPointerCapture(e.pointerId);
        const it = tool === "pen"
          ? { type: "path", points: [[start.x, start.y]], color: style.color, width: style.width }
          : { type: tool, x: start.x, y: start.y, w: 0, h: 0, color: tool === "highlight" ? style.highlight : tool === "whiteout" ? "#ffffff" : style.color, width: style.width };
        addItem(p, it, false);
        const move = ev => {
          const q = pt(p, ev);
          if (it.type === "path") it.points.push([q.x, q.y]);
          else if (it.type === "line") { it.w = q.x - it.x; it.h = q.y - it.y; }
          else { it.w = q.x - start.x; it.h = q.y - start.y; }
          renderItem(p, it);
        };
        const up = () => {
          p.el.removeEventListener("pointermove", move);
          p.el.removeEventListener("pointerup", up);
          if (it.type !== "path" && it.type !== "line") normalize(it);
          const tiny = it.type === "path" ? it.points.length < 2 : Math.hypot(it.w, it.h) < 4;
          if (tiny) removeItem(p, it); else { renderItem(p, it); select({ page: p, item: it }); }
        };
        p.el.addEventListener("pointermove", move);
        p.el.addEventListener("pointerup", up);
      }
    });
  }

  function normalize(it) {
    if (it.w < 0) { it.x += it.w; it.w = -it.w; }
    if (it.h < 0) { it.y += it.h; it.h = -it.h; }
  }

  function addItem(p, it, sel = true) {
    p.items.push(it);
    renderItem(p, it);
    if (sel) select({ page: p, item: it });
  }

  function removeItem(p, it) {
    p.items = p.items.filter(x => x !== it);
    it.el?.remove();
    if (selected && selected.item === it) selected = null;
  }

  function deleteSelected() { if (selected) { removeItem(selected.page, selected.item); select(null); } }

  // ---------- rendering ----------
  function renderItem(p, it) {
    const s = scaleOf(p);
    if (!s) return;
    if (it.type === "path" || it.type === "line") return renderSvg(p, it);
    let el = it.el;
    if (!el) {
      el = it.el = document.createElement("div");
      el.className = `ed-item ed-${it.type}`;
      if (it.type === "text" || it.type === "note") {
        el.innerHTML = `<span class="ed-grip" title="${T("Drag to move")}">⠿</span><div class="ed-text" contenteditable="true" spellcheck="false"></div>`;
        const tx = el.querySelector(".ed-text");
        tx.innerText = it.text;
        tx.addEventListener("input", () => { it.text = tx.innerText.replace(/\n$/, ""); });
        tx.addEventListener("blur", () => { if (!tx.innerText.trim() && it.type === "text") removeItem(p, it); });
        tx.addEventListener("pointerdown", e => { e.stopPropagation(); select({ page: p, item: it }); });
        if (it.type === "note") tx.dataset.placeholder = T("Comment…"); else tx.dataset.placeholder = T("Type here");
        bindMove(p, it, el.querySelector(".ed-grip"));
      } else {
        if (it.type === "image") el.innerHTML = `<img alt="" draggable="false">`;
        el.insertAdjacentHTML("beforeend", `<span class="ed-resize"></span>`);
        bindMove(p, it, el);
        bindResize(p, it, el.querySelector(".ed-resize"));
      }
      p.el.appendChild(el);
    }
    Object.assign(el.style, { left: `${it.x * s}px`, top: `${it.y * s}px` });
    if (it.type === "text" || it.type === "note") {
      const tx = el.querySelector(".ed-text");
      Object.assign(tx.style, it.type === "text"
        ? { fontSize: `${it.size * s}px`, color: it.color, fontFamily: FONTS[it.font], fontWeight: it.font.endsWith("bold") ? "700" : "400" }
        : { fontSize: `${12 * s}px` });
      return;
    }
    Object.assign(el.style, { width: `${Math.abs(it.w) * s}px`, height: `${Math.abs(it.h) * s}px` });
    if (it.w < 0) el.style.left = `${(it.x + it.w) * s}px`;
    if (it.h < 0) el.style.top = `${(it.y + it.h) * s}px`;
    if (it.type === "image") el.querySelector("img").src = it.src;
    if (it.type === "whiteout") el.style.background = it.color;
    if (it.type === "highlight") el.style.background = it.color;
    if (it.type === "rect" || it.type === "ellipse") el.style.border = `${Math.max(it.width * s, 1)}px solid ${it.color}`;
  }

  function renderSvg(p, it) {
    const svg = p.el.querySelector(".ed-svg");
    let el = it.el;
    if (!el) {
      el = it.el = document.createElementNS("http://www.w3.org/2000/svg", it.type === "path" ? "polyline" : "line");
      el.classList.add("ed-svg-item");
      el.setAttribute("fill", "none");
      el.setAttribute("stroke-linecap", "round");
      el.setAttribute("stroke-linejoin", "round");
      svg.appendChild(el);
      bindMove(p, it, el);
    }
    el.setAttribute("stroke", it.color);
    el.setAttribute("stroke-width", it.width);
    if (it.type === "path") el.setAttribute("points", it.points.map(q => q.join(",")).join(" "));
    else { el.setAttribute("x1", it.x); el.setAttribute("y1", it.y); el.setAttribute("x2", it.x + it.w); el.setAttribute("y2", it.y + it.h); }
  }

  // ---------- selecting, moving, resizing ----------
  function select(sel) {
    if (selected?.item.el) selected.item.el.classList.remove("selected");
    selected = sel;
    if (sel?.item.el) sel.item.el.classList.add("selected");
    if (sel) {
      const it = sel.item;
      if (it.color && !["whiteout", "note", "highlight"].includes(it.type)) ws.querySelector("#ed-color").value = it.color.length === 7 ? it.color : "#000000";
      if (it.size) ws.querySelector("#ed-size").value = it.size;
      if (it.width) ws.querySelector("#ed-width").value = it.width;
      if (it.font) ws.querySelector("#ed-font").value = it.font;
    }
  }

  function applyStyle(key, value) {
    if (!selected) return;
    const it = selected.item;
    if (key === "color" && ["whiteout", "image", "note"].includes(it.type)) return;
    if (key === "size" && it.type !== "text") return;
    if (key === "font" && it.type !== "text") return;
    if (key === "width" && !["rect", "ellipse", "line", "path"].includes(it.type)) return;
    it[key] = value;
    renderItem(selected.page, it);
  }

  function bindMove(p, it, handle) {
    handle.addEventListener("pointerdown", e => {
      if (e.target.classList.contains("ed-resize")) return;
      e.preventDefault();
      e.stopPropagation();
      select({ page: p, item: it });
      const start = pt(p, e);
      const orig = it.type === "path" ? it.points.map(q => [...q]) : { x: it.x, y: it.y };
      handle.setPointerCapture(e.pointerId);
      const move = ev => {
        const q = pt(p, ev);
        const dx = q.x - start.x, dy = q.y - start.y;
        if (it.type === "path") it.points = orig.map(([x, y]) => [x + dx, y + dy]);
        else { it.x = orig.x + dx; it.y = orig.y + dy; }
        renderItem(p, it);
      };
      const up = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }

  function bindResize(p, it, handle) {
    handle.addEventListener("pointerdown", e => {
      e.preventDefault();
      e.stopPropagation();
      select({ page: p, item: it });
      handle.setPointerCapture(e.pointerId);
      const ratio = it.w / it.h;
      const move = ev => {
        const q = pt(p, ev);
        it.w = Math.max(q.x - it.x, 6);
        it.h = it.type === "image" && !ev.shiftKey ? it.w / ratio : Math.max(q.y - it.y, 6);
        renderItem(p, it);
      };
      const up = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }

  document.addEventListener("keydown", e => {
    if (!selected || document.activeElement?.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelected(); }
  });
  window.addEventListener("resize", () => pages.forEach(p => p.items.forEach(it => renderItem(p, it))));

  // ---------- images & signatures ----------
  function visiblePage() {
    const mid = window.innerHeight / 2;
    let best = pages[0], dist = Infinity;
    for (const p of pages) {
      const r = p.el.getBoundingClientRect();
      const d = Math.abs((r.top + r.bottom) / 2 - mid);
      if (d < dist) { dist = d; best = p; }
    }
    return best;
  }

  function placeImage(src, widthPt) {
    const img = new Image();
    img.onload = () => {
      const p = visiblePage();
      const w = Math.min(widthPt, p.w * 0.6);
      const h = w * img.height / img.width;
      addItem(p, { type: "image", src, x: (p.w - w) / 2, y: (p.h - h) / 2, w, h });
      setTool("select");
    };
    img.src = src;
  }

  function pickImage() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif";
    input.onchange = () => {
      const f = input.files[0];
      if (!f) return setTool("select");
      const reader = new FileReader();
      reader.onload = () => placeImage(reader.result, 220);
      reader.readAsDataURL(f);
    };
    input.click();
  }

  function openSignature() {
    const saved = localStorage.getItem("lw-signature");
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.innerHTML = `
      <div class="modal-card">
        <h3>${T("Your signature")}</h3>
        <div class="tabs-row">
          <button type="button" class="tab-btn active" data-tab="draw">${T("Draw")}</button>
          <button type="button" class="tab-btn" data-tab="type">${T("Type it")}</button>
          <button type="button" class="tab-btn" data-tab="upload">${T("Upload")}</button>
          ${saved ? '<button type="button" class="tab-btn" data-tab="saved">${T("Saved")}</button>' : ""}
        </div>
        <div class="sig-pane" data-pane="draw"><canvas class="sig-canvas" width="900" height="300"></canvas>
          <div class="sig-row"><input type="color" class="sig-ink" value="#1a237e"><button type="button" class="btn small ghost sig-clear">${T("Clear")}</button></div></div>
        <div class="sig-pane" data-pane="type" hidden><input type="text" class="sig-name" placeholder="${T("Type your name")}" maxlength="60">
          <div class="sig-fonts"></div></div>
        <div class="sig-pane" data-pane="upload" hidden><input type="file" class="sig-file" accept="image/*">
          <label class="check"><input type="checkbox" class="sig-knockout" checked> ${T("Make white background transparent")}</label></div>
        <div class="sig-pane" data-pane="saved" hidden>${saved ? `<img class="sig-saved" src="${saved}" alt="Saved signature">` : ""}</div>
        <label class="check"><input type="checkbox" class="sig-remember" checked> ${T("Remember on this computer")}</label>
        <div class="actions"><button type="button" class="btn ghost sig-cancel">${T("Cancel")}</button><button type="button" class="btn primary sig-use">${T("Place signature")}</button></div>
      </div>`;
    document.body.appendChild(modal);
    const q = s => modal.querySelector(s);
    let tab = "draw";
    modal.querySelectorAll(".tab-btn").forEach(b => b.onclick = () => {
      tab = b.dataset.tab;
      modal.querySelectorAll(".tab-btn").forEach(x => x.classList.toggle("active", x === b));
      modal.querySelectorAll(".sig-pane").forEach(x => x.hidden = x.dataset.pane !== tab);
    });

    // Draw
    const cv = q(".sig-canvas"), ctx = cv.getContext("2d");
    let drawing = false, drawn = false;
    const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    cv.addEventListener("pointerdown", e => { drawing = true; drawn = true; cv.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pos(e)); });
    cv.addEventListener("pointermove", e => {
      if (!drawing) return;
      ctx.lineWidth = 5; ctx.lineCap = ctx.lineJoin = "round"; ctx.strokeStyle = q(".sig-ink").value;
      ctx.lineTo(...pos(e)); ctx.stroke();
    });
    cv.addEventListener("pointerup", () => drawing = false);
    q(".sig-clear").onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); drawn = false; };

    // Type
    const typeFonts = ["'Segoe Script', 'Brush Script MT', cursive", "'Lucida Handwriting', 'Apple Chancery', cursive", "'Brush Script MT', 'Snell Roundhand', cursive", "Georgia, serif"];
    let typeFont = typeFonts[0];
    const fontsBox = q(".sig-fonts");
    const drawFonts = () => {
      const name = q(".sig-name").value || T("Your Name");
      fontsBox.innerHTML = typeFonts.map((f, i) => `<button type="button" class="sig-font${f === typeFont ? " active" : ""}" data-i="${i}" style="font-family:${f}">${name.replace(/</g, "&lt;")}</button>`).join("");
      fontsBox.querySelectorAll(".sig-font").forEach(b => b.onclick = () => { typeFont = typeFonts[b.dataset.i]; drawFonts(); });
    };
    q(".sig-name").oninput = drawFonts;
    drawFonts();

    const close = () => { modal.remove(); setTool("select"); };
    q(".sig-cancel").onclick = close;
    modal.addEventListener("pointerdown", e => { if (e.target === modal) close(); });

    q(".sig-use").onclick = async () => {
      let src = null;
      try {
        if (tab === "draw") { if (!drawn) throw new Error(T("Draw your signature first.")); src = trimCanvas(cv); }
        if (tab === "type") {
          const name = q(".sig-name").value.trim();
          if (!name) throw new Error(T("Type your name first."));
          const c = document.createElement("canvas"); c.width = 1200; c.height = 300;
          const x = c.getContext("2d"); x.font = `120px ${typeFont}`; x.fillStyle = q(".sig-ink").value; x.textBaseline = "middle";
          x.fillText(name, 30, 150);
          src = trimCanvas(c);
        }
        if (tab === "upload") {
          const f = q(".sig-file").files[0];
          if (!f) throw new Error(T("Choose an image first."));
          src = await loadUpload(f, q(".sig-knockout").checked);
        }
        if (tab === "saved") src = saved;
      } catch (err) { alertInline(modal, err.message); return; }
      if (q(".sig-remember").checked && src) { try { localStorage.setItem("lw-signature", src); } catch (_) {} }
      modal.remove();
      placeImage(src, 160);
    };
  }

  function alertInline(modal, msg) {
    let el = modal.querySelector(".error");
    if (!el) { el = document.createElement("p"); el.className = "error"; modal.querySelector(".modal-card").appendChild(el); }
    el.textContent = msg;
  }

  function trimCanvas(cv) {
    const ctx = cv.getContext("2d");
    const { data, width, height } = ctx.getImageData(0, 0, cv.width, cv.height);
    let x0 = width, y0 = height, x1 = 0, y1 = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 <= x0) return cv.toDataURL();
    const pad = 8, out = document.createElement("canvas");
    out.width = x1 - x0 + pad * 2; out.height = y1 - y0 + pad * 2;
    out.getContext("2d").drawImage(cv, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height);
    return out.toDataURL("image/png");
  }

  function loadUpload(file, knockout) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        const k = Math.min(1, 1200 / img.width);
        c.width = img.width * k; c.height = img.height * k;
        const x = c.getContext("2d");
        x.drawImage(img, 0, 0, c.width, c.height);
        if (knockout) {
          const d = x.getImageData(0, 0, c.width, c.height);
          for (let i = 0; i < d.data.length; i += 4) {
            const v = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3;
            if (v > 225) d.data[i + 3] = 0; else if (v > 180) d.data[i + 3] = Math.round(255 * (225 - v) / 45);
          }
          x.putImageData(d, 0, 0);
        }
        resolve(trimCanvas(c));
        URL.revokeObjectURL(img.src);
      };
      img.onerror = () => reject(new Error(T("Could not read that image.")));
      img.src = URL.createObjectURL(file);
    });
  }

  // ---------- submit ----------
  LW.beforeSubmit = () => {
    if (!pages.length) throw new Error(T("The pages are still loading."));
    const out = pages.map((p, index) => ({
      index,
      items: p.items.filter(it => it.type !== "text" || it.text.trim()).map(it => {
        const { el, ...rest } = it;
        return rest;
      }),
    })).filter(p => p.items.length);
    if (!isCreate && !out.length) throw new Error(T("Add something to a page first."));
    const plan = { pages: out };
    if (isCreate) plan.new = { count: pages.length, w: pages[0].w, h: pages[0].h };
    LW.setPlan(plan);
  };
})();
