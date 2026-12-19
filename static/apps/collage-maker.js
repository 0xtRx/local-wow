// Collage Maker: pick a layout, fill the cells with photos, pan/zoom each photo and download.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const g = (cols, rows) => Array.from({ length: cols * rows }, (_, i) => [(i % cols) / cols, Math.floor(i / cols) / rows, 1 / cols, 1 / rows]);
  const LAYOUTS = [
    g(2, 1), g(1, 2), [[0, 0, .5, 1], [.5, 0, .5, .5], [.5, .5, .5, .5]], g(3, 1), [[0, 0, 1, .5], [0, .5, .5, .5], [.5, .5, .5, .5]],
    g(2, 2), [[0, 0, 1, .6], [0, .6, 1 / 3, .4], [1 / 3, .6, 1 / 3, .4], [2 / 3, .6, 1 / 3, .4]], [[0, 0, .6, 1], [.6, 0, .4, 1 / 3], [.6, 1 / 3, .4, 1 / 3], [.6, 2 / 3, .4, 1 / 3]],
    [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, 1 / 3, .5], [1 / 3, .5, 1 / 3, .5], [2 / 3, .5, 1 / 3, .5]], g(3, 2), g(2, 3), g(3, 3),
  ];
  const RATIOS = [["1:1", 1], ["4:3", 4 / 3], ["3:4", 3 / 4], ["16:9", 16 / 9], ["9:16", 9 / 16], ["3:2", 3 / 2]];
  const st = { layout: 5, ratio: 1, size: 2000, gap: 12, radius: 0, bg: "#ffffff", cells: [] };
  let selected = -1, view = 1;
  root.innerHTML = `
    <div class="ik-grid">
      <div class="card-panel ik-stage-wrap"><div class="ik-stage cm-stage"><canvas class="cm-canvas"></canvas></div>
        <p class="hint-line">${T("Click a cell to add a photo. Drag to move the photo, scroll to zoom.")}</p>
        <input type="file" accept="${K.ACCEPT}" class="cm-in" multiple hidden></div>
      <div class="card-panel ik-side">
        <button type="button" class="btn primary cm-add">+ ${T("Add photos")}</button>
        <h3>${T("Layout")}</h3>
        <div class="cm-layouts">${LAYOUTS.map((L, i) => `<button type="button" class="cm-lay" data-i="${i}" title="${L.length}">
          <svg viewBox="0 0 40 40">${L.map(([x, y, w, h]) => `<rect x="${x * 40 + 1.5}" y="${y * 40 + 1.5}" width="${w * 40 - 3}" height="${h * 40 - 3}" rx="2"/>`).join("")}</svg></button>`).join("")}</div>
        <h3>${T("Format")}</h3>
        <div class="ik-chips cm-ratios">${RATIOS.map(([l, v]) => `<button type="button" class="tab-btn" data-r="${v}">${l}</button>`).join("")}</div>
        <div class="ik-fields">
          <div class="opt"><label>${T("Spacing")} <b class="cm-gap-v"></b></label><input type="range" min="0" max="60" class="cm-gap"></div>
          <div class="opt"><label>${T("Corner radius")} <b class="cm-rad-v"></b></label><input type="range" min="0" max="80" class="cm-rad"></div>
          <div class="opt"><label>${T("Background")}</label><input type="color" class="cm-bg"></div>
          <div class="opt"><label>${T("Width (px)")}</label><select class="cm-size"><option>1080</option><option>1600</option><option>2000</option><option>3000</option><option>4000</option></select></div>
        </div>
        <div class="cm-cell" hidden><h3>${T("Selected photo")}</h3>
          <div class="opt"><label>${T("Zoom")}</label><input type="range" min="100" max="400" class="cm-zoom"></div>
          <div class="ik-chips"><button type="button" class="btn small ghost cm-replace">${T("Replace")}</button><button type="button" class="btn small ghost cm-remove">${T("Remove")}</button></div></div>
        <h3>${T("Download")}</h3>
        <div class="ik-save"></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const canvas = $(".cm-canvas"), ctx = canvas.getContext("2d");
  const H = () => Math.round(st.size / st.ratio);
  let target = -1; // cell that the file picker fills

  function rects(W, Hh, s) {
    const gap = st.gap * s;
    return LAYOUTS[st.layout].map(([x, y, w, h]) => {
      const x0 = x * W, y0 = y * Hh, x1 = (x + w) * W, y1 = (y + h) * Hh;
      const l = x0 + (x === 0 ? gap : gap / 2), t = y0 + (y === 0 ? gap : gap / 2);
      const r = x1 - (x + w >= 0.999 ? gap : gap / 2), b = y1 - (y + h >= 0.999 ? gap : gap / 2);
      return { x: l, y: t, w: Math.max(1, r - l), h: Math.max(1, b - t) };
    });
  }
  function render(c, s, ui) {
    const W = st.size * s, Hh = H() * s;
    c.clearRect(0, 0, W, Hh);
    c.fillStyle = st.bg; c.fillRect(0, 0, W, Hh);
    rects(W, Hh, s).forEach((r, i) => {
      const cell = st.cells[i];
      c.save();
      c.beginPath(); c.roundRect ? c.roundRect(r.x, r.y, r.w, r.h, st.radius * s) : c.rect(r.x, r.y, r.w, r.h); c.clip();
      if (cell && cell.img) {
        const iw = cell.img.naturalWidth, ih = cell.img.naturalHeight;
        const k = Math.max(r.w / iw, r.h / ih) * cell.zoom, dw = iw * k, dh = ih * k;
        const ox = (dw - r.w) / 2, oy = (dh - r.h) / 2;
        c.drawImage(cell.img, r.x - ox + cell.px * ox, r.y - oy + cell.py * oy, dw, dh);
      } else if (ui) {
        c.fillStyle = "rgba(127,127,127,.18)"; c.fillRect(r.x, r.y, r.w, r.h);
        c.fillStyle = "rgba(127,127,127,.8)"; c.font = `600 ${Math.max(12, Math.min(r.w, r.h) / 8)}px system-ui, sans-serif`;
        c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("+", r.x + r.w / 2, r.y + r.h / 2);
      }
      c.restore();
      if (ui && i === selected) { c.strokeStyle = "#1abc9c"; c.lineWidth = 3; c.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3); }
    });
  }
  function layout() {
    const wrap = $(".cm-stage").getBoundingClientRect();
    const f = K.fit(st.size, H(), Math.max(200, wrap.width), Math.max(240, window.innerHeight * 0.72));
    view = f.w / st.size;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(f.w * dpr); canvas.height = Math.round(f.h * dpr);
    canvas.style.width = f.w + "px"; canvas.style.height = f.h + "px";
    paint();
  }
  function paint() {
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render(ctx, view, true);
    root.querySelectorAll(".cm-lay").forEach(b => b.classList.toggle("active", +b.dataset.i === st.layout));
    root.querySelectorAll(".cm-ratios .tab-btn").forEach(b => b.classList.toggle("active", Math.abs(b.dataset.r - st.ratio) < 1e-6));
    $(".cm-gap").value = st.gap; $(".cm-gap-v").textContent = st.gap; $(".cm-rad").value = st.radius; $(".cm-rad-v").textContent = st.radius;
    $(".cm-bg").value = st.bg; $(".cm-size").value = st.size;
    const cell = st.cells[selected];
    $(".cm-cell").hidden = !(cell && cell.img);
    if (cell && cell.img) $(".cm-zoom").value = Math.round(cell.zoom * 100);
  }
  window.addEventListener("resize", layout);

  const cellAt = e => {
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    return rects(st.size * view, H() * view, view).findIndex(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  };
  async function fill(files, start) {
    let i = start;
    for (const f of files) {
      const n = LAYOUTS[st.layout].length;
      if (i < 0) { i = [...Array(n).keys()].find(j => !(st.cells[j] && st.cells[j].img)); if (i === undefined) i = n; }
      try {
        const img = await K.loadFile(f);
        if (i >= n) { st.cells.push({ img, zoom: 1, px: 0, py: 0 }); } else st.cells[i] = { img, zoom: 1, px: 0, py: 0 };
        selected = Math.min(i, n - 1);
      } catch (err) { window.Color.toast(err.message); }
      i = -1;
    }
    paint();
  }
  $(".cm-in").addEventListener("change", e => { fill([...e.target.files], target); target = -1; e.target.value = ""; });
  $(".cm-add").addEventListener("click", () => { target = -1; $(".cm-in").multiple = true; $(".cm-in").click(); });
  $(".cm-replace").addEventListener("click", () => { target = selected; $(".cm-in").multiple = false; $(".cm-in").click(); });
  $(".cm-remove").addEventListener("click", () => { st.cells[selected] = null; paint(); });
  let moved = false, start = null;
  K.drag(canvas, {
    start(e) { moved = false; const i = cellAt(e); if (i < 0) return false; selected = i; const c = st.cells[i]; start = c && c.img ? { px: c.px, py: c.py } : null; paint(); },
    move(dx, dy) {
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      const c = st.cells[selected];
      if (!start || !c) return;
      const r = rects(st.size * view, H() * view, view)[selected];
      const k = Math.max(r.w / c.img.naturalWidth, r.h / c.img.naturalHeight) * c.zoom;
      const ox = (c.img.naturalWidth * k - r.w) / 2, oy = (c.img.naturalHeight * k - r.h) / 2;
      c.px = ox ? Math.max(-1, Math.min(1, start.px + dx / ox)) : 0;
      c.py = oy ? Math.max(-1, Math.min(1, start.py + dy / oy)) : 0;
      paint();
    },
    end() { const c = st.cells[selected]; if (!moved && !(c && c.img)) { target = selected; $(".cm-in").multiple = true; $(".cm-in").click(); } },
  });
  canvas.addEventListener("wheel", e => {
    const i = cellAt(e), c = st.cells[i];
    if (!c || !c.img) return;
    e.preventDefault(); selected = i;
    c.zoom = Math.max(1, Math.min(4, c.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
    paint();
  }, { passive: false });
  ["dragover", "drop"].forEach(ev => canvas.addEventListener(ev, e => {
    e.preventDefault();
    if (ev === "drop") fill([...e.dataTransfer.files], cellAt(e));
  }));

  root.querySelectorAll(".cm-lay").forEach(b => b.addEventListener("click", () => { st.layout = +b.dataset.i; selected = -1; paint(); }));
  root.querySelectorAll(".cm-ratios .tab-btn").forEach(b => b.addEventListener("click", () => { st.ratio = +b.dataset.r; layout(); }));
  $(".cm-gap").addEventListener("input", e => { st.gap = +e.target.value; paint(); });
  $(".cm-rad").addEventListener("input", e => { st.radius = +e.target.value; paint(); });
  $(".cm-bg").addEventListener("input", e => { st.bg = e.target.value; paint(); });
  $(".cm-size").addEventListener("change", e => { const k = +e.target.value / st.size; st.size = +e.target.value; st.gap = Math.round(st.gap * k); st.radius = Math.round(st.radius * k); layout(); });
  $(".cm-zoom").addEventListener("input", e => { const c = st.cells[selected]; if (c) { c.zoom = e.target.value / 100; paint(); } });

  K.exportBar($(".ik-save"), () => {
    const c = document.createElement("canvas");
    c.width = st.size; c.height = H();
    render(c.getContext("2d"), 1, false);
    return c;
  }, () => "collage", { def: "JPG" });
  requestAnimationFrame(layout);
})();
