// Backup status dashboard: LocalWOW backup jobs plus watched backup folders, traffic-light style.
(() => {
  const { T, esc, get, post, size, ago, when, folderPicker } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stats bs-sum"></div><div class="bs-grid"></div>
    <div class="card-panel x-stack"><h3 style="margin:0">${T("Watch another backup folder")}</h3><p class="x-faint" style="margin:0">${T("For backups made by other tools (Borg, restic, Duplicati, a NAS job …): the newest file shows whether they still run.")}</p>
      <div class="bs-fp"></div><div class="x-row"><label>${T("Name")} <input type="text" class="bs-name" placeholder="${T("e.g. NAS photos")}"></label><label>${T("Warn when older than")} <select class="bs-h"><option value="26">${T("1 day")}</option><option value="50">${T("2 days")}</option><option value="170">${T("1 week")}</option><option value="745">${T("1 month")}</option></select></label>
      <button type="button" class="btn primary bs-add">${T("Add")}</button></div></div>`;
  const $ = s => root.querySelector(s);
  let fp;
  folderPicker($(".bs-fp"), { label: T("Folder") }).then(p => { fp = p; });
  const label = { ok: T("Up to date"), old: T("Too old"), bad: T("Failed"), waiting: T("Not run yet") };
  async function load() {
    try {
      const { items, disk } = await get("/api/x/backup-status/");
      const c = k => items.filter(i => i.status === k).length;
      $(".bs-sum").innerHTML = `<div class="x-stat"><b class="x-ok">${c("ok")}</b><span>${T("Up to date")}</span></div><div class="x-stat"><b class="${c("old") ? "x-warn" : ""}">${c("old")}</b><span>${T("Too old")}</span></div><div class="x-stat"><b class="${c("bad") ? "x-bad" : ""}">${c("bad")}</b><span>${T("Failed")}</span></div>`;
      $(".bs-grid").innerHTML = items.length ? items.map(i => {
        const d = disk[i.path];
        return `<div class="card-panel bs-card bs-${i.status}"><div class="x-row"><span class="bs-light"></span><b style="flex:1">${esc(i.name)}</b><span class="x-faint">${i.kind === "localwow" ? "LocalWOW" : T("Folder")}</span>${i.kind === "folder" ? `<button type="button" class="x-icon-btn danger" data-del="${i.id}">✕</button>` : ""}</div>
          <div class="bs-state">${label[i.status]}${i.detail ? ` · ${esc(T(i.detail))}` : ""}</div>
          <table class="x-table"><tr><td>${T("Last backup")}</td><td>${i.last ? `${ago(i.last)} <span class="x-faint">(${when(i.last)})</span>` : "–"}</td></tr>
            ${i.next ? `<tr><td>${T("Next run")}</td><td>${when(i.next)}</td></tr>` : ""}${i.max_hours ? `<tr><td>${T("Expected every")}</td><td>${i.max_hours} h</td></tr>` : ""}
            <tr><td>${i.kind === "localwow" ? T("Copies") : T("Files")}</td><td>${i.copies ?? "–"} · ${size(i.size || 0)}</td></tr>
            ${d ? `<tr><td>${T("Free space there")}</td><td>${size(d.free)} ${T("of")} ${size(d.total)}</td></tr>` : ""}
            <tr><td>${T("Folder")}</td><td class="mono">${esc(i.path)}</td></tr></table></div>`;
      }).join("") : `<div class="card-panel x-empty">${T("No backups yet. Create one in the Backup Scheduler or watch a folder below.")}</div>`;
    } catch (e) { $(".bs-grid").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  root.addEventListener("click", async e => {
    const d = e.target.closest("[data-del]"); if (d) { await post("/api/x/backup-status/watch", { delete: d.dataset.del }); load(); }
    if (e.target.closest(".bs-add")) {
      try { await post("/api/x/backup-status/watch", { path: fp?.path || "", name: $(".bs-name").value, max_hours: $(".bs-h").value }); $(".bs-name").value = ""; load(); }
      catch (err) { window.Color.toast(err.message); }
    }
  });
  load(); setInterval(load, 60000);
})();
