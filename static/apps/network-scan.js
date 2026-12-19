// Network Device Scan: finds devices in the LAN with names, MAC addresses, makers and open ports.
(() => {
  const { T, esc, get, post, poll, ago } = window.LWX;
  const root = document.getElementById("app-root");
  const PORTS = { 22: "SSH", 53: "DNS", 80: "HTTP", 139: "NetBIOS", 443: "HTTPS", 445: "SMB", 5000: "5000", 8080: "8080" };
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack"><div class="x-row"><input type="text" class="ns-net x-mono" placeholder="192.168.1.0/24 · 192.168.1.10-50" spellcheck="false">
      <button type="button" class="btn primary ns-go">${T("Scan network")}</button></div><div class="ik-chips ns-nets"></div>
      <div class="x-progress ns-prog" hidden><div class="x-bar"><i style="width:0"></i></div><span class="x-faint"></span></div>
      <p class="hint-line">${T("The scan runs from the server. In Docker it needs network_mode: host to see your network.")}</p><p class="sn-err ns-err"></p></div>
    <div class="card-panel x-stack ns-out" hidden><div class="x-row"><b class="ns-sum" style="flex:1"></b><input type="search" class="ns-q" placeholder="${T("Filter")}"></div>
      <div class="x-scroll ns-table"></div><div class="ns-missing"></div></div>
    <div class="card-panel x-stack"><h3>${T("Scan history")}</h3><div class="ns-hist x-scroll"></div>
      <details class="ns-autobox"><summary>${T("Scan automatically")}</summary><div class="x-fields" style="margin-top:10px">
        <label>${T("Network or range")}<input type="text" class="ns-anet x-mono" placeholder="192.168.1.0/24"></label>
        <label>${T("Every")}<select class="ns-aevery"><option value="0">${T("off")}</option>${[1, 3, 6, 12, 24].map(h => `<option value="${h}">${h} h</option>`).join("")}</select></label>
        <label class="wide">${T("Notify about new devices (optional)")}<input type="text" class="ns-anotify" placeholder="https://ntfy.sh/my-topic"></label>
        <label>${T("Notification format")}<select class="ns-afmt"><option value="ntfy">ntfy / Gotify</option><option value="discord">Discord</option><option value="slack">Slack</option><option value="json">JSON</option></select></label></div>
        <button type="button" class="btn ghost ns-asave">${T("Save")}</button></details></div></div>`;
  const $ = s => root.querySelector(s);
  let res = null, hist = null;
  async function loadHist() {
    try { hist = await get("/api/x/network-scan/history"); } catch (_) { return; }
    const a = hist.auto;
    $(".ns-anet").value = a.network || ""; $(".ns-aevery").value = String(a.every_hours || 0); $(".ns-anotify").value = a.notify || ""; $(".ns-afmt").value = a.notify_format || "ntfy";
    $(".ns-hist").innerHTML = hist.history.length ? `<table class="x-table"><tr><th>${T("Time")}</th><th>${T("Network")}</th><th class="num">${T("Devices")}</th><th>${T("Changes")}</th></tr>
      ${hist.history.map((h, i) => { const nm = k => { const d = h.devices.find(x => x.key === k); return esc(d ? `${d.ip} ${d.name}` : k); };
        return `<tr><td>${new Date(h.time * 1000).toLocaleString()}</td><td class="x-mono">${esc(h.network)}</td><td class="num">${h.count}</td>
        <td>${h.new.map(k => `<span class="x-badge ok">+ ${nm(k)}</span>`).join(" ")} ${h.gone.map(k => `<span class="x-badge warn">− ${esc(k)}</span>`).join(" ")}${!h.new.length && !h.gone.length ? `<span class="x-faint">${i === hist.history.length - 1 ? T("first scan") : T("no changes")}</span>` : ""}</td></tr>`; }).join("")}</table>`
      : `<p class="x-faint">${T("Every scan is saved here, so you can see which devices came and went.")}</p>`;
    if (res) render();
  }
  loadHist();
  get("/api/x/network-scan/networks").then(j => {
    $(".ns-net").value = j.networks[0] || "";
    $(".ns-nets").innerHTML = j.networks.map(n => `<button type="button" class="tab-btn" data-n="${n}">${n}</button>`).join("");
  }).catch(e => { $(".ns-err").textContent = e.message; });
  function render() {
    const q = $(".ns-q").value.toLowerCase();
    const devs = res.devices.filter(d => !q || [d.ip, d.hostname, d.label, d.mac, d.vendor].join(" ").toLowerCase().includes(q));
    $(".ns-sum").textContent = T("{n} devices in {net}", { n: res.devices.length, net: res.network }) + (res.devices.some(d => d.new) ? " · " + T("{n} new", { n: res.devices.filter(d => d.new).length }) : "");
    $(".ns-table").innerHTML = `<table class="x-table"><tr><th>IP</th><th>${T("Name")}</th><th>MAC</th><th>${T("Maker")}</th><th>${T("Open ports")}</th><th class="num">Ping</th><th></th></tr>
      ${devs.map(d => `<tr><td class="x-mono"><b>${esc(d.ip)}</b></td>
        <td><input type="text" class="ns-label" data-k="${esc(d.key)}" value="${esc(d.label)}" placeholder="${esc(d.hostname || T("Give it a name"))}">
          ${d.new ? `<span class="x-badge new">${T("new")}</span>` : ""}${d.this_server ? `<span class="x-badge">${T("this server")}</span>` : ""}${d.hostname && d.label ? `<div class="x-faint">${esc(d.hostname)}</div>` : ""}</td>
        <td class="x-mono">${esc(d.mac || "–")}</td><td class="x-faint">${esc(d.vendor === "(private address)" ? T("random (private) address") : d.vendor)}</td>
        <td>${d.ports.map(p => `${[80, 443, 8080, 5000].includes(p) ? `<a href="${p === 443 ? "https" : "http"}://${d.ip}${[80, 443].includes(p) ? "" : ":" + p}" target="_blank" rel="noopener" class="x-badge">${PORTS[p] || p}</a>` : `<span class="x-badge">${PORTS[p] || p}</span>`}`).join(" ")}</td>
        <td class="num">${d.ms != null ? Math.round(d.ms) + " ms" : ""}${hist && hist.scans > 1 && hist.presence[d.key] ? `<div class="x-faint" title="${T("Seen in this many of the last scans")}">${hist.presence[d.key]}/${hist.scans}</div>` : ""}</td>
        <td>${d.mac && !d.vendor.startsWith("(") ? `<button class="x-icon-btn" data-wol="${esc(d.mac)}" data-name="${esc(d.label || d.hostname || d.ip)}" data-ip="${esc(d.ip)}">${T("Add to Wake-on-LAN")}</button>` : ""}</td></tr>`).join("")}</table>`;
    $(".ns-missing").innerHTML = res.missing.length ? `<details><summary class="x-muted">${T("Seen before, not found now ({n})", { n: res.missing.length })}</summary>
      <table class="x-table">${res.missing.map(m => `<tr class="dim"><td class="x-mono">${esc(m.ip)}</td><td>${esc(m.label || m.hostname || "")}</td><td class="x-mono">${esc(m.key)}</td><td>${T("last seen")} ${ago(m.last_seen)}</td>
      <td><button class="x-icon-btn danger" data-forget="${esc(m.key)}">${T("Forget")}</button></td></tr>`).join("")}</table></details>` : "";
  }
  async function scan() {
    $(".ns-err").textContent = ""; $(".ns-go").disabled = true; $(".ns-prog").hidden = false;
    try {
      const j = await post("/api/x/network-scan/scan", { network: $(".ns-net").value });
      res = await poll(`/api/x/network-scan/job/${j.job}`, s => { $(".ns-prog i").style.width = (s.progress * 100) + "%"; $(".ns-prog span").textContent = s.note || T("Scanning…"); });
      $(".ns-out").hidden = false; render(); loadHist();
    } catch (e) { $(".ns-err").textContent = e.message; }
    finally { $(".ns-go").disabled = false; $(".ns-prog").hidden = true; }
  }
  $(".ns-go").addEventListener("click", scan);
  $(".ns-net").addEventListener("keydown", e => { if (e.key === "Enter") scan(); });
  $(".ns-q").addEventListener("input", render);
  root.addEventListener("click", async e => {
    const t = e.target;
    if (t.dataset.n) $(".ns-net").value = t.dataset.n;
    if (t.dataset.wol) {
      const devs = JSON.parse(localStorage.getItem("lw-wol") || "[]");
      if (!devs.some(d => (d.mac || "").toUpperCase() === t.dataset.wol)) { devs.push({ name: t.dataset.name, mac: t.dataset.wol, bc: "255.255.255.255", port: 9 }); localStorage.setItem("lw-wol", JSON.stringify(devs)); }
      window.Color.toast(T("Added to Wake-on-LAN."));
    }
    if (t.closest(".ns-asave")) {
      try { await post("/api/x/network-scan/auto", { network: $(".ns-anet").value, every_hours: $(".ns-aevery").value, notify: $(".ns-anotify").value, notify_format: $(".ns-afmt").value }); window.Color.toast(T("Saved.")); }
      catch (err) { window.Color.toast(err.message); }
    }
    if (t.dataset.forget) { await post("/api/x/network-scan/label", { key: t.dataset.forget, forget: "1" }); res.missing = res.missing.filter(m => m.key !== t.dataset.forget); render(); }
  });
  root.addEventListener("change", e => { if (e.target.classList.contains("ns-label")) post("/api/x/network-scan/label", { key: e.target.dataset.k, label: e.target.value }).then(() => window.Color.toast(T("Saved."))); });
})();
