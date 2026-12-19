// Backup Scheduler: scheduled archives of server folders with old copies cleaned up.
(() => {
  const { T, esc, size, get, post, when, ago, folderPicker, lang } = window.LWX;
  const root = document.getElementById("app-root");
  const days = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(lang, { weekday: "long" }));
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1;margin:0">${T("Backups")}</h3><button type="button" class="btn primary bs-new">+ ${T("New backup")}</button></div>
      <div class="bs-list"><p class="hint-line">${T("Loading…")}</p></div><p class="sn-err bs-err"></p>
      <p class="hint-line">${T("Backups run inside LocalWOW, so it has to keep running. Times are the server's time.")}</p></div>
    <div class="card-panel x-stack bs-form" hidden><h3>${T("Backup")}</h3>
      <div class="x-fields"><label class="wide">${T("Name")}<input type="text" class="bs-name"></label></div>
      <div class="bs-src"></div><div class="bs-dst"></div>
      <div class="x-fields">
        <label>${T("How often")}<select class="bs-every"><option value="hourly">${T("Every hour")}</option><option value="daily" selected>${T("Every day")}</option><option value="weekly">${T("Every week")}</option><option value="monthly">${T("Every month")}</option></select></label>
        <label class="bs-wd">${T("Weekday")}<select class="bs-weekday">${days.map((d, i) => `<option value="${i}">${d}</option>`).join("")}</select></label>
        <label class="bs-dm">${T("Day of the month")}<input type="number" class="bs-day" min="1" max="28" value="1"></label>
        <label>${T("Time")}<input type="time" class="bs-time" value="02:00"></label>
        <label>${T("Format")}<select class="bs-format"><option value="tar.gz">tar.gz</option><option value="tar.xz">tar.xz (${T("smaller, slower")})</option><option value="zip">zip</option><option value="tar">tar (${T("no compression")})</option></select></label>
        <label>${T("Keep the last")}<input type="number" class="bs-keep" min="1" value="7"></label>
        <label class="wide">${T("Leave out (comma separated)")}<input type="text" class="bs-excl" placeholder="*.tmp, node_modules, .cache"></label>
        <label class="check"><input type="checkbox" class="bs-en" checked> ${T("Enabled")}</label></div>
      <div class="x-row"><button type="button" class="btn primary bs-save">${T("Save")}</button><button type="button" class="btn ghost bs-cancel">${T("Cancel")}</button></div></div>
    <div class="card-panel"><h3>${T("History")}</h3><div class="x-scroll bs-hist"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let src, dst, data = null, editId = null;
  const every = j => j.every === "hourly" ? T("Every hour at minute {m}", { m: j.time.split(":")[1] }) : j.every === "weekly" ? T("Every {d} at {t}", { d: days[j.weekday], t: j.time })
    : j.every === "monthly" ? T("On day {d} of every month at {t}", { d: j.day, t: j.time }) : T("Every day at {t}", { t: j.time });
  function render() {
    $(".bs-list").innerHTML = data.jobs.length ? `<div class="x-scroll"><table class="x-table"><tr><th>${T("Name")}</th><th>${T("Folder")}</th><th>${T("When")}</th><th>${T("Last run")}</th><th>${T("Next run")}</th><th></th></tr>
      ${data.jobs.map(j => `<tr class="${j.enabled ? "" : "dim"}"><td><b>${esc(j.name)}</b><div class="x-faint">${esc(j.format)} · ${T("keeps {n}", { n: j.keep })}</div></td>
        <td class="x-mono">${esc(j.source)}<div class="x-faint">→ ${esc(j.dest)}</div></td><td>${esc(every(j))}</td>
        <td>${j.last_run ? `<span class="x-badge ${j.last_ok ? "ok" : "bad"}">${j.last_ok ? "OK" : T("Failed")}</span> ${ago(j.last_run)}${j.last && j.last.size ? `<div class="x-faint">${size(j.last.size)}</div>` : j.last && j.last.error ? `<div class="sn-err">${esc(j.last.error)}</div>` : ""}` : "–"}</td>
        <td class="x-faint">${j.next ? when(j.next) : "–"}</td>
        <td><div class="x-actions"><button class="x-icon-btn" data-run="${j.id}">${T("Run now")}</button><button class="x-icon-btn" data-ed="${j.id}">${T("Edit")}</button><button class="x-icon-btn danger" data-del="${j.id}">${T("Delete")}</button></div></td></tr>`).join("")}</table></div>`
      : `<p class="x-empty">${T("No backups yet.")}</p>`;
    $(".bs-hist").innerHTML = data.history.length ? `<table class="x-table"><tr><th>${T("Time")}</th><th>${T("Backup")}</th><th>${T("Result")}</th><th class="num">${T("Size")}</th><th class="num">${T("Duration")}</th></tr>
      ${data.history.map(h => `<tr><td>${when(h.time)}</td><td>${esc(h.name)}</td><td>${h.ok ? `<span class="x-badge ok">OK</span> <span class="x-mono x-faint">${esc(h.file.split("/").pop())}</span>` : `<span class="x-badge bad">${T("Failed")}</span> ${esc(h.error)}`}</td>
      <td class="num">${h.size ? size(h.size) : ""}</td><td class="num">${h.seconds != null ? h.seconds + " s" : ""}</td></tr>`).join("")}</table>` : `<p class="hint-line">${T("No backups have run yet.")}</p>`;
    $(".bs-new").disabled = !data.can_change;
    if (!data.can_change) $(".bs-err").textContent = T("Changes are switched off in settings.yaml (host_tools.allow_changes).");
  }
  async function load() { try { data = await get("/api/x/backup-scheduler/jobs"); render(); } catch (e) { $(".bs-err").textContent = e.message; $(".bs-list").innerHTML = ""; } }
  function vis() { const e = $(".bs-every").value; $(".bs-wd").hidden = e !== "weekly"; $(".bs-dm").hidden = e !== "monthly"; }
  async function form(j) {
    editId = j ? j.id : null;
    $(".bs-form").hidden = false;
    if (!src) { src = await folderPicker($(".bs-src"), { label: T("Folder to back up") }); dst = await folderPicker($(".bs-dst"), { label: T("Save backups in") }); }
    $(".bs-name").value = j ? j.name : ""; if (j) { src.path = j.source; dst.path = j.dest; }
    $(".bs-every").value = j ? j.every : "daily"; $(".bs-weekday").value = j ? j.weekday : 0; $(".bs-day").value = j ? j.day : 1; $(".bs-time").value = j ? j.time : "02:00";
    $(".bs-format").value = j ? j.format : "tar.gz"; $(".bs-keep").value = j ? j.keep : 7; $(".bs-excl").value = j ? j.exclude : ""; $(".bs-en").checked = j ? j.enabled : true;
    vis(); $(".bs-form").scrollIntoView({ behavior: "smooth" });
  }
  root.addEventListener("click", async e => {
    const t = e.target;
    try {
      if (t.dataset.ed) form(data.jobs.find(j => j.id === t.dataset.ed));
      if (t.dataset.del && confirm(T("Delete this backup job? Existing backup files stay."))) { await post("/api/x/backup-scheduler/delete", { id: t.dataset.del }); load(); }
      if (t.dataset.run) { await post("/api/x/backup-scheduler/run", { id: t.dataset.run }); window.Color.toast(T("The backup is running…")); setTimeout(load, 2500); }
    } catch (err) { $(".bs-err").textContent = err.message; }
  });
  $(".bs-every").addEventListener("change", vis);
  $(".bs-new").addEventListener("click", () => form(null));
  $(".bs-cancel").addEventListener("click", () => { $(".bs-form").hidden = true; });
  $(".bs-save").addEventListener("click", async () => {
    try {
      await post("/api/x/backup-scheduler/save", { job: JSON.stringify({ id: editId, name: $(".bs-name").value, source: src.path, dest: dst.path, every: $(".bs-every").value,
        weekday: +$(".bs-weekday").value, day: +$(".bs-day").value, time: $(".bs-time").value, format: $(".bs-format").value, keep: +$(".bs-keep").value,
        exclude: $(".bs-excl").value, enabled: $(".bs-en").checked }) });
      $(".bs-form").hidden = true; window.Color.toast(T("Saved.")); load();
    } catch (e) { window.Color.toast(e.message); }
  });
  load();
  setInterval(() => { if (!document.hidden && data) load(); }, 15000);
})();
