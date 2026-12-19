// Batch File Renamer: preview new names for files in a server folder, then rename them in one go.
(() => {
  const { T, esc, size, get, post, folderPicker } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack"><div class="br-fp"></div>
      <div class="x-row"><label class="check"><input type="checkbox" class="br-rec"> ${T("Include subfolders")}</label>
        <label class="check"><input type="checkbox" class="br-exif"> ${T("Read photo dates (EXIF)")}</label>
        <input type="text" class="br-filter" placeholder="${T("Only files matching, e.g. *.jpg")}">
        <button type="button" class="btn primary br-load">${T("Load files")}</button></div><p class="sn-err br-err"></p></div>
    <div class="card-panel x-stack br-rules" hidden><h3>${T("New names")}</h3>
      <div class="x-fields">
        <label class="wide">${T("Pattern")}<input type="text" class="br-pat x-mono" value="{name}"><small class="x-faint">{name} {ext} {n} {date} {time} {exif} {folder} · ${T("e.g. {exif}_{n} or Holiday {n}")}</small></label>
        <label>${T("Find")}<input type="text" class="br-find"></label><label>${T("Replace with")}<input type="text" class="br-rep"></label>
        <label class="check"><input type="checkbox" class="br-rx"> ${T("Regular expression")}</label><label class="check"><input type="checkbox" class="br-cs"> ${T("Match case")}</label>
        <label>${T("Case")}<select class="br-case"><option value="">${T("Keep")}</option><option value="lower">${T("lowercase")}</option><option value="upper">${T("UPPERCASE")}</option><option value="title">${T("Title Case")}</option></select></label>
        <label>${T("Spaces")}<select class="br-sp"><option value="">${T("Keep")}</option><option value="_">${T("Replace with _")}</option><option value="-">${T("Replace with -")}</option><option value="x">${T("Remove")}</option></select></label>
        <label>${T("Number {n} starts at")}<input type="number" class="br-start" value="1"></label><label>${T("Digits")}<input type="number" class="br-dig" value="3" min="1" max="8"></label>
        <label>${T("Sort by")}<select class="br-sort"><option value="name">${T("Name")}</option><option value="date">${T("Date")}</option><option value="size">${T("Size")}</option></select></label>
        <label>${T("Extension")}<select class="br-ext"><option value="">${T("Keep")}</option><option value="lower">${T("lowercase")}</option><option value="upper">${T("UPPERCASE")}</option></select></label></div></div>
    <div class="card-panel x-stack br-out" hidden><div class="x-row"><b class="br-sum" style="flex:1"></b>
      <button type="button" class="btn ghost br-undo">${T("Undo last rename")}</button><button type="button" class="btn primary br-apply">${T("Rename files")}</button></div>
      <div class="x-scroll br-table"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let picker, files = [], canChange = true;
  folderPicker($(".br-fp")).then(p => { picker = p; if (!p) $(".br-load").disabled = true; });
  const pad = (n, d) => String(n).padStart(d, "0");
  const glob = g => new RegExp("^" + g.split(",").map(x => x.trim().replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")).join("|") + "$", "i");
  function compute() {
    const pat = $(".br-pat").value || "{name}", find = $(".br-find").value, rep = $(".br-rep").value, cs = $(".br-cs").checked;
    let rx = null;
    if (find) { try { rx = $(".br-rx").checked ? new RegExp(find, cs ? "g" : "gi") : new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), cs ? "g" : "gi"); } catch { rx = null; } }
    const sort = $(".br-sort").value, start = +$(".br-start").value || 0, dig = +$(".br-dig").value || 1;
    const list = [...files].sort((a, b) => sort === "size" ? a.size - b.size : sort === "date" ? (a.exif || a.mtime).localeCompare(b.exif || b.mtime) : a.name.localeCompare(b.name, undefined, { numeric: true }));
    const counters = {};
    return list.map(f => {
      const dot = f.name.lastIndexOf("."), stem = dot > 0 ? f.name.slice(0, dot) : f.name;
      let ext = dot > 0 ? f.name.slice(dot + 1) : "";
      const n = counters[f.dir] = (counters[f.dir] ?? start - 1) + 1;
      const dt = (f.exif || f.mtime).replace("T", " "), d = dt.slice(0, 10), t = dt.slice(11, 19).replace(/:/g, "-");
      let name = pat.replace(/\{name\}/g, stem).replace(/\{ext\}/g, ext).replace(/\{n\}/g, pad(n, dig)).replace(/\{date\}/g, f.mtime.slice(0, 10))
        .replace(/\{time\}/g, f.mtime.slice(11, 19).replace(/:/g, "-")).replace(/\{exif\}/g, f.exif ? `${d}_${t}` : `${f.mtime.slice(0, 10)}_${f.mtime.slice(11, 19).replace(/:/g, "-")}`)
        .replace(/\{folder\}/g, f.dir === "." ? "" : f.dir.split("/").pop());
      if (rx) name = name.replace(rx, rep);
      const c = $(".br-case").value;
      if (c === "lower") name = name.toLowerCase(); else if (c === "upper") name = name.toUpperCase(); else if (c === "title") name = name.toLowerCase().replace(/(^|[\s_-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
      const sp = $(".br-sp").value;
      if (sp) name = name.replace(/\s+/g, sp === "x" ? "" : sp);
      const e = $(".br-ext").value;
      if (e === "lower") ext = ext.toLowerCase(); else if (e === "upper") ext = ext.toUpperCase();
      const to = ext && !pat.includes("{ext}") ? `${name}.${ext}` : name;
      return { ...f, to: to.replace(/[/\\]/g, "_") };
    });
  }
  function render() {
    const rows = compute(), seen = new Map();
    rows.forEach(r => { const k = (r.dir + "/" + r.to).toLowerCase(); seen.set(k, (seen.get(k) || 0) + 1); });
    const changed = rows.filter(r => r.to !== r.name), clash = rows.filter(r => seen.get((r.dir + "/" + r.to).toLowerCase()) > 1);
    $(".br-sum").textContent = T("{a} of {b} files get a new name", { a: changed.length, b: rows.length }) + (clash.length ? " · " + T("{n} name conflicts", { n: clash.length }) : "");
    $(".br-apply").disabled = !changed.length || clash.length > 0 || !canChange;
    $(".br-table").innerHTML = `<table class="x-table"><tr><th>${T("Current name")}</th><th>${T("New name")}</th><th class="num">${T("Size")}</th></tr>
      ${rows.slice(0, 1000).map(r => `<tr class="${r.to === r.name ? "dim" : ""}"><td class="x-mono">${r.dir !== "." ? `<span class="x-faint">${esc(r.dir)}/</span>` : ""}${esc(r.name)}</td>
      <td class="x-mono">${seen.get((r.dir + "/" + r.to).toLowerCase()) > 1 ? `<span class="x-badge bad">${T("conflict")}</span> ` : ""}<b>${esc(r.to)}</b></td><td class="num">${size(r.size)}</td></tr>`).join("")}</table>`;
    return changed;
  }
  async function load() {
    $(".br-err").textContent = "";
    try {
      const j = await get(`/api/x/batch-renamer/list?path=${encodeURIComponent(picker.path)}&recursive=${$(".br-rec").checked ? 1 : 0}&exif=${$(".br-exif").checked ? 1 : 0}`);
      const f = $(".br-filter").value.trim();
      files = f ? j.files.filter(x => glob(f).test(x.name)) : j.files;
      canChange = j.can_change;
      $(".br-rules").hidden = $(".br-out").hidden = false;
      if (!canChange) $(".br-err").textContent = T("Changes are switched off in settings.yaml (host_tools.allow_changes).");
      render();
    } catch (e) { $(".br-err").textContent = e.message; }
  }
  $(".br-load").addEventListener("click", load);
  $(".br-rules").addEventListener("input", render);
  $(".br-rules").addEventListener("change", render);
  $(".br-apply").addEventListener("click", async () => {
    const ch = render();
    if (!confirm(T("Rename {n} files now?", { n: ch.length }))) return;
    try { const j = await post("/api/x/batch-renamer/apply", { pairs: JSON.stringify(ch.map(r => ({ from: r.path, to: r.to }))) }); window.Color.toast(T("{n} files renamed.", { n: j.renamed })); load(); }
    catch (e) { $(".br-err").textContent = e.message; }
  });
  $(".br-undo").addEventListener("click", async () => {
    try { const j = await post("/api/x/batch-renamer/undo", {}); window.Color.toast(T("{n} files renamed.", { n: j.renamed })); if (files.length) load(); }
    catch (e) { $(".br-err").textContent = e.message; }
  });
})();
