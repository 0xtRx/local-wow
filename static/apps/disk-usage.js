// Disk Usage (WizTree style): free space of every disk, a fast folder scan with an expandable
// folder tree, the biggest files, a breakdown by file type and a nested treemap colored by type.
(() => {
  const { T, esc, size, num, when, get, post, poll, folderPicker } = window.LWX;
  const root = document.getElementById("app-root");
  // Fixed order: the 8 biggest file types get a color, everything else is "Other".
  const PALETTE = ["#4f8ff7", "#3fb68b", "#e0a43a", "#d76a8f", "#8f7cf0", "#46b3c8", "#c98b4e", "#7fb447"], OTHER = "#7a7a76";
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel"><h3>${T("Disks")}</h3><div class="du-mounts"><p class="hint-line">${T("Loading…")}</p></div></div>
    <div class="card-panel x-stack"><h3>${T("Scan a folder")}</h3><div class="du-fp"></div>
      <div class="x-row"><button type="button" class="btn primary du-scan">${T("Scan folder")}</button>
        <button type="button" class="btn ghost du-cancel" hidden>${T("Cancel")}</button><span class="x-faint du-note"></span></div>
      <p class="sn-err du-err"></p></div>
    <div class="du-out x-stack" hidden>
      <div class="x-stats du-sum"></div>
      <div class="du-split">
        <div class="card-panel x-stack du-left">
          <div class="x-row"><div class="x-tabs du-tabs"><button type="button" class="tab-btn active" data-tab="tree">${T("Folders")}</button><button type="button" class="tab-btn" data-tab="files">${T("Largest files")}</button></div>
            <input type="search" class="du-q" placeholder="${T("Filter by name")}" hidden style="flex:1"></div>
          <div class="du-tree x-scroll"></div>
          <div class="du-files x-scroll" hidden></div>
          <div class="x-row du-act" hidden><span class="x-faint du-selinfo" style="flex:1"></span>
            <button type="button" class="btn ghost small du-trash">🗑 ${T("Move to trash")}</button><button type="button" class="btn ghost small du-del">${T("Delete for good")}</button></div>
        </div>
        <div class="card-panel x-stack du-right"><h4>${T("File types")}</h4><div class="du-types x-scroll"></div></div>
      </div>
      <div class="card-panel x-stack"><div class="x-row"><div class="du-crumbs" style="flex:1"></div><span class="x-faint du-meta"></span></div>
        <div class="du-mapwrap"><canvas class="du-canvas"></canvas><div class="du-tip" hidden></div></div>
        <p class="x-faint">${T("Click a folder in the treemap to zoom in. Colors show the file type.")}</p></div>
    </div></div>`;
  const $ = s => root.querySelector(s);
  let picker, tree = null, top = [], exts = [], colorOf = {}, zoom = [], open = new Set([""]), canChange = false, sel = new Set(), typeFilter = "", rects = [];

  get("/api/x/disk-usage/mounts").then(j => {
    canChange = j.can_change;
    $(".du-mounts").innerHTML = j.mounts.length ? `<table class="x-table"><tr><th>${T("Mounted at")}</th><th>${T("Device")}</th><th style="width:38%">${T("Used")}</th><th class="num">${T("Free")}</th><th class="num">${T("Size")}</th></tr>
      ${j.mounts.map(m => { const p = m.used / m.total * 100; return `<tr><td class="x-mono"><b>${esc(m.mount)}</b></td><td class="x-faint">${esc(m.device)} · ${esc(m.fs)}</td>
        <td><div class="x-row" style="flex-wrap:nowrap"><div class="x-bar ${p > 92 ? "bad" : p > 80 ? "warn" : ""}" style="flex:1"><i style="width:${p.toFixed(1)}%"></i></div><span class="num">${p.toFixed(0)} %</span></div></td>
        <td class="num">${size(m.free)}</td><td class="num">${size(m.total)}</td></tr>`; }).join("")}</table>` : `<p class="x-empty">${T("No disks found.")}</p>`;
  }).catch(e => { $(".du-mounts").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
  folderPicker($(".du-fp")).then(p => { picker = p; if (!p) $(".du-scan").disabled = true; });

  const extOf = n => { const i = n.lastIndexOf("."); return i > 0 ? n.slice(i).toLowerCase().slice(0, 12) : "(none)"; };
  const colorFor = name => colorOf[extOf(name)] || OTHER;
  const join = (...p) => p.filter(Boolean).join("/");
  const nodeAt = rel => rel ? rel.split("/").reduce((n, name) => n && n.dirs.find(d => d.name === name), tree) : tree;
  const full = rel => join(tree.path.replace(/\/$/, ""), rel);

  // ---------- scanning ----------
  async function fetchTree(p, fresh) {
    const j = await post("/api/x/disk-usage/scan", { path: p, fresh: fresh ? "1" : "" });
    if (!j.job) return j;
    $(".du-cancel").hidden = false; job = j.job;
    try { return await poll(`/api/x/disk-usage/job/${j.job}`, s => { $(".du-note").textContent = T("Scanning…") + " " + (s.note || ""); }); }
    finally { $(".du-cancel").hidden = true; job = null; }
  }
  let job = null;
  async function scan(p) {
    $(".du-err").textContent = ""; $(".du-scan").disabled = true;
    try {
      const r = await fetchTree(p, true);
      tree = r.tree; top = r.top || []; exts = r.exts || []; zoom = []; open = new Set([""]); sel.clear(); typeFilter = "";
      colorOf = {}; exts.slice(0, PALETTE.length).forEach((e, i) => { colorOf[e[0]] = PALETTE[i]; });
      $(".du-note").textContent = T("{n} entries in {s} s.", { n: num(r.entries || 0), s: r.seconds });
      render();
    } catch (e) { $(".du-err").textContent = e.message; $(".du-note").textContent = ""; }
    finally { $(".du-scan").disabled = false; }
  }
  // Folders deeper than the first answer are loaded from the server's scan cache when opened.
  async function ensure(rel) {
    const n = nodeAt(rel);
    if (!n || n.dirs.length || !n.more_dirs) return n;
    const r = await fetchTree(full(rel));
    Object.assign(n, r.tree, { name: n.name });
    return n;
  }

  // ---------- rendering ----------
  function render() {
    $(".du-out").hidden = false;
    $(".du-sum").innerHTML = [[size(tree.size), T("Total")], [num(tree.files), T("Files")], [num(tree.ndirs || 0), T("Folders")], [exts.length, T("File types")]]
      .map(([b, s]) => `<div class="x-stat"><b>${b}</b><span>${s}</span></div>`).join("");
    renderTree(); renderFiles(); renderTypes(); renderMap();
  }
  function children(n) {
    const it = [...n.dirs.map(d => ({ ...d, dir: true })), ...n.big.map(f => ({ ...f }))];
    if (n.rest) it.push({ name: T("{n} smaller files", { n: num(n.rest_n) }), size: n.rest, other: true });
    return it.filter(i => i.size > 0).sort((a, b) => b.size - a.size);
  }
  function renderTree() {
    const rows = [];
    const add = (n, rel, depth, parentSize) => {
      for (const c of children(n).slice(0, 400)) {
        const r = c.dir ? join(rel, c.name) : null, pct = parentSize ? c.size / parentSize * 100 : 100, isOpen = r != null && open.has(r);
        rows.push(`<tr class="${c.other ? "x-faint" : ""}" ${r != null ? `data-rel="${esc(r)}"` : ""}>
          <td>${c.other ? "" : `<input type="checkbox" class="du-chk" data-p="${esc(join(rel, c.name))}" ${sel.has(join(rel, c.name)) ? "checked" : ""} ${canChange ? "" : "hidden"}>`}</td>
          <td style="padding-left:${8 + depth * 18}px" class="du-name">${c.dir ? `<button type="button" class="du-tog" data-tog="${esc(r)}">${isOpen ? "▾" : "▸"}</button>📁 ` : `<i class="du-sw" style="background:${c.other ? OTHER : colorFor(c.name)}"></i>`}${esc(c.name)}</td>
          <td class="num">${size(c.size)}</td><td><div class="x-bar du-pct"><i style="width:${pct.toFixed(1)}%"></i></div><small class="num">${pct.toFixed(1)} %</small></td>
          <td class="num">${c.dir ? num(c.files) : ""}</td><td class="num">${c.dir ? num(c.ndirs || 0) : ""}</td><td class="x-faint">${c.mtime ? when(c.mtime) : ""}</td></tr>`);
        if (isOpen) { const sub = nodeAt(r); if (sub) add(sub, r, depth + 1, c.size); }
      }
    };
    add(tree, "", 0, tree.size);
    $(".du-tree").innerHTML = `<table class="x-table du-table"><tr><th></th><th>${T("Name")}</th><th class="num">${T("Size")}</th><th style="width:22%">${T("Share")}</th><th class="num">${T("Files")}</th><th class="num">${T("Folders")}</th><th>${T("Modified")}</th></tr>${rows.join("")}</table>`;
    updateSel();
  }
  let fileSort = "size", fileDir = -1;
  function renderFiles() {
    const q = $(".du-q").value.toLowerCase();
    const list = top.filter(f => (!q || f.path.toLowerCase().includes(q)) && (!typeFilter || extOf(f.path) === typeFilter))
      .sort((a, b) => (fileSort === "path" ? a.path.localeCompare(b.path) : a[fileSort] - b[fileSort]) * fileDir);
    $(".du-files").innerHTML = `<table class="x-table du-table"><tr><th></th><th data-sort="path" class="du-sort">${T("File")}</th><th data-sort="size" class="du-sort num">${T("Size")}</th><th data-sort="mtime" class="du-sort">${T("Modified")}</th></tr>
      ${list.slice(0, 1000).map(f => `<tr><td><input type="checkbox" class="du-chk" data-p="${esc(f.path)}" ${sel.has(f.path) ? "checked" : ""} ${canChange ? "" : "hidden"}></td>
        <td class="du-name"><i class="du-sw" style="background:${colorFor(f.path)}"></i>${esc(f.path)}</td><td class="num">${size(f.size)}</td><td class="x-faint">${when(f.mtime)}</td></tr>`).join("")
      || `<tr><td colspan="4" class="x-faint">${T("Nothing found.")}</td></tr>`}</table>
      ${typeFilter ? `<p class="x-faint">${T("Only {x} files.", { x: esc(typeFilter) })} <a href="#" class="du-clear-type">${T("Show all")}</a></p>` : ""}`;
  }
  function renderTypes() {
    const total = tree.size || 1, shown = exts.slice(0, 60);
    const other = exts.slice(PALETTE.length).reduce((a, e) => a + e[1], 0);
    $(".du-types").innerHTML = `<div class="du-typebar">${exts.slice(0, PALETTE.length).map(e => `<i style="flex:${e[1]};background:${colorOf[e[0]]}" title="${esc(e[0])}"></i>`).join("")}${other ? `<i style="flex:${other};background:${OTHER}"></i>` : ""}</div>
      <table class="x-table du-table"><tr><th>${T("Type")}</th><th class="num">${T("Size")}</th><th class="num">%</th><th class="num">${T("Files")}</th></tr>
      ${shown.map(e => `<tr class="du-type${typeFilter === e[0] ? " on" : ""}" data-type="${esc(e[0])}"><td><i class="du-sw" style="background:${colorOf[e[0]] || OTHER}"></i>${esc(e[0])}</td>
        <td class="num">${size(e[1])}</td><td class="num">${(e[1] / total * 100).toFixed(1)}</td><td class="num">${num(e[2])}</td></tr>`).join("")}</table>`;
  }

  // Nested treemap on a canvas: folders hold their files, files are colored by type.
  function squarify(items, x, y, w, h) {
    const out = [], total = items.reduce((s, i) => s + i.size, 0);
    if (!total || w <= 0 || h <= 0) return out;
    const scale = w * h / total;
    let rest = items.map(i => ({ item: i, area: i.size * scale })), rx = x, ry = y, rw = w, rh = h;
    const worst = (row, side) => { const s = row.reduce((a, r) => a + r.area, 0); const mx = Math.max(...row.map(r => r.area)), mn = Math.min(...row.map(r => r.area)); return Math.max(side * side * mx / (s * s), s * s / (side * side * mn)); };
    while (rest.length) {
      const side = Math.min(rw, rh);
      let row = [rest[0]], i = 1;
      while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) { row.push(rest[i]); i++; }
      rest = rest.slice(i);
      const s = row.reduce((a, r) => a + r.area, 0);
      if (rw >= rh) { const cw = s / rh; let cy = ry; row.forEach(r => { const ch = r.area / cw; out.push({ ...r, x: rx, y: cy, w: cw, h: ch }); cy += ch; }); rx += cw; rw -= cw; }
      else { const ch = s / rw; let cx = rx; row.forEach(r => { const cw = r.area / ch; out.push({ ...r, x: cx, y: ry, w: cw, h: ch }); cx += cw; }); ry += ch; rh -= ch; }
    }
    return out;
  }
  function renderMap() {
    const rel = zoom.join("/"), n = nodeAt(rel) || tree;
    $(".du-crumbs").innerHTML = [tree.path, ...zoom].map((p, i) => `<button type="button" class="tab-btn${i === zoom.length ? " active" : ""}" data-up="${i}">${esc(p)}</button>`).join(" / ");
    $(".du-meta").textContent = `${size(n.size)} · ${num(n.files)} ${T("files")}`;
    const cv = $(".du-canvas"), W = cv.parentElement.clientWidth || 900, H = Math.round(Math.max(360, Math.min(640, W * 0.55))), dpr = devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + "px";
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, W, H);
    const dark = document.documentElement.dataset.theme !== "light";
    rects = [];
    const fileRect = (c, label, col, info) => {
      const g = ctx.createLinearGradient(c.x, c.y, c.x + c.w, c.y + c.h); // a soft cushion look
      g.addColorStop(0, shade(col, 0.25)); g.addColorStop(1, shade(col, -0.25));
      ctx.fillStyle = g; ctx.fillRect(c.x, c.y, Math.max(0, c.w - 1), Math.max(0, c.h - 1));
      if (c.w > 70 && c.h > 28) { ctx.fillStyle = "rgba(0,0,0,.75)"; ctx.font = "11px system-ui"; clip(label, c, 4, 13); ctx.fillText(size(info.size), c.x + 4, c.y + 26); }
      rects.push({ ...c, info });
    };
    const drawNode = (node, nodeRel, x, y, w, h, depth) => {
      for (const c of squarify(children(node), x, y, w, h)) {
        const it = c.item, r = { x: c.x, y: c.y, w: c.w, h: c.h };
        if (it.dir) {
          const childRel = join(nodeRel, it.name), sub = nodeAt(childRel);
          ctx.fillStyle = dark ? "#2f2f2d" : "#d9dbd3"; ctx.fillRect(r.x, r.y, r.w - 1, r.h - 1);
          rects.push({ ...r, info: { ...it, rel: childRel } });
          const head = r.h > 40 && r.w > 60 ? 16 : 0;
          if (head) { ctx.fillStyle = dark ? "#e6e6e3" : "#202020"; ctx.font = "600 11px system-ui"; clip(`📁 ${it.name} · ${size(it.size)}`, r, 4, 12); }
          if (sub && (sub.dirs.length || sub.big.length) && r.w > 8 && r.h > 8 + head) drawNode(sub, childRel, r.x + 2, r.y + 2 + head, r.w - 4, r.h - 4 - head, depth + 1);
          else if (!head) { ctx.fillStyle = dark ? "#4a4a47" : "#b8bab2"; ctx.fillRect(r.x + 1, r.y + 1, r.w - 3, r.h - 3); }
        } else fileRect(r, it.name, it.other ? OTHER : colorFor(it.name), { ...it, rel: join(nodeRel, it.name), file: !it.other });
      }
    };
    const clip = (text, r, dx, dy) => { ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w - 2, r.h); ctx.clip(); ctx.fillText(text, r.x + dx, r.y + dy); ctx.restore(); };
    drawNode(n, rel, 0, 0, W, H, 0);
  }
  function shade(hex, amt) {
    const v = parseInt(hex.slice(1), 16), f = c => Math.max(0, Math.min(255, Math.round(amt > 0 ? c + (255 - c) * amt : c * (1 + amt))));
    return `rgb(${f(v >> 16)},${f(v >> 8 & 255)},${f(v & 255)})`;
  }
  const hit = e => { const b = e.target.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; for (let i = rects.length - 1; i >= 0; i--) { const r = rects[i]; if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return { r, x, y }; } return null; };
  $(".du-canvas").addEventListener("mousemove", e => {
    const h = hit(e), tip = $(".du-tip");
    if (!h) { tip.hidden = true; return; }
    const i = h.r.info;
    tip.hidden = false; tip.innerHTML = `<b>${esc(i.rel || i.name)}</b><br>${size(i.size)}${i.dir ? ` · ${num(i.files)} ${T("files")}` : ""}${i.mtime ? `<br>${when(i.mtime)}` : ""}`;
    tip.style.left = Math.min(h.x + 14, e.target.clientWidth - 260) + "px"; tip.style.top = (h.y + 14) + "px";
  });
  $(".du-canvas").addEventListener("mouseleave", () => { $(".du-tip").hidden = true; });
  $(".du-canvas").addEventListener("click", async e => {
    const h = hit(e); if (!h) return;
    // zoom into the outermost folder below the current one that contains the click
    const rel = zoom.join("/"), target = h.r.info.dir ? h.r.info.rel : h.r.info.rel.split("/").slice(0, -1).join("/");
    if (!target || target === rel) return;
    const next = target.split("/").slice(0, zoom.length + 1);
    await ensure(next.join("/")); zoom = next; renderMap();
  });

  // ---------- selection, delete ----------
  function updateSel() {
    $(".du-act").hidden = !canChange || !sel.size;
    $(".du-selinfo").textContent = T("{n} selected", { n: sel.size });
  }
  async function remove(mode) {
    const paths = [...sel].map(full);
    if (!confirm(mode === "delete" ? T("Delete {n} items for good? This can't be undone.", { n: paths.length }) : T("Move {n} items to the .localwow-trash folder?", { n: paths.length }))) return;
    try {
      const r = await post("/api/x/disk-usage/remove", { paths: JSON.stringify(paths), mode });
      window.Color.toast(T("{n} removed, {s} freed.", { n: r.removed, s: size(r.freed) }));
      sel.clear(); scan(tree.path);
    } catch (e) { window.Color.toast(e.message); }
  }

  root.addEventListener("click", async e => {
    const tog = e.target.closest("[data-tog]");
    if (tog) { const r = tog.dataset.tog; if (open.has(r)) open.delete(r); else { await ensure(r); open.add(r); } renderTree(); return; }
    const up = e.target.closest("[data-up]"); if (up) { zoom = zoom.slice(0, +up.dataset.up); renderMap(); return; }
    const tab = e.target.closest("[data-tab]");
    if (tab) { root.querySelectorAll("[data-tab]").forEach(b => b.classList.toggle("active", b === tab)); $(".du-tree").hidden = tab.dataset.tab !== "tree"; $(".du-files").hidden = $(".du-q").hidden = tab.dataset.tab !== "files"; return; }
    const ty = e.target.closest("[data-type]");
    if (ty) { typeFilter = typeFilter === ty.dataset.type ? "" : ty.dataset.type; renderTypes(); renderFiles(); root.querySelector('[data-tab="files"]').click(); return; }
    if (e.target.closest(".du-clear-type")) { e.preventDefault(); typeFilter = ""; renderTypes(); renderFiles(); return; }
    const so = e.target.closest("[data-sort]");
    if (so) { fileDir = fileSort === so.dataset.sort ? -fileDir : so.dataset.sort === "path" ? 1 : -1; fileSort = so.dataset.sort; renderFiles(); return; }
    const row = e.target.closest("tr[data-rel]");
    if (row && !e.target.closest("input")) { const r = row.dataset.rel; await ensure(r); zoom = r.split("/"); renderMap(); }
    if (e.target.closest(".du-trash")) remove("trash");
    if (e.target.closest(".du-del")) remove("delete");
  });
  root.addEventListener("change", e => { const c = e.target.closest(".du-chk"); if (c) { c.checked ? sel.add(c.dataset.p) : sel.delete(c.dataset.p); updateSel(); } });
  $(".du-q").addEventListener("input", renderFiles);
  $(".du-scan").addEventListener("click", () => picker && scan(picker.path));
  $(".du-cancel").addEventListener("click", () => job && post(`/api/x/disk-usage/job/${job}/cancel`, {}));
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => tree && renderMap(), 150); });
})();
