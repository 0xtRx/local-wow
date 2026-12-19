// DNS Lookup: records of a domain (or reverse lookup of an IP), asked by the local server.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SOA", "CAA", "SRV"];
  const SERVERS = [["", T("System default")], ["1.1.1.1", "Cloudflare 1.1.1.1"], ["8.8.8.8", "Google 8.8.8.8"], ["9.9.9.9", "Quad9 9.9.9.9"]];
  root.innerHTML = `
    <form class="card-panel dn-form">
      <div class="dn-row"><input type="text" class="fn-big dn-name" placeholder="example.com" spellcheck="false" autocapitalize="off">
        <button type="submit" class="btn primary">${T("Look up")}</button></div>
      <div class="ik-chips dn-types">${TYPES.map(t => `<label class="check"><input type="checkbox" value="${t}"${["A", "AAAA", "CNAME", "MX", "TXT", "NS"].includes(t) ? " checked" : ""}> ${t}</label>`).join("")}</div>
      <div class="opt"><label>${T("DNS server")}</label><select class="dn-server">${SERVERS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>
      <p class="hint-line">${T("Needs an internet connection. An IP address gives a reverse lookup (PTR).")}</p>
    </form>
    <p class="dn-status"></p>
    <div class="dn-out"></div>`;
  const $ = s => root.querySelector(s);
  $(".dn-name").value = localStorage.getItem("lw-dns") || "";
  $(".dn-form").addEventListener("submit", async e => {
    e.preventDefault();
    const name = $(".dn-name").value.trim();
    if (!name) return;
    localStorage.setItem("lw-dns", name);
    const fd = new FormData();
    fd.append("name", name); fd.append("server", $(".dn-server").value);
    fd.append("types", [...root.querySelectorAll(".dn-types input:checked")].map(i => i.value).join(",") || "A");
    $(".dn-status").className = "dn-status"; $(".dn-status").textContent = T("Asking the DNS server…"); $(".dn-out").innerHTML = "";
    try {
      const r = await fetch("/api/util/dns", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const found = Object.values(d.records).some(v => v.length);
      $(".dn-status").textContent = found ? `${d.name} · ${T("Server")}: ${d.server}` : T("No records found for {x}.", { x: d.name });
      $(".dn-out").innerHTML = Object.entries(d.records).filter(([, v]) => v.length).map(([t, v]) => `
        <div class="card-panel dn-card"><h3>${t}</h3><table class="vm-table">${v.map(x => `<tr><td><code>${K.esc(x.value)}</code></td>
          <td class="dn-ttl">${x.ttl != null ? `TTL ${x.ttl}s` : ""}</td><td><button type="button" class="fn-copy" data-v="${K.esc(x.value)}">⧉</button></td></tr>`).join("")}</table></div>`).join("");
      root.querySelectorAll(".fn-copy").forEach(b => b.addEventListener("click", () => window.Color.copy(b.dataset.v, b)));
    } catch (err) { $(".dn-status").className = "dn-status error-line"; $(".dn-status").textContent = err.message; }
  });
})();
