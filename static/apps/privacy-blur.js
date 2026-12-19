// Blur faces and license plates: the server suggests boxes, the browser edits them and does the blurring.
(() => {
  const { T, esc, upload, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="pb-dz"></div><p class="sn-err pb-err"></p>
    <div class="pb-ed x-stack" hidden>
      <div class="card-panel x-stack">
        <div class="x-row pb-tools">
          <label>${T("Effect")} <select class="pb-fx"><option value="blur">${T("Blur")}</option><option value="pixel">${T("Pixelate")}</option><option value="black">${T("Black bar")}</option><option value="emoji">${T("Emoji")}</option></select></label>
          <label class="pb-emo-l" hidden>${T("Emoji")} <select class="pb-emo">${["🙂", "😎", "🤖", "⭐", "❤️", "🐱", "🎃"].map(e => `<option>${e}</option>`).join("")}</select></label>
          <label>${T("Shape")} <select class="pb-shape"><option value="ellipse">${T("Oval")}</option><option value="rect">${T("Rectangle")}</option></select></label>
          <label style="min-width:160px">${T("Strength")} <input type="range" class="pb-str" min="1" max="10" value="6"></label>
          <label class="x-check"><input type="checkbox" class="pb-show" checked> ${T("Show boxes")}</label>
        </div>
        <div class="pb-stage"><canvas class="pb-c"></canvas><div class="pb-boxes"></div></div>
        <p class="x-faint pb-info"></p>
        <div class="x-row">
          <label>${T("Find")} <select class="pb-what"><option value="both">${T("Faces and license plates")}</option><option value="faces">${T("Only faces")}</option><option value="plates">${T("Only license plates")}</option></select></label>
          <label>${T("Sensitivity")} <select class="pb-sens"><option value="low">${T("Low (fewer mistakes)")}</option><option value="normal" selected>${T("Normal")}</option><option value="high">${T("High (finds more)")}</option></select></label>
          <button type="button" class="btn ghost pb-detect">${T("Detect again")}</button>
          <button type="button" class="btn ghost pb-clear">${T("Remove all boxes")}</button>
        </div>
        <div class="x-row">
          <select class="pb-fmt" style="width:auto"><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select>
          <button type="button" class="btn primary pb-save">⬇ ${T("Download photo")}</button>
          <button type="button" class="btn ghost pb-new">${T("Other picture")}</button>
        </div>
      </div>
    </div></div>`;
  const $ = s => root.querySelector(s);
  const cv = $(".pb-c"), stage = $(".pb-stage"), layer = $(".pb-boxes");
  const HAS_FILTER = (() => { const c = document.createElement("canvas").getContext("2d"); c.filter = "blur(2px)"; return c.filter === "blur(2px)"; })();
  let img = null, file = null, boxes = [], scale = 1, fname = "photo";

  function apply(ctx, src, b, k) {
    const fx = $(".pb-fx").value, ell = $(".pb-shape").value === "ellipse", st = +$(".pb-str").value;
    ctx.save();
    ctx.beginPath();
    if (ell) ctx.ellipse((b.x + b.w / 2) * k, (b.y + b.h / 2) * k, b.w / 2 * k, b.h / 2 * k, 0, 0, Math.PI * 2); else ctx.rect(b.x * k, b.y * k, b.w * k, b.h * k);
    ctx.clip();
    if (fx === "blur") {
      const r = Math.max(2, Math.min(b.w, b.h) * k * st / 40);
      if (!HAS_FILTER) { // Safari: shrink and enlarge smoothly, which also blurs
        const t = document.createElement("canvas"), q = Math.max(2, Math.round(12 - st));
        t.width = q; t.height = Math.max(2, Math.round(q * b.h / b.w));
        t.getContext("2d").drawImage(src, b.x, b.y, b.w, b.h, 0, 0, t.width, t.height);
        ctx.imageSmoothingQuality = "high"; ctx.drawImage(t, 0, 0, t.width, t.height, b.x * k, b.y * k, b.w * k, b.h * k);
        ctx.restore(); return;
      }
      ctx.filter = `blur(${r}px)`;
      const pad = r * 3;
      ctx.drawImage(src, (b.x * k - pad) / k, (b.y * k - pad) / k, (b.w * k + pad * 2) / k, (b.h * k + pad * 2) / k, b.x * k - pad, b.y * k - pad, b.w * k + pad * 2, b.h * k + pad * 2);
      ctx.filter = "none";
      if (st >= 8) { ctx.fillStyle = "rgba(128,128,128,.25)"; ctx.fill(); }
    } else if (fx === "pixel") {
      const cells = Math.max(3, Math.round(22 - st * 2)), t = document.createElement("canvas");
      t.width = cells; t.height = Math.max(2, Math.round(cells * b.h / b.w));
      t.getContext("2d").drawImage(src, b.x, b.y, b.w, b.h, 0, 0, t.width, t.height);
      ctx.imageSmoothingEnabled = false; ctx.drawImage(t, 0, 0, t.width, t.height, b.x * k, b.y * k, b.w * k, b.h * k); ctx.imageSmoothingEnabled = true;
    } else if (fx === "black") {
      ctx.fillStyle = "#000"; ctx.fill();
    } else {
      ctx.font = `${Math.min(b.w, b.h) * k * 1.05}px "Noto Color Emoji","Segoe UI Emoji","Apple Color Emoji",sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText($(".pb-emo").value, (b.x + b.w / 2) * k, (b.y + b.h / 2) * k + Math.min(b.w, b.h) * k * .06);
    }
    ctx.restore();
  }
  function render() {
    if (!img) return;
    const w = Math.min(stage.clientWidth || 900, 1400);
    scale = Math.min(1, w / img.width, 900 / img.height);
    cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
    const x = cv.getContext("2d"); x.drawImage(img, 0, 0, cv.width, cv.height);
    boxes.forEach(b => apply(x, img, b, scale));
    layer.style.width = cv.width + "px"; layer.style.height = cv.height + "px";
    layer.hidden = !$(".pb-show").checked;
    layer.innerHTML = boxes.map((b, i) => `<div class="pb-box ${b.kind}" data-i="${i}" style="left:${b.x * scale}px;top:${b.y * scale}px;width:${b.w * scale}px;height:${b.h * scale}px"><button type="button" class="pb-x" data-del="${i}" title="${T("Remove")}">×</button><span class="pb-h" data-rs="${i}"></span></div>`).join("");
    const f = boxes.filter(b => b.kind === "face").length, p = boxes.filter(b => b.kind === "plate").length;
    $(".pb-info").textContent = T("{x} faces and {p} license plates marked. Drag on the photo to add a box, drag a box to move it.", { x: f, p });
  }
  async function detect() {
    if (!file) return;
    $(".pb-err").textContent = ""; $(".pb-info").textContent = T("Looking for faces and license plates…");
    const w = $(".pb-what").value;
    try {
      const r = await upload("/api/x/privacy-blur/detect", { file, faces: w !== "plates" ? "1" : "0", plates: w !== "faces" ? "1" : "0", sensitivity: $(".pb-sens").value });
      const k = img.width / r.width;
      boxes = boxes.filter(b => b.kind === "manual").concat(r.regions.map(b => ({ ...b, x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k })));
      render();
      if (!r.regions.length) window.Color.toast(T("Nothing found. Drag on the photo to mark areas by hand."));
    } catch (e) { $(".pb-err").textContent = e.message; render(); }
  }
  function open(f) {
    file = f; fname = f.name.replace(/\.[^.]+$/, "");
    const im = new Image();
    im.onload = () => { img = im; boxes = []; $(".pb-ed").hidden = false; $(".pb-dz").hidden = true; render(); detect(); };
    im.onerror = () => { $(".pb-err").textContent = T("This picture could not be opened."); };
    im.src = URL.createObjectURL(f);
  }
  window.ImgKit.dropzone($(".pb-dz"), { title: T("Drop a photo"), button: T("Choose photo"), onFiles: f => open(f[0]) });
  // drawing, moving and resizing boxes
  stage.addEventListener("pointerdown", e => {
    if (!img || e.target.closest(".pb-x")) return;
    const r = cv.getBoundingClientRect(), px = (e.clientX - r.left) / scale, py = (e.clientY - r.top) / scale;
    const rs = e.target.closest("[data-rs]"), bx = e.target.closest(".pb-box");
    let mode, b, ox, oy;
    if (rs) { mode = "size"; b = boxes[+rs.dataset.rs]; }
    else if (bx) { mode = "move"; b = boxes[+bx.dataset.i]; ox = px - b.x; oy = py - b.y; }
    else { mode = "new"; b = { kind: "manual", x: px, y: py, w: 1, h: 1, sx: px, sy: py }; boxes.push(b); }
    stage.setPointerCapture(e.pointerId);
    const mv = m => {
      const qx = Math.max(0, Math.min(img.width, (m.clientX - r.left) / scale)), qy = Math.max(0, Math.min(img.height, (m.clientY - r.top) / scale));
      if (mode === "move") { b.x = Math.max(0, Math.min(img.width - b.w, qx - ox)); b.y = Math.max(0, Math.min(img.height - b.h, qy - oy)); }
      else if (mode === "size") { b.w = Math.max(8, qx - b.x); b.h = Math.max(8, qy - b.y); }
      else { b.x = Math.min(b.sx, qx); b.y = Math.min(b.sy, qy); b.w = Math.abs(qx - b.sx); b.h = Math.abs(qy - b.sy); }
      render();
    };
    const up = () => {
      stage.removeEventListener("pointermove", mv); stage.removeEventListener("pointerup", up);
      if (mode === "new" && (b.w < 6 || b.h < 6)) boxes.splice(boxes.indexOf(b), 1);
      render();
    };
    stage.addEventListener("pointermove", mv); stage.addEventListener("pointerup", up);
  });
  layer.addEventListener("click", e => { const d = e.target.closest("[data-del]"); if (d) { boxes.splice(+d.dataset.del, 1); render(); } });
  root.addEventListener("change", e => {
    if (e.target.matches(".pb-fx")) $(".pb-emo-l").hidden = e.target.value !== "emoji";
    if (e.target.matches(".pb-fx,.pb-emo,.pb-shape,.pb-show")) render();
  });
  $(".pb-str").addEventListener("input", render);
  $(".pb-detect").addEventListener("click", detect);
  $(".pb-clear").addEventListener("click", () => { boxes = []; render(); });
  $(".pb-new").addEventListener("click", () => { $(".pb-ed").hidden = true; $(".pb-dz").hidden = false; img = null; file = null; });
  window.addEventListener("resize", render);
  $(".pb-save").addEventListener("click", () => {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0); boxes.forEach(b => apply(x, img, b, 1));
    const f = $(".pb-fmt").value;
    c.toBlob(bl => save(`${fname} (blurred).${f}`, bl), { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[f], .93);
  });
  void esc;
})();
