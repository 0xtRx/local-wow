// SSL Certificate Checker: certificate, chain, expiry and TLS details of a server, or a pasted PEM.
(() => {
  const { T, esc, post, lang } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack">
      <div class="x-tabs"><button type="button" class="tab-btn active" data-v="host">${T("Check a server")}</button><button type="button" class="tab-btn" data-v="pem">${T("Paste a certificate")}</button></div>
      <div class="sc-host x-row"><input type="text" class="fn-big sc-h" placeholder="example.com:443" spellcheck="false" style="flex:1">
        <select class="sc-tls"><option value="">${T("Direct TLS")}</option><option value="smtp">SMTP STARTTLS</option><option value="imap">IMAP STARTTLS</option><option value="ftp">FTP AUTH TLS</option></select>
        <button type="button" class="btn primary sc-go">${T("Check")}</button></div>
      <div class="sc-pem" hidden><textarea class="code-out sc-p" rows="8" placeholder="-----BEGIN CERTIFICATE-----"></textarea><div class="x-row"><button type="button" class="btn primary sc-go2">${T("Read certificate")}</button></div></div>
      <p class="sn-err sc-err"></p></div><div class="sc-out x-stack"></div></div>`;
  const $ = s => root.querySelector(s);
  const dt = s => new Date(s).toLocaleDateString(lang, { dateStyle: "medium" });
  const cn = dn => (/(?:^|,)CN=([^,]+)/.exec(dn) || [, dn])[1];
  function card(c, i) {
    const cls = c.expired || c.not_yet ? "bad" : c.days_left < 14 ? "bad" : c.days_left < 30 ? "warn" : "ok";
    return `<div class="card-panel"><h3>${i === 0 ? T("Certificate") : T("Chain certificate {n}", { n: i })}</h3><table class="vm-table">
      <tr><th>${T("Issued to")}</th><td><b>${esc(cn(c.subject))}</b><div class="x-faint x-mono">${esc(c.subject)}</div></td></tr>
      ${c.names.length ? `<tr><th>${T("Names (SAN)")}</th><td class="x-mono">${c.names.map(esc).join(", ")}</td></tr>` : ""}
      <tr><th>${T("Issued by")}</th><td>${esc(cn(c.issuer))}${c.self_signed ? ` <span class="x-badge warn">${T("self-signed")}</span>` : ""}</td></tr>
      <tr><th>${T("Valid")}</th><td>${dt(c.not_before)} – ${dt(c.not_after)} <span class="x-badge ${cls}">${c.expired ? T("expired") : c.not_yet ? T("not valid yet") : T("{n} days left", { n: c.days_left })}</span></td></tr>
      <tr><th>${T("Key")}</th><td>${esc(c.key)} · ${esc(c.signature)}</td></tr>
      <tr><th>${T("Serial number")}</th><td class="x-mono">${esc(c.serial)}</td></tr><tr><th>SHA-256</th><td class="x-mono" style="word-break:break-all">${esc(c.sha256)}</td></tr></table></div>`;
  }
  function show(j) {
    const leaf = j.chain[0];
    let head = "";
    if (!j.pasted) {
      const okAll = j.trusted && j.hostname_ok && !leaf.expired && leaf.days_left >= 14;
      head = `<div class="card-panel x-stack"><div class="x-row"><span class="x-dot ${okAll ? "ok" : j.trusted ? "warn" : "bad"}"></span><b style="font-size:18px">${esc(j.host)}:${j.port}</b></div>
        <div class="x-stats"><div class="x-stat"><b>${j.trusted ? "✓" : "✗"}</b><span>${j.trusted ? T("Trusted") : T("Not trusted")}</span></div>
        <div class="x-stat"><b>${j.hostname_ok ? "✓" : "✗"}</b><span>${j.hostname_ok ? T("Name matches") : T("Name does not match")}</span></div>
        <div class="x-stat"><b>${leaf.days_left}</b><span>${T("days left")}</span></div><div class="x-stat"><b>${esc(j.tls)}</b><span class="x-mono">${esc(j.cipher)}</span></div></div>
        ${j.error ? `<div class="x-note warn">${esc(j.error)}</div>` : ""}</div>`;
    }
    $(".sc-out").innerHTML = head + j.chain.map(card).join("");
  }
  async function go(data) {
    $(".sc-err").textContent = ""; $(".sc-out").innerHTML = `<p class="hint-line">${T("Checking…")}</p>`;
    try { show(await post("/api/x/ssl-checker/check", data)); } catch (e) { $(".sc-out").innerHTML = ""; $(".sc-err").textContent = e.message; }
  }
  root.querySelectorAll("[data-v]").forEach(b => b.addEventListener("click", () => {
    root.querySelectorAll("[data-v]").forEach(x => x.classList.toggle("active", x === b));
    $(".sc-host").hidden = b.dataset.v !== "host"; $(".sc-pem").hidden = b.dataset.v !== "pem";
  }));
  $(".sc-go").addEventListener("click", () => go({ host: $(".sc-h").value, starttls: $(".sc-tls").value }));
  $(".sc-h").addEventListener("keydown", e => { if (e.key === "Enter") $(".sc-go").click(); });
  $(".sc-go2").addEventListener("click", () => go({ pem: $(".sc-p").value }));
})();
