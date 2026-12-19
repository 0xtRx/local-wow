// Photo Deduplicator: perceptual hashes in the browser find duplicates and near-duplicates.
(() => {
  const { T, esc, size, num, zip, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="pd-dz"></div>
      <div class="x-row"><button type="button" class="btn ghost small pd-folder">${T("Choose a whole folder")}</button><input type="file" class="pd-dir" webkitdirectory multiple hidden>
        <label class="x-lbl">${T("How similar")}</label><select class="pd-th"><option value="0">${T("Identical only")}</option><option value="4" selected>${T("Very similar (resized, re-saved)")}</option><option value="10">${T("Similar (small edits)")}</option></select></div>
      <div class="x-progress pd-prog" hidden><div class="x-bar"><i style="width:0"></i></div><span class="x-faint"></span></div>
      <p class="hint-line">${T("Everything happens in your browser; the photos are not uploaded. HEIC photos can only be read in Safari.")}</p></div>
    <div class="card-panel x-stack pd-out" hidden><div class="x-stats pd-stats"></div>
      <div class="x-row"><span class="x-muted" style="flex:1">${T("The best copy of each group (largest resolution) is kept. Click a photo to change that.")}</span>
        <button type="button" class="btn ghost pd-csv">${T("List of duplicates (CSV)")}</button><button type="button" class="btn primary pd-zip">${T("Download photos without duplicates (ZIP)")}</button></div>
      <div class="pd-groups"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let items = [], groups = [];
  const pop = x => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; };
  const cv = document.createElement("canvas"); cv.width = 9; cv.height = 8;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  async function hash(file) {
    const bmp = await createImageBitmap(file);
    const w = bmp.width, h = bmp.height;
    // shrink in two steps for a cleaner result
    const mid = new OffscreenCanvas(64, 64); mid.getContext("2d").drawImage(bmp, 0, 0, 64, 64);
    bmp.close();
    ctx.drawImage(mid, 0, 0, 9, 8);
    const d = ctx.getImageData(0, 0, 9, 8).data, g = [];
    for (let i = 0; i < 72; i++) g.push(d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114);
    let a = 0, b = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const bit = g[y * 9 + x] > g[y * 9 + x + 1] ? 1 : 0, i = y * 8 + x; if (i < 32) a |= bit << i; else b |= bit << (i - 32); }
    return { a: a >>> 0, b: b >>> 0, w, h };
  }
  async function take(files) {
    files = files.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(f.name));
    if (!files.length) return;
    $(".pd-prog").hidden = false; items = [];
    let skipped = 0;
    for (let i = 0; i < files.length; i++) {
      try { items.push({ file: files[i], path: files[i].webkitRelativePath || files[i].name, ...(await hash(files[i])) }); } catch { skipped++; }
      if (i % 5 === 0) { $(".pd-prog i").style.width = (i / files.length * 100) + "%"; $(".pd-prog span").textContent = T("Comparing {a} of {b} photos", { a: i + 1, b: files.length }); await new Promise(r => setTimeout(r)); }
    }
    $(".pd-prog").hidden = true;
    group();
    if (skipped) window.Color.toast(T("{n} files could not be read.", { n: skipped }));
  }
  function group() {
    const th = +$(".pd-th").value, n = items.length, parent = items.map((_, i) => i);
    const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (pop(items[i].a ^ items[j].a) + pop(items[i].b ^ items[j].b) <= th) parent[find(j)] = find(i);
    }
    const map = new Map();
    items.forEach((it, i) => { const r = find(i); if (!map.has(r)) map.set(r, []); map.get(r).push(it); });
    groups = [...map.values()].filter(g => g.length > 1).map(g => { g.sort((x, y) => y.w * y.h - x.w * x.h || y.file.size - x.file.size); g.forEach((x, k) => { x.keep = k === 0; }); return g; });
    items.forEach(x => { if (!groups.some(g => g.includes(x))) x.keep = true; });
    render();
  }
  function render() {
    const dupes = groups.reduce((s, g) => s + g.filter(x => !x.keep).length, 0), bytes = groups.reduce((s, g) => s + g.filter(x => !x.keep).reduce((a, x) => a + x.file.size, 0), 0);
    $(".pd-out").hidden = false;
    $(".pd-stats").innerHTML = [[num(items.length), T("photos")], [num(groups.length), T("groups of duplicates")], [num(dupes), T("duplicates")], [size(bytes), T("could be freed")]].map(([b, s]) => `<div class="x-stat"><b>${b}</b><span>${s}</span></div>`).join("");
    $(".pd-groups").innerHTML = groups.length ? groups.slice(0, 300).map((g, gi) => `<div class="pd-group">${g.map((x, xi) => {
      x.url = x.url || URL.createObjectURL(x.file);
      return `<button type="button" class="pd-ph ${x.keep ? "keep" : "drop"}" data-g="${gi}" data-x="${xi}"><img src="${x.url}" loading="lazy" alt=""><span class="pd-tag">${x.keep ? T("keep") : T("duplicate")}</span>
        <span class="pd-cap">${esc(x.path)}<br>${x.w}×${x.h} · ${size(x.file.size)}</span></button>`; }).join("")}</div>`).join("") : `<p class="x-empty">${T("No duplicates found.")}</p>`;
  }
  root.addEventListener("click", e => {
    const b = e.target.closest(".pd-ph");
    if (!b) return;
    const g = groups[b.dataset.g], x = g[b.dataset.x];
    x.keep = !x.keep;
    if (!g.some(y => y.keep)) x.keep = true;
    render();
  });
  window.ImgKit.dropzone($(".pd-dz"), { multiple: true, accept: "image/*", title: T("Drop photos"), button: T("Choose photos"), onFiles: take });
  $(".pd-folder").addEventListener("click", () => $(".pd-dir").click());
  $(".pd-dir").addEventListener("change", e => take([...e.target.files]));
  $(".pd-th").addEventListener("change", () => items.length && group());
  $(".pd-csv").addEventListener("click", () => {
    const rows = [["group", "file", "width", "height", "bytes", "action"]];
    groups.forEach((g, i) => g.forEach(x => rows.push([i + 1, x.path, x.w, x.h, x.file.size, x.keep ? "keep" : "duplicate"])));
    save("duplicates.csv", new Blob(["\ufeff" + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n")], { type: "text/csv" }));
  });
  $(".pd-zip").addEventListener("click", async () => {
    const keep = items.filter(x => x.keep), used = new Set();
    const entries = keep.map(x => { let n = x.path, k = 2; while (used.has(n.toLowerCase())) n = x.path.replace(/(\.[^.]+)?$/, ` (${k++})$1`); used.add(n.toLowerCase()); return { name: n, data: x.file }; });
    save("photos-without-duplicates.zip", await zip(entries));
  });
})();
