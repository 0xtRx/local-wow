// Crop PDF: draw the area to keep on the first page.
(() => {
  const T = window.T || (s => s);
  const LW = window.LW;
  const ws = LW.workspace;
  let box = null; // fractions {x, y, w, h}
  let stage = null;

  LW.onFiles.push(async files => {
    ws.innerHTML = "";
    box = null;
    if (!files.length) return;
    ws.innerHTML = `<div class="loading"><div class="spinner small"></div> ${T("Loading page…")}</div>`;
    try {
      const data = await LW.preview(files[0], 1.0, 1);
      ws.innerHTML = `<p class="hint-line" id="crop-hint"></p>
        <div class="crop-stage"><img alt="Page 1" draggable="false"><div class="crop-shade" hidden></div><div class="crop-box" hidden><span class="crop-handle"></span></div></div>`;
      stage = ws.querySelector(".crop-stage");
      stage.querySelector("img").src = data.pages[0].src;
      bind();
      toggleMode();
    } catch (err) { ws.innerHTML = ""; LW.error(err.message); }
  });

  function toggleMode() {
    if (!stage) return;
    const auto = LW.form.elements.mode.value === "auto";
    stage.classList.toggle("disabled", auto);
    ws.querySelector("#crop-hint").textContent = auto
      ? T("White margins will be trimmed automatically on every selected page.")
      : T("Drag on the page to draw the area you want to keep. It is applied to all selected pages.");
  }
  LW.form.addEventListener("change", toggleMode);

  function bind() {
    const el = stage.querySelector(".crop-box");
    let start = null, moving = null, resizing = false;
    const rel = e => {
      const r = stage.getBoundingClientRect();
      return { x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) };
    };
    stage.addEventListener("pointerdown", e => {
      if (stage.classList.contains("disabled")) return;
      e.preventDefault();
      stage.setPointerCapture(e.pointerId);
      const p = rel(e);
      if (e.target.classList.contains("crop-handle")) { resizing = true; return; }
      if (box && e.target === el) { moving = { dx: p.x - box.x, dy: p.y - box.y }; return; }
      start = p;
      box = { x: p.x, y: p.y, w: 0, h: 0 };
      draw();
    });
    stage.addEventListener("pointermove", e => {
      const p = rel(e);
      if (start) box = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
      else if (moving) { box.x = Math.min(Math.max(p.x - moving.dx, 0), 1 - box.w); box.y = Math.min(Math.max(p.y - moving.dy, 0), 1 - box.h); }
      else if (resizing) { box.w = Math.max(p.x - box.x, 0.02); box.h = Math.max(p.y - box.y, 0.02); }
      else return;
      draw();
    });
    stage.addEventListener("pointerup", () => { start = moving = null; resizing = false; if (box && (box.w < 0.02 || box.h < 0.02)) { box = null; draw(); } });
  }

  function draw() {
    const el = stage.querySelector(".crop-box");
    const shade = stage.querySelector(".crop-shade");
    el.hidden = shade.hidden = !box;
    if (!box) return;
    Object.assign(el.style, { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` });
    shade.style.clipPath = `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${box.x * 100}% ${box.y * 100}%, ${box.x * 100}% ${(box.y + box.h) * 100}%, ${(box.x + box.w) * 100}% ${(box.y + box.h) * 100}%, ${(box.x + box.w) * 100}% ${box.y * 100}%, ${box.x * 100}% ${box.y * 100}%)`;
  }

  LW.beforeSubmit = () => {
    if (LW.form.elements.mode.value === "manual" && !box) throw new Error(T("Draw the area you want to keep on the page first."));
    LW.setPlan(box ? { crop: box } : {});
  };
})();
