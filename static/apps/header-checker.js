// HTTP header & redirect checker.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="x-row"><input type="text" class="hc-url x-mono" placeholder="http://example.com" style="flex:1">
      <select class="hc-agent"><option value="desktop">${T("Desktop browser")}</option><option value="mobile">${T("Phone")}</option><option value="bot">Googlebot</option><option value="curl">curl</option></select>
      <select class="hc-m"><option>GET</option><option>HEAD</option></select><button type="button" class="btn primary hc-go">${T("Check")}</button></div>
      <label class="check"><input type="checkbox" class="hc-ins"> ${T("Ignore certificate errors (self-signed)")}</label><p class="sn-err hc-err"></p></div>
    <div class="hc-out x-stack" hidden></div></div>`;
  const $ = s => root.querySelector(s);
  const cls = s => s >= 500 ? "bad" : s >= 400 ? "bad" : s >= 300 ? "warn" : "ok";
  async function go() {
    $(".hc-err").textContent = ""; $(".hc-go").disabled = true;
    try {
      const j = await post("/api/x/header-checker/check", { url: $(".hc-url").value, agent: $(".hc-agent").value, method: $(".hc-m").value, insecure: $(".hc-ins").checked ? "1" : "" });
      $(".hc-out").hidden = false;
      $(".hc-out").innerHTML = `<div class="card-panel x-stack"><h3>${T("Redirect chain")} <span class="x-faint">· ${T("{n} steps, {ms} ms", { n: j.hops.length, ms: j.total_ms })}</span></h3>
        ${j.hops.map((h, i) => `<div class="hc-hop"><span class="hc-n">${i + 1}</span><div style="flex:1;min-width:0"><div class="x-mono hc-u">${esc(h.url)}</div>
          ${h.error ? `<div class="x-bad">${esc(T(h.error))}</div>` : `<div class="x-row x-faint"><span class="x-badge ${cls(h.status)}">${h.status} ${esc(h.reason)}</span>${h.ms} ms · ${esc(h.ip)} · ${esc(h.http)}${h.tls ? " · " + esc(h.tls) : ""}${h.loop ? ` <span class="x-badge bad">${T("redirect loop")}</span>` : ""}</div>
          <details><summary>${T("Headers")} (${h.headers.length})</summary><table class="x-table hc-h">${h.headers.map(([k, v]) => `<tr><td class="x-mono"><b>${esc(k)}</b></td><td class="x-mono">${esc(v)}</td></tr>`).join("")}</table></details>`}</div></div>`).join("")}</div>
        ${j.security.length ? `<div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1;margin:0">${T("Security headers")}</h3><span class="hc-grade g-${j.grade}">${j.grade}</span></div>
          <table class="x-table">${j.security.map(s => `<tr><td>${s.ok === null ? "–" : s.ok ? "✅" : "⚠️"}</td><td><b>${esc(s.header)}</b><div class="x-faint">${T(s.why)}</div></td><td class="x-mono x-faint hc-v">${esc(s.value || T("missing"))}</td></tr>`).join("")}</table>
          ${j.cookies.length ? `<h4>${T("Cookies")}</h4><table class="x-table"><tr><th>${T("Name")}</th><th>Secure</th><th>HttpOnly</th><th>SameSite</th></tr>${j.cookies.map(c => `<tr><td class="x-mono">${esc(c.name)}</td><td>${c.secure ? "✅" : "⚠️"}</td><td>${c.httponly ? "✅" : "–"}</td><td>${esc(c.samesite || "–")}</td></tr>`).join("")}</table>` : ""}
          ${j.leaks.length ? `<div class="x-note warn">${T("These headers reveal software versions:")} ${j.leaks.map(esc).join(" · ")}</div>` : ""}</div>` : ""}`;
    } catch (e) { $(".hc-err").textContent = e.message; }
    finally { $(".hc-go").disabled = false; }
  }
  $(".hc-go").addEventListener("click", go);
  $(".hc-url").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
})();
