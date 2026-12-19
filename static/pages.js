// Page grid for Rearrange, Delete pages and Rotate.
(() => {
  const T = window.T || (s => s);
  const LW = window.LW;
  const mode = { "rearrange-pdf": "order", "delete-pdf-pages": "delete", "rotate-pdf": "rotate" }[LW.slug];
  const ws = LW.workspace;
  let pages = [];   // [{src, rot, deleted, img, w, h}]
  let dragIdx = null;

  const hints = {
    order: T("Drag pages to reorder them."),
    delete: T("Click the pages you want to delete."),
    rotate: T("Click a page to rotate it 90° clockwise."),
  };
  const toolbars = {
    order: [[T("Reverse order"), () => { pages.reverse(); draw(); }], [T("Reset"), reset]],
    delete: [[T("Select odd pages"), () => selectEvery(0)], [T("Select even pages"), () => selectEvery(1)], [T("Clear selection"), () => { pages.forEach(p => p.deleted = false); draw(); }]],
    rotate: [[T("↺ Rotate all left"), () => rotateAll(-90)], [T("↻ Rotate all right"), () => rotateAll(90)], [T("Reset"), () => { pages.forEach(p => p.rot = 0); draw(); }]],
  };
  let original = [];
  function reset() { pages = original.map(p => ({ ...p })); draw(); }
  function selectEvery(offset) { pages.forEach((p, i) => p.deleted = i % 2 === offset); draw(); }
  function rotateAll(d) { pages.forEach(p => p.rot = (p.rot + d + 360) % 360); draw(); }

  LW.onFiles.push(async files => {
    ws.innerHTML = "";
    if (!files.length) return;
    ws.innerHTML = `<div class="loading"><div class="spinner small"></div> ${T("Loading pages…")}</div>`;
    try {
      const data = await LW.preview(files[0], 0.28);
      original = data.pages.map((p, i) => ({ src: i, rot: 0, deleted: false, img: p.src, w: p.w, h: p.h, base: p.rot }));
      if (data.count > data.pages.length) LW.error(T("Showing the first {a} of {b} pages.", { a: data.pages.length, b: data.count }));
      reset();
    } catch (err) { ws.innerHTML = ""; LW.error(err.message); }
  });

  function draw() {
    ws.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "page-toolbar";
    bar.innerHTML = `<span class="hint-line">${hints[mode]}</span>`;
    for (const [label, fn] of toolbars[mode]) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn small ghost"; b.textContent = label; b.onclick = fn;
      bar.appendChild(b);
    }
    ws.appendChild(bar);
    const grid = document.createElement("div");
    grid.className = `page-grid mode-${mode}`;
    pages.forEach((p, i) => {
      const el = document.createElement("div");
      el.className = "thumb" + (p.deleted ? " deleted" : "");
      el.draggable = mode === "order";
      el.innerHTML = `<div class="thumb-img"><img alt="" style="transform: rotate(${p.rot}deg) scale(${p.rot % 180 ? Math.min(p.w, p.h) / Math.max(p.w, p.h) : 1})"></div>
        <span class="thumb-num">${p.src + 1}</span>
        ${mode === "delete" ? '<span class="thumb-badge">✕</span>' : ""}
        ${mode === "rotate" && p.rot ? `<span class="thumb-badge rot">${p.rot}°</span>` : ""}`;
      el.querySelector("img").src = p.img;
      if (mode === "delete") el.onclick = () => { p.deleted = !p.deleted; draw(); };
      if (mode === "rotate") el.onclick = () => { p.rot = (p.rot + 90) % 360; draw(); };
      if (mode === "order") {
        el.addEventListener("dragstart", () => { dragIdx = i; el.classList.add("dragging"); });
        el.addEventListener("dragend", () => el.classList.remove("dragging"));
        el.addEventListener("dragover", e => { e.preventDefault(); el.classList.add("drop-target"); });
        el.addEventListener("dragleave", () => el.classList.remove("drop-target"));
        el.addEventListener("drop", e => {
          e.preventDefault(); e.stopPropagation();
          if (dragIdx === null) return;
          const [moved] = pages.splice(dragIdx, 1);
          pages.splice(i, 0, moved);
          dragIdx = null; draw();
        });
      }
      grid.appendChild(el);
    });
    ws.appendChild(grid);
    const removed = pages.filter(p => p.deleted).length;
    if (mode === "delete") {
      const info = document.createElement("p");
      info.className = "hint-line";
      info.textContent = removed ? T("{n} of {m} pages will be deleted.", { n: removed, m: pages.length }) : T("No pages selected yet.");
      ws.appendChild(info);
    }
  }

  LW.beforeSubmit = () => {
    if (!pages.length) throw new Error(T("The pages are still loading."));
    const keep = pages.filter(p => !p.deleted);
    if (!keep.length) throw new Error(T("You can't delete every page. Keep at least one."));
    if (mode === "delete" && keep.length === pages.length) throw new Error(T("Click the pages you want to delete first."));
    LW.setPlan({ order: keep.map(p => ({ src: p.src, rot: p.rot })) });
  };
})();
