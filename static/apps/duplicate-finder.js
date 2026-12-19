// Duplicate File Finder: finds files with the same content in a server folder.
(() => {
  const { T, esc, size, num, post, poll, when, folderPicker } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack"><div class="df-fp"></div>
      <div class="x-row"><label class="x-lbl">${T("Minimum size")}</label><select class="df-min"><option value="1">1 KB</option><option value="100">100 KB</option><option value="1024" selected>1 MB</option><option value="10240">10 MB</option><option value="102400">100 MB</option></select>
        <input type="text" class="df-pat" placeholder="${T("Only files matching, e.g. *.jpg, *.mp4")}">
        <button type="button" class="btn primary df-scan">${T("Find duplicates")}</button><button type="button" class="btn ghost df-cancel" hidden>${T("Cancel")}</button></div>
      <div class="x-progress df-prog" hidden><div class="x-bar"><i style="width:0"></i></div><span class="x-faint"></span></div><p class="sn-err df-err"></p></div>
    <div class="card-panel x-stack df-out" hidden><div class="x-stats df-stats"></div>
      <div class="x-row"><span class="x-muted" style="flex:1">${T("Ticked files will be removed. In each group, one file stays.")}</span>
        <button type="button" class="btn ghost small" data-keep="old">${T("Keep the oldest")}</button><button type="button" class="btn ghost small" data-keep="new">${T("Keep the newest")}</button>
        <button type="button" class="btn ghost small" data-keep="short">${T("Keep the shortest path")}</button></div>
      <div class="df-groups"></div>
      <div class="x-row"><select class="df-mode"><option value="trash">${T("Move to .localwow-trash")}</option><option value="delete">${T("Delete for good")}</option></select>
        <span class="x-faint df-sel" style="flex:1"></span><button type="button" class="btn primary df-remove">${T("Remove ticked files")}</button></div></div></div>`;
  const $ = s => root.querySelector(s);
  let picker, res = null, job = null;
  folderPicker($(".df-fp")).then(p => { picker = p; if (!p) $(".df-scan").disabled = true; });
  function render() {
    const g = res.groups;
    $(".df-stats").innerHTML = [[num(res.scanned), T("files checked")], [num(g.length), T("groups of duplicates")], [size(res.wasted), T("could be freed")]].map(([b, s]) => `<div class="x-stat"><b>${b}</b><span>${s}</span></div>`).join("");
    $(".df-groups").innerHTML = g.length ? g.slice(0, 500).map((gr, i) => `<div class="df-group"><div class="x-row"><b>${size(gr.size)}</b><span class="x-faint">× ${gr.files.length}</span></div>
      ${gr.files.map((f, j) => `<label class="check df-file"><input type="checkbox" data-g="${i}" data-f="${j}" ${j > 0 ? "checked" : ""}><span class="x-mono">${esc(f.rel)}</span><span class="x-faint">${when(f.mtime)}</span></label>`).join("")}</div>`).join("")
      : `<p class="x-empty">${T("No duplicates found.")}</p>`;
    $(".df-remove").disabled = !res.can_change;
    sel();
  }
  function sel() {
    const boxes = [...root.querySelectorAll("[data-g]:checked")];
    const bytes = boxes.reduce((s, b) => s + res.groups[b.dataset.g].size, 0);
    $(".df-sel").textContent = T("{n} files selected ({s})", { n: boxes.length, s: size(bytes) });
  }
  root.addEventListener("change", e => {
    if (!e.target.dataset.g) return;
    const g = e.target.dataset.g, all = root.querySelectorAll(`[data-g="${g}"]`);
    if ([...all].every(b => b.checked)) { e.target.checked = false; window.Color.toast(T("At least one file of each group stays.")); }
    sel();
  });
  root.addEventListener("click", e => {
    const k = e.target.dataset.keep;
    if (!k || !res) return;
    res.groups.forEach((gr, i) => {
      const idx = gr.files.map((f, j) => j).sort((a, b) => k === "old" ? gr.files[a].mtime - gr.files[b].mtime : k === "new" ? gr.files[b].mtime - gr.files[a].mtime : gr.files[a].rel.length - gr.files[b].rel.length)[0];
      root.querySelectorAll(`[data-g="${i}"]`).forEach(b => { b.checked = +b.dataset.f !== idx; });
    });
    sel();
  });
  $(".df-scan").addEventListener("click", async () => {
    $(".df-err").textContent = ""; $(".df-scan").disabled = true; $(".df-prog").hidden = false; $(".df-cancel").hidden = false;
    try {
      const j = await post("/api/x/duplicate-finder/scan", { path: picker.path, min_kb: $(".df-min").value, pattern: $(".df-pat").value });
      job = j.job;
      res = await poll(`/api/x/duplicate-finder/job/${j.job}`, s => { $(".df-prog i").style.width = (s.progress * 100) + "%"; $(".df-prog span").textContent = s.note; });
      $(".df-out").hidden = false; render();
    } catch (e) { $(".df-err").textContent = e.message; }
    finally { $(".df-scan").disabled = false; $(".df-prog").hidden = true; $(".df-cancel").hidden = true; }
  });
  $(".df-cancel").addEventListener("click", () => job && post(`/api/x/duplicate-finder/job/${job}/cancel`, {}));
  $(".df-remove").addEventListener("click", async () => {
    const boxes = [...root.querySelectorAll("[data-g]:checked")];
    if (!boxes.length) return;
    const mode = $(".df-mode").value;
    if (!confirm(mode === "delete" ? T("Delete {n} files for good?", { n: boxes.length }) : T("Move {n} files to the trash folder?", { n: boxes.length }))) return;
    try {
      const paths = boxes.map(b => res.groups[b.dataset.g].files[b.dataset.f].path);
      const j = await post("/api/x/duplicate-finder/remove", { job: res.job, paths: JSON.stringify(paths), mode });
      window.Color.toast(T("{n} files removed, {s} freed.", { n: j.removed, s: size(j.freed) }));
      const gone = new Set(paths);
      res.groups = res.groups.map(g => ({ ...g, files: g.files.filter(f => !gone.has(f.path)) })).filter(g => g.files.length > 1);
      res.wasted = res.groups.reduce((s, g) => s + g.size * (g.files.length - 1), 0);
      render();
    } catch (e) { $(".df-err").textContent = e.message; }
  });
})();
