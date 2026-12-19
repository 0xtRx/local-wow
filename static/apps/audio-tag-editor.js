// Audio Tag Editor: edit tags of many files at once, fill from file names, rename from tags.
(() => {
  const { T, esc, upload, dur } = window.LWX;
  const root = document.getElementById("app-root");
  const F = [["title", T("Title")], ["artist", T("Artist")], ["album", T("Album")], ["albumartist", T("Album artist")], ["date", T("Year")], ["tracknumber", T("Track")],
    ["discnumber", T("Disc")], ["genre", T("Genre")], ["composer", T("Composer")], ["comment", T("Comment")]];
  root.innerHTML = `<div class="x-stack"><div class="card-panel"><div class="at-dz"></div></div>
    <div class="card-panel x-stack at-bulk" hidden><h3>${T("All selected files")}</h3>
      <div class="x-fields">${F.filter(f => !["title", "tracknumber"].includes(f[0])).map(([k, l]) => `<label>${l}<input type="text" data-bulk="${k}" placeholder="${T("leave as it is")}"></label>`).join("")}</div>
      <div class="x-row"><button type="button" class="btn ghost small at-apply">${T("Apply to selected")}</button><button type="button" class="btn ghost small at-num">${T("Number tracks 1, 2, 3 …")}</button>
        <input type="text" class="at-pat x-mono" value="{track} - {title}" title="${T("Pattern")}"><button type="button" class="btn ghost small at-fromname">${T("Fill from file name")}</button>
        <button type="button" class="btn ghost small at-rename">${T("Rename files from tags")}</button></div>
      <p class="hint-line">${T("Pattern placeholders: {artist} {album} {title} {track} {year}. Example file name: 01 - Intro.mp3")}</p>
      <div class="x-row"><label class="x-lbl">${T("Cover for selected")}</label><input type="file" class="at-cover" accept="image/jpeg,image/png"><label class="check"><input type="checkbox" class="at-nocover"> ${T("Remove cover")}</label></div></div>
    <div class="card-panel x-stack at-out" hidden><div class="x-row"><label class="check"><input type="checkbox" class="at-all" checked> ${T("Select all")}</label><span style="flex:1"></span>
      <button type="button" class="btn primary at-save">${T("Save and download")}</button></div><div class="x-scroll at-table"></div><div class="x-progress at-prog" hidden><div class="x-bar"><i style="width:0"></i></div><span class="x-faint"></span></div></div></div>`;
  const $ = s => root.querySelector(s);
  let tok = null, files = [], covers = {};
  function render() {
    $(".at-table").innerHTML = `<table class="x-table at-grid"><tr><th></th><th>${T("Cover")}</th><th>${T("File")}</th>${F.map(f => `<th>${f[1]}</th>`).join("")}</tr>
      ${files.map((f, i) => `<tr><td><input type="checkbox" data-sel="${i}" ${f.sel ? "checked" : ""}></td><td>${f.newCover ? `<img src="${f.newCover}" class="at-cov">` : f.removeCover ? "✗" : f.cover ? `<img src="${f.cover}" class="at-cov">` : ""}</td>
        <td><input type="text" data-i="${i}" data-k="rename" value="${esc(f.rename || f.name)}" class="x-mono at-name"><div class="x-faint">${esc(f.format)} · ${dur(f.length)}${f.bitrate ? " · " + f.bitrate + " kbit/s" : ""}</div></td>
        ${F.map(([k]) => `<td><input type="text" data-i="${i}" data-k="${k}" value="${esc(f.tags[k])}" class="at-${k}"></td>`).join("")}</tr>`).join("")}</table>`;
  }
  const sel = () => files.filter(f => f.sel);
  window.ImgKit.dropzone($(".at-dz"), { multiple: true, accept: ".mp3,.flac,.m4a,.m4b,.mp4,.aac,.ogg,.opus,.wma,.wav,.aiff,.aif", title: T("Drop audio files"), button: T("Choose files"), onFiles: async list => {
    try {
      const j = await upload("/api/x/audio-tag-editor/open", { files: list });
      tok = j.token; files = j.files.map(f => ({ ...f, sel: true })); covers = {};
      $(".at-bulk").hidden = $(".at-out").hidden = false; render();
    } catch (e) { window.Color.toast(e.message); }
  } });
  root.addEventListener("input", e => { const i = e.target.dataset.i; if (i != null) { const k = e.target.dataset.k; if (k === "rename") files[i].rename = e.target.value; else files[i].tags[k] = e.target.value; } });
  root.addEventListener("change", e => {
    if (e.target.dataset.sel != null) files[e.target.dataset.sel].sel = e.target.checked;
    if (e.target.classList.contains("at-all")) { files.forEach(f => { f.sel = e.target.checked; }); render(); }
  });
  $(".at-apply").addEventListener("click", () => {
    root.querySelectorAll("[data-bulk]").forEach(inp => { if (inp.value.trim()) sel().forEach(f => { f.tags[inp.dataset.bulk] = inp.value.trim(); }); });
    const c = $(".at-cover").files[0];
    if (c) { const key = "c" + Date.now(); covers[key] = c; const url = URL.createObjectURL(c); sel().forEach(f => { f.coverKey = key; f.newCover = url; f.removeCover = false; }); }
    if ($(".at-nocover").checked) sel().forEach(f => { f.removeCover = true; f.coverKey = null; f.newCover = null; });
    render();
  });
  $(".at-num").addEventListener("click", () => { const s = sel(); s.forEach((f, i) => { f.tags.tracknumber = `${i + 1}/${s.length}`; }); render(); });
  function pattern() {
    const pat = $(".at-pat").value, keys = [];
    const rx = new RegExp("^" + pat.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\w+)\}/g, (m, k) => { keys.push(k); return "(.+?)"; }) + "$");
    return { rx, keys };
  }
  $(".at-fromname").addEventListener("click", () => {
    const { rx, keys } = pattern(), map = { track: "tracknumber", year: "date" };
    let n = 0;
    sel().forEach(f => { const m = rx.exec(f.name.replace(/\.[^.]+$/, "")); if (m) { n++; keys.forEach((k, i) => { f.tags[map[k] || k] = m[i + 1].trim(); }); } });
    window.Color.toast(T("{n} files matched the pattern.", { n })); render();
  });
  $(".at-rename").addEventListener("click", () => {
    const pat = $(".at-pat").value;
    sel().forEach(f => {
      const ext = f.name.slice(f.name.lastIndexOf(".")), t = f.tags, tr = (t.tracknumber || "").split("/")[0];
      const name = pat.replace(/\{artist\}/g, t.artist).replace(/\{album\}/g, t.album).replace(/\{title\}/g, t.title).replace(/\{year\}/g, t.date)
        .replace(/\{track\}/g, tr ? tr.padStart(2, "0") : "").replace(/[\\/:*?"<>|]+/g, "_").trim();
      if (name) f.rename = name + ext;
    });
    render();
  });
  $(".at-save").addEventListener("click", async () => {
    $(".at-prog").hidden = false;
    try {
      const data = new FormData();
      data.append("files", JSON.stringify(files.map(f => ({ name: f.name, tags: f.tags, rename: f.rename, cover_key: f.coverKey, remove_cover: f.removeCover }))));
      for (const [k, c] of Object.entries(covers)) data.append("cover", c, k);
      const r = await upload(`/api/x/audio-tag-editor/${tok}/save`, data, p => { $(".at-prog i").style.width = (p * 100) + "%"; }, true);
      window.LWX.save(r.name, r.blob);
    } catch (e) { window.Color.toast(e.message); }
    finally { $(".at-prog").hidden = true; }
  });
})();
