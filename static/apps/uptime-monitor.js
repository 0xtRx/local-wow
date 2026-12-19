// Uptime Monitor: background checks run on the server; this page shows status and history.
(() => {
  const { T, esc, get, post, ago, when } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack"><div class="x-row"><div class="x-stats um-stats" style="flex:1"></div><button type="button" class="btn primary um-new">+ ${T("Add monitor")}</button></div><p class="sn-err um-err"></p></div>
    <div class="card-panel x-stack um-form" hidden><h3>${T("Monitor")}</h3>
      <div class="x-fields"><label>${T("Type")}<select class="um-type"><option value="http">HTTP(S)</option><option value="tcp">${T("TCP port")}</option><option value="ping">Ping</option><option value="dns">DNS</option></select></label>
        <label>${T("Name")}<input type="text" class="um-name"></label>
        <label class="wide">${T("Address")}<input type="text" class="um-target x-mono" spellcheck="false"></label>
        <label>${T("Check every (seconds)")}<input type="number" class="um-int" value="60" min="20"></label><label>${T("Timeout (seconds)")}<input type="number" class="um-to" value="10" min="2" max="60"></label>
        <label class="http">${T("Expected HTTP status")}<input type="text" class="um-exp" value="200-399"></label><label class="http">${T("Page must contain (optional)")}<input type="text" class="um-kw"></label>
        <label class="check http"><input type="checkbox" class="um-tls"> ${T("Ignore certificate errors")}</label>
        <label class="wide">${T("Notify on change (optional)")}<input type="url" class="um-notify" placeholder="https://ntfy.sh/my-topic"></label>
        <label>${T("Notification format")}<select class="um-nf"><option value="ntfy">ntfy / Gotify (text)</option><option value="discord">Discord</option><option value="slack">Slack / Mattermost / Teams</option><option value="json">JSON</option></select></label>
        <label class="check"><input type="checkbox" class="um-en" checked> ${T("Enabled")}</label></div>
      <div class="x-row"><button type="button" class="btn primary um-save">${T("Save")}</button><button type="button" class="btn ghost um-test">${T("Test now")}</button><button type="button" class="btn ghost um-cancel">${T("Cancel")}</button><span class="um-test-out"></span></div></div>
    <div class="um-list x-stack"></div>
    <div class="card-panel"><h3>${T("Events")}</h3><div class="um-events"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let data = null, edit = null;
  const PH = { http: "https://nextcloud.local", tcp: "192.168.1.10:22", ping: "192.168.1.1", dns: "example.com" };
  function vis() { const t = $(".um-type").value; root.querySelectorAll(".um-form .http").forEach(x => { x.hidden = t !== "http"; }); $(".um-target").placeholder = PH[t]; }
  function render() {
    const ms = data.monitors, up = ms.filter(m => m.up === true).length, down = ms.filter(m => m.up === false && m.enabled).length;
    $(".um-stats").innerHTML = [[up, T("up")], [down, T("down")], [ms.length, T("monitors")]].map(([b, s], i) => `<div class="x-stat"><b style="${i === 1 && b ? "color:#ef6b6b" : ""}">${b}</b><span>${s}</span></div>`).join("");
    $(".um-list").innerHTML = ms.length ? ms.map(m => `<div class="card-panel um-card"><div class="x-row">
        <span class="x-dot ${!m.enabled ? "" : m.up === true ? "ok" : m.up === false ? "bad" : "warn"}"></span>
        <div style="flex:1;min-width:0"><b>${esc(m.name)}</b><div class="x-faint x-mono" style="word-break:break-all">${esc(m.type.toUpperCase())} · ${esc(m.target)}</div></div>
        <div class="um-num"><b>${m.uptime_24h != null ? m.uptime_24h + " %" : "–"}</b><span>${T("24 h")}</span></div>
        <div class="um-num"><b>${m.avg_ms != null ? m.avg_ms + " ms" : "–"}</b><span>${T("average")}</span></div>
        <div class="x-actions"><button class="x-icon-btn" data-ed="${m.id}">${T("Edit")}</button><button class="x-icon-btn danger" data-del="${m.id}">${T("Delete")}</button></div></div>
      <div class="um-bars">${Array.from({ length: Math.max(0, 60 - m.points.slice(-60).length) }, () => `<i></i>`).join("")}${m.points.slice(-60).map(p => `<i class="${p[1] ? "ok" : "bad"}" title="${esc(when(p[0]))} · ${p[2] != null ? p[2] + " ms · " : ""}${esc(p[3] || "")}"></i>`).join("")}</div>
      <div class="x-faint">${!m.enabled ? T("Paused") : m.last ? `${T("Last check")} ${ago(m.last[0])} · ${esc(m.last[3] || "")}` : T("Waiting for the first check…")}</div></div>`).join("")
      : `<div class="card-panel"><p class="x-empty">${T("No monitors yet. Add your router, NAS or web services.")}</p></div>`;
    $(".um-events").innerHTML = data.events.length ? `<table class="x-table">${data.events.map(e => { const m = ms.find(x => x.id === e.id);
      return `<tr><td>${when(e.time)}</td><td>${e.notice ? `<span class="x-badge warn">!</span>` : `<span class="x-badge ${e.ok ? "ok" : "bad"}">${e.ok ? T("up") : T("down")}</span>`}</td><td><b>${esc(m ? m.name : "?")}</b></td><td class="x-faint">${esc(e.msg)}</td></tr>`; }).join("")}</table>` : `<p class="hint-line">${T("No events yet.")}</p>`;
  }
  async function load() { try { data = await get("/api/x/uptime-monitor/status"); render(); } catch (e) { $(".um-err").textContent = e.message; } }
  function val() {
    return { id: edit, type: $(".um-type").value, name: $(".um-name").value, target: $(".um-target").value, interval: +$(".um-int").value, timeout: +$(".um-to").value,
      expect: $(".um-exp").value, keyword: $(".um-kw").value, ignore_tls: $(".um-tls").checked, notify: $(".um-notify").value, notify_format: $(".um-nf").value, enabled: $(".um-en").checked };
  }
  function form(m) {
    edit = m ? m.id : null; $(".um-form").hidden = false; $(".um-test-out").textContent = "";
    $(".um-type").value = m ? m.type : "http"; $(".um-name").value = m ? m.name : ""; $(".um-target").value = m ? m.target : ""; $(".um-int").value = m ? m.interval : 60;
    $(".um-to").value = m ? m.timeout : 10; $(".um-exp").value = m ? m.expect : "200-399"; $(".um-kw").value = m ? m.keyword : ""; $(".um-tls").checked = m ? m.ignore_tls : false;
    $(".um-notify").value = m ? m.notify : ""; $(".um-nf").value = m ? m.notify_format : "ntfy"; $(".um-en").checked = m ? m.enabled : true;
    vis(); $(".um-form").scrollIntoView({ behavior: "smooth" });
  }
  root.addEventListener("click", async e => {
    const t = e.target;
    if (t.dataset.ed) form(data.monitors.find(m => m.id === t.dataset.ed));
    if (t.dataset.del && confirm(T("Delete this monitor and its history?"))) { await post("/api/x/uptime-monitor/delete", { id: t.dataset.del }); load(); }
  });
  $(".um-type").addEventListener("change", vis);
  $(".um-new").addEventListener("click", () => form(null));
  $(".um-cancel").addEventListener("click", () => { $(".um-form").hidden = true; });
  $(".um-test").addEventListener("click", async () => {
    $(".um-test-out").textContent = T("Testing…");
    try { const j = await post("/api/x/uptime-monitor/test", { monitor: JSON.stringify(val()) }); $(".um-test-out").innerHTML = `<span class="x-badge ${j.ok ? "ok" : "bad"}">${j.ok ? T("up") : T("down")}</span> ${esc(j.msg)}${j.ms != null ? " · " + j.ms + " ms" : ""}`; }
    catch (err) { $(".um-test-out").innerHTML = `<span class="sn-err">${esc(err.message)}</span>`; }
  });
  $(".um-save").addEventListener("click", async () => {
    try { await post("/api/x/uptime-monitor/save", { monitor: JSON.stringify(val()) }); $(".um-form").hidden = true; setTimeout(load, 1500); load(); }
    catch (err) { window.Color.toast(err.message); }
  });
  load();
  setInterval(() => { if (!document.hidden) load(); }, 10000);
})();
