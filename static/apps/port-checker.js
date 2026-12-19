// Port Checker: asks the server to try TCP connections to a host.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const PRESETS = [["22,80,443", T("Web server")], ["21,22,23,25,53,80,110,143,443,445,3389", T("Common")], ["3306,5432,6379,27017,1433", T("Databases")], ["139,445,548,2049,5000,5001,8080,8443,9000", "NAS"], ["1-1024", T("All well-known (1-1024)")]];
  root.innerHTML = `
    <div class="card-panel">
      <div class="dn-row"><input type="text" class="fn-big pc-host" placeholder="192.168.1.1" spellcheck="false"><input type="text" class="fn-big pc-ports" value="22,80,443" spellcheck="false"><button type="button" class="btn primary pc-go">${T("Check")}</button></div>
      <div class="ik-chips">${PRESETS.map(([p, n]) => `<button type="button" class="tab-btn" data-p="${p}">${n}</button>`).join("")}</div>
      <p class="hint-line">${T("The check runs from the LocalWOW server, not from your computer. Up to 1024 ports at once.")}</p>
      <p class="sn-err pc-err"></p>
    </div>
    <div class="card-panel pc-out" hidden></div>`;
  const $ = s => root.querySelector(s);
  async function go() {
    $(".pc-err").textContent = ""; const btn = $(".pc-go"); btn.disabled = true; btn.textContent = T("Checking…");
    const fd = new FormData(); fd.append("host", $(".pc-host").value.trim()); fd.append("ports", $(".pc-ports").value);
    try {
      const j = await (await fetch("/api/util/ports", { method: "POST", body: fd })).json();
      if (j.error) { $(".pc-err").textContent = j.error; return; }
      const open = j.results.filter(x => x.state === "open"), many = j.results.length > 40;
      const shown = many ? open : j.results;
      const label = { open: T("open"), closed: T("closed"), filtered: T("no answer") };
      $(".pc-out").hidden = false;
      $(".pc-out").innerHTML = `<h3>${K.esc(j.host)}${j.address !== j.host ? ` <small>(${K.esc(j.address)})</small>` : ""} · ${T("{a} of {b} ports open", { a: open.length, b: j.results.length })}</h3>
        ${shown.length ? `<table class="vm-table pc-table"><tr><th>${T("Port")}</th><th>${T("State")}</th><th>${T("Service")}</th><th>${T("Time")}</th></tr>
        ${shown.map(x => `<tr><td><b>${x.port}</b></td><td><span class="pc-st ${x.state}">${label[x.state]}</span></td><td>${K.esc(x.service || "")}</td><td>${x.ms != null ? x.ms + " ms" : ""}</td></tr>`).join("")}</table>` : `<p class="hint-line">${T("No open ports found.")}</p>`}
        ${many ? `<p class="hint-line">${T("Only open ports are listed.")}</p>` : ""}
        <p class="hint-line">${T("“No answer” usually means a firewall drops the connection.")}</p>`;
    } finally { btn.disabled = false; btn.textContent = T("Check"); }
  }
  root.querySelectorAll("[data-p]").forEach(b => b.addEventListener("click", () => { $(".pc-ports").value = b.dataset.p; }));
  $(".pc-go").addEventListener("click", go);
  root.querySelectorAll(".pc-host, .pc-ports").forEach(i => i.addEventListener("keydown", e => { if (e.key === "Enter") go(); }));
  $(".pc-host").value = location.hostname;
})();
