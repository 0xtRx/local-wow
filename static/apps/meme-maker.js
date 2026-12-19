// Meme Maker: outlined Impact-style text on an image. Top/bottom text plus draggable free text boxes.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const FONTS = { impact: 'Impact, "Anton", "Arial Black", "Helvetica Neue", sans-serif', arial: "Arial, Helvetica, sans-serif", comic: '"Comic Sans MS", "Comic Neue", cursive', mono: "ui-monospace, Consolas, monospace" };
  root.innerHTML = `
    <div class="mm2">
      <div class="card-panel mm2-stage"><div class="mm2-drop"></div><canvas class="mm2-cv" hidden></canvas></div>
      <aside class="card-panel mm2-side">
        <div class="opt"><label>${T("Top text")}</label><input type="text" class="mm2-top" value=""></div>
        <div class="opt"><label>${T("Bottom text")}</label><input type="text" class="mm2-bot" value=""></div>
        <div class="mm2-extra"></div>
        <button type="button" class="btn small ghost mm2-add">+ ${T("Add text box")}</button>
        <div class="ik-fields">
          <div class="opt"><label>${T("Font")}</label><select class="mm2-font"><option value="impact">Impact</option><option value="arial">Arial</option><option value="comic">Comic</option><option value="mono">Mono</option></select></div>
          <div class="opt"><label>${T("Size")}</label><input type="range" class="mm2-size" min="4" max="20" value="10"></div>
          <div class="opt"><label>${T("Text color")}</label><input type="color" class="mm2-fill" value="#ffffff"></div>
          <div class="opt"><label>${T("Outline")}</label><input type="color" class="mm2-stroke" value="#000000"></div>
        </div>
        <label class="check"><input type="checkbox" class="mm2-caps" checked> ${T("ALL CAPS")}</label>
        <div class="ik-chips"><button type="button" class="btn primary mm2-png" disabled>${T("Download PNG")}</button><button type="button" class="btn ghost mm2-jpg" disabled>JPG</button><button type="button" class="btn ghost mm2-new" hidden>${T("Other image")}</button></div>
        <p class="hint-line">${T("Drag text on the picture to move it.")}</p>
      </aside>
    </div>`;
  const $ = s => root.querySelector(s);
  const cv = $(".mm2-cv"), ctx = cv.getContext("2d");
  let img = null, name = "meme", boxes = [], drag = null;
  const dz = K.dropzone($(".mm2-drop"), { accept: "image/*", title: T("Drop a picture"), button: T("Choose picture"), onFiles: load });
  async function load(fs) {
    const f = fs[0]; name = f.name.replace(/\.[^.]+$/, "") + "-meme";
    const im = new Image(); im.src = URL.createObjectURL(f); await im.decode(); img = im;
    const s = Math.min(1, 1600 / Math.max(im.width, im.height)); cv.width = Math.round(im.width * s); cv.height = Math.round(im.height * s);
    boxes = [{ k: "top", x: .5, y: .04, base: "top" }, { k: "bot", x: .5, y: .96, base: "bottom" }];
    $(".mm2-drop").hidden = true; cv.hidden = false; $(".mm2-new").hidden = false;
    $(".mm2-png").disabled = $(".mm2-jpg").disabled = false;
    if (!$(".mm2-top").value && !$(".mm2-bot").value) { $(".mm2-top").value = T("When the tool runs locally"); $(".mm2-bot").value = T("and nothing gets uploaded"); }
    draw();
  }
  function text(b) { const v = b.k === "top" ? $(".mm2-top").value : b.k === "bot" ? $(".mm2-bot").value : b.input.value; return $(".mm2-caps").checked ? v.toUpperCase() : v; }
  function wrap(t, max) { const out = []; for (const para of t.split("\n")) { let line = ""; for (const w of para.split(" ")) { const tr = line ? line + " " + w : w; if (ctx.measureText(tr).width > max && line) { out.push(line); line = w; } else line = tr; } out.push(line); } return out; }
  function draw() {
    if (!img) return;
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const fs = cv.width * +$(".mm2-size").value / 100 * .7;
    ctx.font = `bold ${fs}px ${FONTS[$(".mm2-font").value]}`; ctx.textAlign = "center"; ctx.lineJoin = "round";
    ctx.fillStyle = $(".mm2-fill").value; ctx.strokeStyle = $(".mm2-stroke").value; ctx.lineWidth = fs / 7;
    for (const b of boxes) {
      const lines = wrap(text(b), cv.width * .92); const lh = fs * 1.1, h = lines.length * lh;
      let y0 = b.y * cv.height; if (b.base === "top") y0 += fs * .9; else if (b.base === "bottom") y0 -= h - fs * .9 + fs * .25; else y0 -= h / 2 - fs * .8;
      b.rect = { x: b.x * cv.width - cv.width * .46, y: y0 - fs, w: cv.width * .92, h };
      lines.forEach((l, i) => { const y = y0 + i * lh; ctx.strokeText(l, b.x * cv.width, y); ctx.fillText(l, b.x * cv.width, y); });
    }
  }
  function addBox(val = T("Text")) {
    const row = document.createElement("div"); row.className = "opt mm2-row";
    row.innerHTML = `<label>${T("Text box")}</label><div class="dn-row"><input type="text" value="${K.esc(val)}"><button type="button" class="btn small ghost">✕</button></div>`;
    const b = { k: "x", x: .5, y: .5, base: "mid", input: row.querySelector("input") };
    boxes.push(b); $(".mm2-extra").appendChild(row);
    b.input.addEventListener("input", draw);
    row.querySelector("button").addEventListener("click", () => { boxes = boxes.filter(x => x !== b); row.remove(); draw(); });
    draw();
  }
  const pt = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; };
  cv.addEventListener("pointerdown", e => { const p = pt(e); const b = [...boxes].reverse().find(b => b.rect && p.x >= b.rect.x && p.x <= b.rect.x + b.rect.w && p.y >= b.rect.y && p.y <= b.rect.y + b.rect.h + 10); if (!b) return; drag = { b, dx: p.x - b.x * cv.width, dy: p.y - b.y * cv.height }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener("pointermove", e => { const p = pt(e); if (!drag) { cv.style.cursor = boxes.some(b => b.rect && p.x >= b.rect.x && p.x <= b.rect.x + b.rect.w && p.y >= b.rect.y && p.y <= b.rect.y + b.rect.h) ? "move" : ""; return; } drag.b.x = Math.min(1, Math.max(0, (p.x - drag.dx) / cv.width)); drag.b.y = Math.min(1, Math.max(0, (p.y - drag.dy) / cv.height)); draw(); });
  cv.addEventListener("pointerup", () => drag = null);
  root.querySelectorAll(".mm2-side input, .mm2-side select").forEach(x => x.addEventListener("input", draw));
  $(".mm2-add").addEventListener("click", () => addBox());
  $(".mm2-new").addEventListener("click", () => dz.open());
  $(".mm2-png").addEventListener("click", () => cv.toBlob(b => window.Color.download(name + ".png", b), "image/png"));
  $(".mm2-jpg").addEventListener("click", () => cv.toBlob(b => window.Color.download(name + ".jpg", b), "image/jpeg", .92));
})();
