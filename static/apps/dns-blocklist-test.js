// DNS blocklist tester: asks your Pi-hole / AdGuard Home for known ad and tracker domains.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  const GROUPS = { ads: "Ads", trackers: "Trackers", telemetry: "Telemetry", malware: "Malware and phishing tests", allowed: "Normal sites (should work)", own: "Your domains" };
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="x-fields">
      <label>${T("DNS server (IP of your Pi-hole or AdGuard Home)")}<input type="text" class="db-srv x-mono" placeholder="192.168.1.2"></label>
      <div class="wide db-groups">${Object.entries(GROUPS).filter(([k]) => k !== "own").map(([k, l]) => `<label class="check"><input type="checkbox" value="${k}" checked> ${T(l)}</label>`).join("")}</div>
      <label class="wide">${T("Your own domains to test (optional)")}<textarea class="db-own x-mono" rows="3" placeholder="example-tracker.com&#10;ads.example.net"></textarea></label></div>
      <div class="x-row"><button type="button" class="btn primary db-go">${T("Test")}</button><span class="x-faint db-note"></span></div></div>
    <div class="db-out x-stack" hidden><div class="x-stats db-sum"></div><div class="card-panel x-scroll db-table"></div></div></div>`;
  const $ = s => root.querySelector(s);
  $(".db-srv").value = localStorage.getItem("lw-dns-srv") || "";
  const LABEL = { blocked: ["ok", "blocked"], allowed: ["warn", "not blocked"], nxdomain: ["", "does not exist"], timeout: ["bad", "no answer"], "no-address": ["", "no address"] };
  $(".db-go").addEventListener("click", async () => {
    localStorage.setItem("lw-dns-srv", $(".db-srv").value.trim());
    $(".db-go").disabled = true; $(".db-note").textContent = T("Asking the DNS server…");
    try {
      const groups = [...root.querySelectorAll(".db-groups input:checked")].map(i => i.value).join(",");
      const j = await post("/api/x/dns-blocklist-test/run", { server: $(".db-srv").value.trim(), groups, domains: $(".db-own").value });
      const bad = j.rows.filter(r => r.group !== "allowed"), blocked = bad.filter(r => r.result === "blocked").length, okSites = j.rows.filter(r => r.group === "allowed");
      const pct = bad.length ? Math.round(blocked / bad.length * 100) : 0;
      $(".db-sum").innerHTML = `<div class="x-stat"><b class="${pct >= 80 ? "x-ok" : pct >= 50 ? "x-warn" : "x-bad"}">${pct} %</b><span>${T("of the test domains blocked")}</span></div>
        <div class="x-stat"><b>${blocked} / ${bad.length}</b><span>${T("blocked")}</span></div>
        ${okSites.length ? `<div class="x-stat"><b class="${okSites.some(r => r.result === "blocked") ? "x-bad" : "x-ok"}">${okSites.filter(r => r.result === "allowed").length} / ${okSites.length}</b><span>${T("normal sites work")}</span></div>` : ""}`;
      const groupsSeen = [...new Set(j.rows.map(r => r.group))];
      $(".db-table").innerHTML = groupsSeen.map(g => { const rows = j.rows.filter(r => r.group === g);
        return `<h4>${T(GROUPS[g])} <span class="x-faint">${rows.filter(r => r.result === "blocked").length}/${rows.length}</span></h4><table class="x-table"><tr><th>${T("Domain")}</th><th>${T("Result")}</th><th>${T("Answer")}</th><th class="num">ms</th></tr>
        ${rows.map(r => { const [cls, txt] = LABEL[r.result] || ["", r.result]; const want = g === "allowed" ? (r.result === "allowed" ? "ok" : "bad") : cls;
          return `<tr><td class="x-mono">${esc(r.domain)}</td><td><span class="x-badge ${want}">${T(txt)}</span></td><td class="x-faint x-mono">${esc(r.answer)}</td><td class="num">${r.ms ?? "–"}</td></tr>`; }).join("")}</table>`; }).join("");
      $(".db-out").hidden = false; $(".db-note").textContent = "";
    } catch (e) { $(".db-note").textContent = e.message; }
    finally { $(".db-go").disabled = false; }
  });
})();
