// Batch video compressor for a folder on the server.
(() => {
  const { T, esc, get, post, poll, folderPicker, size } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="bv-fp"></div><div class="x-fields">
      <label class="check"><input type="checkbox" class="bv-rec" checked> ${T("Include subfolders")}</label>
      <label>${T("Only files bigger than (MB)")}<input type="number" class="bv-min" value="50" min="0" step="10"></label></div>
      <div class="x-row"><button type="button" class="btn ghost bv-scan">${T("Find videos")}</button><span class="x-faint bv-note"></span></div><p class="sn-err bv-err"></p></div>
    <div class="card-panel x-stack bv-files" hidden><div class="x-row"><b class="bv-sum" style="flex:1"></b></div><div class="bv-list x-scroll" style="max-height:340px"></div>
      <div class="x-fields">
        <label>${T("Format")}<select class="bv-codec"></select></label>
        <label>${T("Compression")}<select class="bv-level"><option value="light">${T("Light (best quality)")}</option><option value="medium" selected>${T("Recommended")}</option><option value="strong">${T("Strong (smallest files)")}</option></select></label>
        <label>${T("Max. height")}<select class="bv-h"><option value="0">${T("Keep resolution")}</option><option value="2160">2160p (4K)</option><option value="1440">1440p</option><option value="1080">1080p</option><option value="720">720p</option><option value="480">480p</option></select></label>
        <label>${T("Audio")}<select class="bv-audio"><option value="aac">AAC 128 kbit/s</option><option value="copy">${T("Keep as is")}</option></select></label>
        <label>${T("Save")}<select class="bv-out"><option value="next">${T("Next to the original, as “name (compressed).mp4”")}</option><option value="folder">${T("In a “compressed” subfolder")}</option><option value="replace">${T("Replace the original (original goes to the trash folder)")}</option></select></label></div>
      <div class="x-row"><button type="button" class="btn primary bv-go">${T("Compress selected videos")}</button><button type="button" class="btn ghost bv-cancel" hidden>${T("Cancel")}</button><span class="x-faint bv-pn"></span></div>
      <div class="x-bar bv-prog" hidden><i style="width:0"></i></div><p class="x-note warn bv-ro" hidden>${T("Changes are switched off in settings.yaml (host_tools.allow_changes).")}</p></div>
    <div class="card-panel x-stack bv-res" hidden></div></div>`;
  const $ = s => root.querySelector(s);
  let fp, files = [], sel = new Set(), job = null;
  folderPicker($(".bv-fp")).then(p => { fp = p; if (!p) $(".bv-scan").disabled = true; });
  get("/api/x/batch-video-compressor/encoders").then(j => {
    const names = { h265: T("H.265 / HEVC (smallest, recommended)"), h264: T("H.264 (plays everywhere)"), av1: T("AV1 (very small, slow)") };
    $(".bv-codec").innerHTML = j.codecs.map(c => `<option value="${c}">${names[c]}</option>`).join("") || `<option value="">${T("FFmpeg has no video encoder")}</option>`;
    $(".bv-ro").hidden = j.can_change; $(".bv-go").disabled = !j.can_change || !j.codecs.length;
  }).catch(e => { $(".bv-err").textContent = e.message; });
  function render() {
    const total = files.filter(f => sel.has(f.path)).reduce((s, f) => s + f.size, 0);
    $(".bv-sum").textContent = T("{n} videos, {s} together", { n: files.length, s: size(files.reduce((s, f) => s + f.size, 0)) }) + " · " + T("{n} selected", { n: sel.size }) + ` (${size(total)})`;
    $(".bv-list").innerHTML = `<table class="x-table"><tr><th><input type="checkbox" class="bv-all" ${sel.size === files.length ? "checked" : ""}></th><th>${T("File")}</th><th class="num">${T("Size")}</th></tr>${files.map(f => `<tr><td><input type="checkbox" data-p="${esc(f.path)}" ${sel.has(f.path) ? "checked" : ""}></td><td class="x-mono du-name">${esc(f.rel)}</td><td class="num">${size(f.size)}</td></tr>`).join("") || `<tr><td colspan="3" class="x-faint">${T("No videos found.")}</td></tr>`}</table>`;
  }
  $(".bv-scan").addEventListener("click", async () => {
    $(".bv-err").textContent = ""; $(".bv-note").textContent = T("Searching…");
    try {
      const j = await post("/api/x/batch-video-compressor/scan", { path: fp.path, recursive: $(".bv-rec").checked ? "1" : "0", min_mb: $(".bv-min").value });
      files = j.files; sel = new Set(files.map(f => f.path)); $(".bv-files").hidden = false; $(".bv-note").textContent = ""; render();
    } catch (e) { $(".bv-err").textContent = e.message; $(".bv-note").textContent = ""; }
  });
  root.addEventListener("change", e => {
    if (e.target.closest(".bv-all")) { sel = e.target.checked ? new Set(files.map(f => f.path)) : new Set(); render(); }
    const c = e.target.closest("[data-p]"); if (c) { c.checked ? sel.add(c.dataset.p) : sel.delete(c.dataset.p); render(); }
  });
  $(".bv-go").addEventListener("click", async () => {
    if (!sel.size) return window.Color.toast(T("Select at least one video."));
    if ($(".bv-out").value === "replace" && !confirm(T("Replace {n} videos? The originals are moved to the .localwow-trash folder.", { n: sel.size }))) return;
    $(".bv-go").disabled = true; $(".bv-cancel").hidden = false; $(".bv-prog").hidden = false; $(".bv-res").hidden = true;
    try {
      const j = await post("/api/x/batch-video-compressor/start", { paths: JSON.stringify([...sel]), codec: $(".bv-codec").value, level: $(".bv-level").value, max_height: $(".bv-h").value, output: $(".bv-out").value, audio: $(".bv-audio").value });
      job = j.job;
      const r = await poll(`/api/x/batch-video-compressor/job/${job}`, s => { $(".bv-prog i").style.width = (s.progress * 100) + "%"; $(".bv-pn").textContent = `${Math.round(s.progress * 100)} % · ${s.note || ""}`; }, 1500);
      const ok = r.results.filter(x => !x.error), before = ok.reduce((s, x) => s + x.before, 0), after = ok.reduce((s, x) => s + x.after, 0);
      $(".bv-res").hidden = false;
      $(".bv-res").innerHTML = `<div class="x-stats"><div class="x-stat"><b>${size(before)}</b><span>${T("Before")}</span></div><div class="x-stat"><b>${size(after)}</b><span>${T("After")}</span></div><div class="x-stat"><b>${size(before - after)}</b><span>${T("Saved")}</span></div><div class="x-stat"><b>${before ? Math.round((1 - after / before) * 100) : 0} %</b><span>${T("Smaller")}</span></div></div>
        <table class="x-table"><tr><th>${T("File")}</th><th class="num">${T("Before")}</th><th class="num">${T("After")}</th><th></th></tr>${r.results.map(x => `<tr><td class="x-mono du-name">${esc(x.file)}</td><td class="num">${x.before ? size(x.before) : ""}</td><td class="num">${x.after ? size(x.after) : ""}</td><td>${x.error ? `<span class="x-badge bad">${esc(x.error)}</span>` : x.skipped ? `<span class="x-badge warn">${T("Skipped, would not get smaller")}</span>` : `<span class="x-badge ok">−${Math.round((1 - x.after / x.before) * 100)} %</span>`}</td></tr>`).join("")}</table>`;
      $(".bv-pn").textContent = T("Done.");
      $(".bv-scan").click();
    } catch (e) { $(".bv-err").textContent = e.message; $(".bv-pn").textContent = ""; }
    finally { $(".bv-go").disabled = false; $(".bv-cancel").hidden = true; $(".bv-prog").hidden = true; job = null; }
  });
  $(".bv-cancel").addEventListener("click", () => { if (job) post(`/api/x/batch-video-compressor/job/${job}/cancel`, {}); });
})();
