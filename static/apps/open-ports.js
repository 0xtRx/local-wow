// Open ports overview: which programs listen where, and whether the network can reach them.
(() => {
  const { T, esc, get } = window.LWX;
  const root = document.getElementById("app-root");
  let ports = [], show = "network";
  root.innerHTML = `<div class="card-panel x-stack"><div class="x-row"><div class="x-tabs op-f"><button type="button" data-s="network" class="active">${T("Reachable from the network")}</button><button type="button" data-s="all">${T("All")}</button><button type="button" data-s="local">${T("Only this server")}</button></div>
    <input type="search" class="op-q" placeholder="${T("Filter by port or program")}" style="flex:1;min-width:160px"><button type="button" class="btn ghost small op-reload">↻ ${T("Refresh")}</button></div>
    <div class="x-stats op-stats"></div><div class="op-note"></div><div class="x-scroll op-table"></div>
    <p class="x-faint" style="margin:0">${T("“All interfaces” means every device in your network (and the internet, if your router forwards the port) can try to connect. Close what you don't need or bind it to 127.0.0.1.")}</p></div>`;
  const $ = s => root.querySelector(s);
  async function load() {
    try { const j = await get("/api/x/open-ports/"); ports = j.ports; $(".op-note").innerHTML = j.note ? `<div class="x-note warn">${esc(T(j.note))}</div>` : ""; render(); }
    catch (e) { $(".op-table").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  function render() {
    const q = $(".op-q").value.toLowerCase();
    const rows = ports.filter(p => (show === "all" || (show === "local" ? p.scope === "local" : p.scope !== "local")) && (!q || `${p.port} ${p.process} ${p.service}`.toLowerCase().includes(q)));
    $(".op-stats").innerHTML = `<div class="x-stat"><b>${ports.filter(p => p.scope !== "local").length}</b><span>${T("Reachable from the network")}</span></div><div class="x-stat"><b>${ports.filter(p => p.scope === "local").length}</b><span>${T("Only this server")}</span></div><div class="x-stat"><b class="${ports.some(p => p.risky) ? "x-bad" : ""}">${ports.filter(p => p.risky).length}</b><span>${T("Worth a look")}</span></div>`;
    $(".op-table").innerHTML = `<table class="x-table"><tr><th>${T("Port")}</th><th>${T("Protocol")}</th><th>${T("Service")}</th><th>${T("Program")}</th><th>${T("Listens on")}</th></tr>${rows.map(p => `<tr><td><b>${p.port}</b></td><td>${p.proto.toUpperCase()}</td><td>${esc(T(p.service) || "–")}${p.risky ? ` <span class="x-badge warn" title="${T("Often attacked or unencrypted. Make sure it is not open to the internet.")}">⚠</span>` : ""}</td><td>${esc(p.process || "–")}${p.pid ? ` <span class="x-faint">(${p.pid})</span>` : ""}</td>
      <td>${p.scope === "local" ? `<span class="x-badge ok">${T("only this server")}</span>` : p.scope === "all" ? `<span class="x-badge warn">${T("all interfaces")}</span>` : `<span class="x-badge">${esc(p.address)}</span>`}</td></tr>`).join("") || `<tr><td colspan="5" class="x-faint">${T("Nothing found.")}</td></tr>`}</table>`;
  }
  root.addEventListener("click", e => { const f = e.target.closest("[data-s]"); if (f) { show = f.dataset.s; root.querySelectorAll(".op-f button").forEach(b => b.classList.toggle("active", b === f)); render(); } if (e.target.closest(".op-reload")) load(); });
  $(".op-q").addEventListener("input", render);
  load();
})();
