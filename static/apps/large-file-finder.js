// Large file finder.
(() => {
  const { T, esc, post, poll, folderPicker, size, when, get } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="lf-fp"></div><div class="x-fields">
      <label>${T("Bigger than (MB)")}<input type="number" class="lf-min" value="100" min="0" step="10"></label>
      <label>${T("Not changed for")}<select class="lf-old"><option value="0">${T("any age")}</option><option value="30">${T("1 month")}</option><option value="180">${T("6 months")}</option><option value="365">${T("1 year")}</option><option value="1095">${T("3 years")}</option></select></label>
      <label>${T("File types (optional)")}<input type="text" class="lf-ext x-mono" placeholder="mkv mp4 iso zip"></label><label>${T("Name contains")}<input type="text" class="lf-name"></label></div>
      <div class="x-row"><button type="button" class="btn primary lf-go">${T("Search")}</button><span class="x-faint lf-note"></span></div><p class="sn-err lf-err"></p></div>
    <div class="card-panel x-stack lf-out" hidden><div class="x-row"><b class="lf-sum" style="flex:1"></b><button type="button" class="btn ghost small lf-trash" hidden>🗑 ${T("Move to trash")}</button><button type="button" class="btn ghost small lf-del" hidden>${T("Delete for good")}</button></div><div class="lf-list x-scroll"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let fp, res, sel = new Set(), sort = "size", dir = -1, canChange = false;
  folderPicker($(".lf-fp")).then(p => { fp = p; if (!p) $(".lf-go").disabled = true; });
  get("/api/x/disk-usage/mounts").then(j => { canChange = j.can_change; }).catch(() => {});
  function render() {
    const files = [...res.files].sort((a, b) => (sort === "path" ? a.path.localeCompare(b.path) : a[sort] - b[sort]) * dir), max = files.reduce((m, f) => Math.max(m, f.size), 1);
    $(".lf-sum").textContent = T("{n} files, {s} together", { n: res.count.toLocaleString(), s: size(res.total) }) + (sel.size ? " · " + T("{n} selected", { n: sel.size }) : "");
    $(".lf-trash").hidden = $(".lf-del").hidden = !canChange || !sel.size;
    $(".lf-list").innerHTML = `<table class="x-table"><tr><th><input type="checkbox" class="lf-all"${canChange ? "" : " hidden"}></th><th class="du-sort" data-s="path">${T("File")}</th><th class="du-sort num" data-s="size">${T("Size")}</th><th style="width:16%"></th><th class="du-sort" data-s="mtime">${T("Modified")}</th><th class="du-sort" data-s="atime">${T("Last opened")}</th></tr>
      ${files.slice(0, 3000).map(f => `<tr><td><input type="checkbox" data-p="${esc(f.path)}" ${sel.has(f.path) ? "checked" : ""}${canChange ? "" : " hidden"}></td><td class="x-mono du-name">${esc(f.path)}</td><td class="num">${size(f.size)}</td><td><div class="x-bar"><i style="width:${f.size / max * 100}%"></i></div></td><td class="x-faint">${when(f.mtime)}</td><td class="x-faint">${when(f.atime)}</td></tr>`).join("") || `<tr><td colspan="6" class="x-faint">${T("Nothing found.")}</td></tr>`}</table>`;
  }
  async function search() {
    $(".lf-err").textContent = ""; $(".lf-go").disabled = true;
    try {
      const j = await post("/api/x/large-file-finder/search", { path: fp.path, min_mb: $(".lf-min").value, older_days: $(".lf-old").value, exts: $(".lf-ext").value, name: $(".lf-name").value });
      res = await poll(`/api/x/large-file-finder/job/${j.job}`, s => { $(".lf-note").textContent = s.note || T("Searching…"); });
      sel.clear(); $(".lf-out").hidden = false; $(".lf-note").textContent = T("{n} files checked.", { n: res.scanned.toLocaleString() }); render();
    } catch (e) { $(".lf-err").textContent = e.message; $(".lf-note").textContent = ""; }
    finally { $(".lf-go").disabled = false; }
  }
  async function remove(mode) {
    const paths = [...sel].map(p => res.root.replace(/\/$/, "") + "/" + p);
    if (!confirm(mode === "delete" ? T("Delete {n} items for good? This can't be undone.", { n: paths.length }) : T("Move {n} items to the .localwow-trash folder?", { n: paths.length }))) return;
    try { const r = await post("/api/x/large-file-finder/remove", { paths: JSON.stringify(paths), mode }); window.Color.toast(T("{n} removed, {s} freed.", { n: r.removed, s: size(r.freed) })); search(); }
    catch (e) { window.Color.toast(e.message); }
  }
  $(".lf-go").addEventListener("click", search);
  root.addEventListener("click", e => {
    const s = e.target.closest("[data-s]"); if (s) { dir = sort === s.dataset.s ? -dir : s.dataset.s === "path" ? 1 : -1; sort = s.dataset.s; render(); }
    if (e.target.closest(".lf-trash")) remove("trash");
    if (e.target.closest(".lf-del")) remove("delete");
  });
  root.addEventListener("change", e => {
    if (e.target.closest(".lf-all")) { res.files.forEach(f => e.target.checked ? sel.add(f.path) : sel.delete(f.path)); render(); }
    const c = e.target.closest("[data-p]"); if (c) { c.checked ? sel.add(c.dataset.p) : sel.delete(c.dataset.p); render(); }
  });
})();
