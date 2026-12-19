// Systemd services: list with filters, details with the journal, optional start/stop/restart.
(() => {
  const { T, esc, get, post, size } = window.LWX;
  const root = document.getElementById("app-root");
  let units = [], canControl = false, cur = "", filter = "all";
  root.innerHTML = `<div class="x-split sd-split"><div class="card-panel x-stack">
      <div class="x-row"><input type="search" class="sd-q" placeholder="${T("Filter services")}" style="flex:1"><button type="button" class="x-icon-btn sd-reload" title="${T("Refresh")}">↻</button></div>
      <div class="x-tabs sd-f"><button type="button" data-f="all" class="active">${T("All")}</button><button type="button" data-f="active">${T("Running")}</button><button type="button" data-f="failed">${T("Failed")}</button><button type="button" data-f="enabled">${T("Starts at boot")}</button></div>
      <div class="x-stats sd-stats"></div><div class="sd-list x-scroll"></div></div>
    <div class="card-panel x-stack sd-detail"><div class="x-empty">${T("Choose a service on the left.")}</div></div></div>`;
  const $ = s => root.querySelector(s);
  const dot = u => `<span class="x-dot ${u.active === "active" ? "ok" : u.active === "failed" ? "bad" : ""}"></span>`;
  async function load() {
    try { const j = await get("/api/x/systemd-services/list"); units = j.units; canControl = j.can_control; list(); }
    catch (e) { $(".sd-list").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  function list() {
    const q = $(".sd-q").value.toLowerCase();
    const n = k => units.filter(k).length;
    $(".sd-stats").innerHTML = `<div><b>${n(u => u.active === "active")}</b><span>${T("Running")}</span></div><div><b class="${n(u => u.active === "failed") ? "x-bad" : ""}">${n(u => u.active === "failed")}</b><span>${T("Failed")}</span></div><div><b>${n(u => u.enabled === "enabled")}</b><span>${T("Starts at boot")}</span></div>`;
    const show = units.filter(u => (!q || (u.unit + u.description).toLowerCase().includes(q)) && (filter === "all" || (filter === "enabled" ? u.enabled === "enabled" : u.active === filter)));
    $(".sd-list").innerHTML = `<table class="x-table sd-table">${show.map(u => `<tr data-u="${esc(u.unit)}" class="${u.unit === cur ? "active" : ""}"><td>${dot(u)}</td><td><b>${esc(u.unit.replace(/\.service$/, ""))}</b><div class="x-faint">${esc(u.description)}</div></td><td class="x-faint">${esc(u.sub)}</td><td class="x-faint">${esc(u.enabled)}</td></tr>`).join("") || `<tr><td class="x-faint">${T("Nothing found.")}</td></tr>`}</table>`;
  }
  async function detail(u) {
    cur = u; list();
    const el = $(".sd-detail"); el.innerHTML = `<div class="x-empty">${T("Loading…")}</div>`;
    try {
      const { info: i, log } = await get(`/api/x/systemd-services/status?unit=${encodeURIComponent(u)}`);
      const act = a => `<button type="button" class="btn ${a === "restart" ? "primary" : "ghost"} small" data-a="${a}">${{ start: T("Start"), stop: T("Stop"), restart: T("Restart"), enable: T("Start at boot"), disable: T("Don't start at boot") }[a]}</button>`;
      el.innerHTML = `<div class="x-row"><h3 style="margin:0;flex:1">${esc(i.Id)}</h3><span class="x-badge ${i.ActiveState === "active" ? "ok" : i.ActiveState === "failed" ? "bad" : ""}">${esc(i.ActiveState)} (${esc(i.SubState)})</span></div>
        <p class="x-muted" style="margin:0">${esc(i.Description)}</p>
        <div class="x-stats"><div><b>${i.MainPID || "–"}</b><span>PID</span></div><div><b>${i.MemoryCurrent != null && i.MemoryCurrent < 2 ** 60 ? size(i.MemoryCurrent) : "–"}</b><span>${T("Memory")}</span></div>
          <div><b>${i.CPUUsageNSec != null && i.CPUUsageNSec < 2 ** 60 ? (i.CPUUsageNSec / 1e9).toFixed(1) + " s" : "–"}</b><span>${T("CPU time")}</span></div><div><b>${i.NRestarts ?? "–"}</b><span>${T("Restarts")}</span></div></div>
        <table class="x-table"><tr><td>${T("Since")}</td><td>${esc(i.ActiveEnterTimestamp || i.InactiveEnterTimestamp || "–")}</td></tr><tr><td>${T("Starts at boot")}</td><td>${esc(i.UnitFileState || "–")}</td></tr>
          <tr><td>${T("Command")}</td><td class="mono">${esc(i.ExecStart || "–")}</td></tr><tr><td>${T("User")}</td><td>${esc(i.User || "root")}</td></tr><tr><td>${T("File")}</td><td class="mono">${esc(i.FragmentPath || "–")}</td></tr></table>
        ${canControl ? `<div class="x-row">${["start", "stop", "restart", i.UnitFileState === "enabled" ? "disable" : "enable"].map(act).join("")}</div>` : `<p class="x-faint" style="margin:0">${T("Starting and stopping is off. Set host_tools.systemd_control: true to allow it.")}</p>`}
        <h4 style="margin:6px 0 0">${T("Log")}</h4><pre class="x-term sd-log">${esc(log || T("No log output."))}</pre>`;
      const lg = el.querySelector(".sd-log"); lg.scrollTop = lg.scrollHeight;
    } catch (e) { el.innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  root.addEventListener("click", async e => {
    const r = e.target.closest("[data-u]"); if (r) detail(r.dataset.u);
    const f = e.target.closest("[data-f]"); if (f) { filter = f.dataset.f; root.querySelectorAll(".sd-f button").forEach(b => b.classList.toggle("active", b === f)); list(); }
    const a = e.target.closest("[data-a]");
    if (a && confirm(T("{a} {u}?", { a: a.textContent, u: cur }))) {
      a.disabled = true;
      try { await post("/api/x/systemd-services/action", { unit: cur, action: a.dataset.a }); window.Color.toast(T("Done.")); await load(); detail(cur); }
      catch (err) { window.Color.toast(err.message); a.disabled = false; }
    }
    if (e.target.closest(".sd-reload")) load();
  });
  $(".sd-q").addEventListener("input", list);
  load();
})();
