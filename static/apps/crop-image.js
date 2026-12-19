// Crop Image: drag a crop box, pick a ratio, rotate or flip, and download at full resolution.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const RATIOS = [["free", T("Free")], ["1:1", "1:1"], ["4:3", "4:3"], ["3:4", "3:4"], ["16:9", "16:9"], ["9:16", "9:16"], ["3:2", "3:2"], ["2:3", "2:3"]];
  root.innerHTML = `
    <div class="ik-start card-panel"></div>
    <div class="ik-grid" hidden>
      <div class="card-panel ik-stage-wrap"><div class="ik-stage"><canvas class="cr-canvas"></canvas>
        <div class="cr-shade"></div>
        <div class="cr-box" data-h="move">${["nw", "n", "ne", "e", "se", "s", "sw", "w"].map(h => `<i class="cr-h ${h}" data-h="${h}"></i>`).join("")}<span class="cr-size"></span></div></div></div>
      <div class="card-panel ik-side">
        <h3>${T("Aspect ratio")}</h3>
        <div class="ik-chips cr-ratios">${RATIOS.map(([v, l]) => `<button type="button" class="tab-btn" data-r="${v}">${l}</button>`).join("")}</div>
        <h3>${T("Crop area (px)")}</h3>
        <div class="ik-fields">${["x", "y", "w", "h"].map(k => `<div class="opt"><label>${{ x: "X", y: "Y", w: T("Width"), h: T("Height") }[k]}</label><input type="number" min="0" data-k="${k}"></div>`).join("")}</div>
        <h3>${T("Rotate & flip")}</h3>
        <div class="ik-chips">
          <button type="button" class="tab-btn" data-t="left">⟲ 90°</button><button type="button" class="tab-btn" data-t="right">⟳ 90°</button>
          <button type="button" class="tab-btn" data-t="fh">⇋ ${T("Flip horizontal")}</button><button type="button" class="tab-btn" data-t="fv">⇵ ${T("Flip vertical")}</button>
        </div>
        <h3>${T("Download")}</h3>
        <div class="ik-save"></div>
        <div class="actions left"><button type="button" class="btn small ghost ik-new">${T("Choose another image")}</button></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  let src = null, name = "image", rect = null, ratio = null;
  const canvas = $(".cr-canvas"), box = $(".cr-box"), stage = $(".ik-stage");

  const pick = K.dropzone($(".ik-start"), {
    onImages([img], [file]) {
      name = K.baseName(file);
      src = document.createElement("canvas");
      src.width = img.naturalWidth; src.height = img.naturalHeight;
      src.getContext("2d").drawImage(img, 0, 0);
      $(".ik-start").hidden = true; $(".ik-grid").hidden = false;
      setRatio("free");
    },
  });
  $(".ik-new").addEventListener("click", () => pick.open());

  function draw() {
    canvas.width = src.width; canvas.height = src.height;
    canvas.getContext("2d").drawImage(src, 0, 0);
    size();
  }
  function size() {
    const wrap = $(".ik-stage-wrap").getBoundingClientRect();
    const f = K.fit(src.width, src.height, Math.max(200, wrap.width - 40), Math.max(240, window.innerHeight * 0.72));
    canvas.style.width = f.w + "px"; canvas.style.height = f.h + "px";
  }
  const scale = () => canvas.getBoundingClientRect().width / src.width;
  function show() {
    const k = scale();
    Object.assign(box.style, { left: rect.x * k + "px", top: rect.y * k + "px", width: rect.w * k + "px", height: rect.h * k + "px" });
    $(".cr-size").textContent = `${Math.round(rect.w)} × ${Math.round(rect.h)}`;
    root.querySelectorAll(".ik-fields input").forEach(i => { if (document.activeElement !== i) i.value = Math.round(rect[i.dataset.k]); });
  }
  function setRatio(r) {
    ratio = r === "free" ? null : (([a, b]) => a / b)(r.split(":").map(Number));
    root.querySelectorAll(".cr-ratios .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.r === r));
    const W = src.width, H = src.height;
    let w = W * 0.8, h = H * 0.8;
    if (ratio) { if (w / h > ratio) w = h * ratio; else h = w / ratio; }
    if (r === "free") { w = W; h = H; }
    rect = { x: (W - w) / 2, y: (H - h) / 2, w, h };
    draw(); requestAnimationFrame(show);
  }
  root.querySelectorAll(".cr-ratios .tab-btn").forEach(b => b.addEventListener("click", () => setRatio(b.dataset.r)));

  function clampRect(r) {
    const W = src.width, H = src.height;
    r.w = Math.max(8, Math.min(r.w, W)); r.h = Math.max(8, Math.min(r.h, H));
    if (ratio) { if (r.w / r.h > ratio) r.w = r.h * ratio; else r.h = r.w / ratio; }
    r.x = Math.min(Math.max(0, r.x), W - r.w); r.y = Math.min(Math.max(0, r.y), H - r.h);
    return r;
  }
  let start = null, handle = null;
  K.drag(stage, {
    start(e) { handle = e.target.dataset.h; if (!handle) return false; start = { ...rect }; },
    move(dx, dy) {
      const k = scale(); dx /= k; dy /= k;
      const W = src.width, H = src.height;
      let { x, y, w, h } = start;
      if (handle === "move") { rect = { ...start, x: Math.min(Math.max(0, x + dx), W - w), y: Math.min(Math.max(0, y + dy), H - h) }; return show(); }
      if (handle.includes("e")) w = Math.min(start.w + dx, W - x);
      if (handle.includes("w")) { const nx = Math.max(0, Math.min(x + dx, x + w - 8)); w = start.w + (x - nx); x = nx; }
      if (handle.includes("s")) h = Math.min(start.h + dy, H - y);
      if (handle.includes("n")) { const ny = Math.max(0, Math.min(y + dy, y + h - 8)); h = start.h + (y - ny); y = ny; }
      w = Math.max(8, w); h = Math.max(8, h);
      if (ratio) {
        if (handle === "n" || handle === "s") { const nw = Math.min(h * ratio, W); x = Math.max(0, Math.min(start.x + (start.w - nw) / 2, W - nw)); w = nw; h = w / ratio; }
        else if (handle === "e" || handle === "w") { const nh = Math.min(w / ratio, H); y = Math.max(0, Math.min(start.y + (start.h - nh) / 2, H - nh)); h = nh; w = h * ratio; }
        else {
          const maxH = handle.includes("n") ? start.y + start.h : H - start.y;
          const maxW = handle.includes("w") ? start.x + start.w : W - start.x;
          w = Math.min(w, maxW, maxH * ratio); h = w / ratio;
          if (handle.includes("w")) x = start.x + start.w - w;
          if (handle.includes("n")) y = start.y + start.h - h;
        }
      }
      rect = { x, y, w, h };
      show();
    },
  });
  root.querySelectorAll(".ik-fields input").forEach(i => i.addEventListener("input", () => {
    const v = parseFloat(i.value);
    if (Number.isNaN(v)) return;
    rect[i.dataset.k] = v;
    if (ratio && i.dataset.k === "w") rect.h = v / ratio;
    if (ratio && i.dataset.k === "h") rect.w = v * ratio;
    clampRect(rect); show();
  }));

  root.querySelectorAll("[data-t]").forEach(b => b.addEventListener("click", () => {
    const t = b.dataset.t, rot = t === "left" || t === "right";
    const c = document.createElement("canvas");
    c.width = rot ? src.height : src.width; c.height = rot ? src.width : src.height;
    const x = c.getContext("2d");
    x.translate(c.width / 2, c.height / 2);
    if (t === "left") x.rotate(-Math.PI / 2);
    if (t === "right") x.rotate(Math.PI / 2);
    if (t === "fh") x.scale(-1, 1);
    if (t === "fv") x.scale(1, -1);
    x.drawImage(src, -src.width / 2, -src.height / 2);
    src = c;
    const active = root.querySelector(".cr-ratios .active");
    setRatio(active ? active.dataset.r : "free");
  }));
  window.addEventListener("resize", () => { if (src) { size(); show(); } });

  K.exportBar($(".ik-save"), () => {
    const c = document.createElement("canvas");
    c.width = Math.round(rect.w); c.height = Math.round(rect.h);
    c.getContext("2d").drawImage(src, Math.round(rect.x), Math.round(rect.y), c.width, c.height, 0, 0, c.width, c.height);
    return c;
  }, () => `${name}-cropped`);
})();
