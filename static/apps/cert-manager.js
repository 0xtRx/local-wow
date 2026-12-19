// Certificate manager: your own root CA and HTTPS certificates for devices in your network.
(() => {
  const { T, esc, get, post, when } = window.LWX;
  const root = document.getElementById("app-root");
  let cas = [], cur = null;
  root.innerHTML = `<div class="x-split cm-wrap"><div class="card-panel x-stack cm-side"><h4>${T("Your CAs")}</h4><div class="cm-cas x-stack"></div>
      <details class="cm-newca"><summary class="btn ghost small">+ ${T("New CA")}</summary><div class="x-fields" style="margin-top:10px">
        <label class="wide">${T("Name")}<input type="text" class="cm-n" value="Home Lab Root CA"></label><label>${T("Organization (optional)")}<input type="text" class="cm-o"></label>
        <label>${T("Country (2 letters)")}<input type="text" class="cm-c" maxlength="2"></label><label>${T("Valid for (years)")}<input type="number" class="cm-y" value="10" min="1" max="30"></label>
        <label>${T("Key")}<select class="cm-k"><option value="ec">ECDSA P-256</option><option value="rsa4096">RSA 4096</option></select></label></div>
        <button type="button" class="btn primary cm-mkca">${T("Create CA")}</button></details></div>
    <div class="x-stack cm-main"></div></div>`;
  const $ = s => root.querySelector(s);
  const dl = (path, extra = "") => `/api/x/cert-manager/${cur.id}/${path}${extra}`;
  async function load(sel) {
    cas = (await get("/api/x/cert-manager/list")).cas;
    cur = cas.find(c => c.id === (sel || cur?.id)) || cas[0] || null;
    $(".cm-newca").open = !cas.length;
    $(".cm-cas").innerHTML = cas.map(c => `<button type="button" class="cm-ca${c === cur ? " on" : ""}" data-ca="${c.id}"><b>🔐 ${esc(c.name)}</b><small>${T("{n} certificates", { n: c.certs.length })}</small></button>`).join("") || `<p class="x-faint">${T("Create a CA first. It signs all your certificates.")}</p>`;
    render();
  }
  function days(d) { return `<span class="x-badge ${d < 0 ? "bad" : d < 30 ? "warn" : "ok"}">${d < 0 ? T("expired") : T("{n} days", { n: d })}</span>`; }
  function render() {
    if (!cur) { $(".cm-main").innerHTML = `<div class="card-panel x-empty">${T("A CA (certificate authority) is your own root certificate. Install it once on your PCs and phones, and every certificate it signs is trusted, without browser warnings.")}</div>`; return; }
    const i = cur.info;
    $(".cm-main").innerHTML = `<div class="card-panel x-stack"><div class="x-row"><b class="cm-title" style="flex:1">🔐 ${esc(cur.name)}</b><a class="btn primary small" href="${dl("ca.crt")}">⬇ ${T("Root certificate (.crt)")}</a><button type="button" class="btn ghost small cm-delca">${T("Delete")}</button></div>
        <div class="x-faint">${esc(i.subject)} · ${T("valid until {d}", { d: when(i.not_after) })} ${days(i.days_left)}</div><div class="x-mono x-faint cm-fp">SHA-256 ${esc(i.sha256)}</div>
        <details><summary>${T("How to install the root certificate")}</summary><ul class="cm-howto">
          <li><b>Windows:</b> ${T("double-click the .crt › Install certificate › Local machine › Trusted Root Certification Authorities.")}</li>
          <li><b>Ubuntu/Debian:</b> <code>sudo cp root-ca.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates</code></li>
          <li><b>macOS:</b> ${T("open it in Keychain Access, then set “Always Trust”.")}</li>
          <li><b>Android:</b> ${T("Settings › Security › Encryption & credentials › Install a certificate › CA certificate.")}</li>
          <li><b>iPhone:</b> ${T("open the file, install the profile, then turn it on under Settings › General › About › Certificate Trust Settings.")}</li>
          <li><b>Firefox:</b> ${T("Settings › Certificates › View certificates › Authorities › Import (or set security.enterprise_roots.enabled).")}</li></ul></details></div>
      <div class="card-panel x-stack"><h4>${T("New certificate")}</h4><div class="x-fields">
        <label>${T("Main name")}<input type="text" class="cm-cn" placeholder="nas.home.lan"></label>
        <label class="wide">${T("More names and IP addresses (space separated)")}<input type="text" class="cm-sans" placeholder="nas 192.168.1.10 *.home.lan"></label>
        <label>${T("Valid for (days)")}<input type="number" class="cm-days" value="397" min="1" max="3650"></label>
        <label>${T("Use")}<select class="cm-use"><option value="server">${T("Web server (HTTPS)")}</option><option value="client">${T("Client login")}</option><option value="both">${T("Both")}</option></select></label>
        <label>${T("Key")}<select class="cm-key"><option value="ec">ECDSA P-256</option><option value="rsa2048">RSA 2048</option><option value="rsa4096">RSA 4096</option></select></label></div>
        <details><summary>${T("Or sign a certificate request (CSR) from the device")}</summary><textarea class="cm-csr x-mono" rows="5" placeholder="-----BEGIN CERTIFICATE REQUEST-----"></textarea></details>
        <div class="x-row"><button type="button" class="btn primary cm-issue">${T("Create certificate")}</button><span class="x-faint">${T("Apple devices accept at most 398 days.")}</span></div></div>
      <div class="card-panel x-stack"><div class="x-row"><h4 style="flex:1;margin:0">${T("Certificates")}</h4><label class="x-row x-faint">${T("PFX password")}<input type="password" class="cm-pfxpw" style="width:160px"></label></div>
        ${cur.certs.length ? `<div class="x-scroll"><table class="x-table"><tr><th>${T("Name")}</th><th>${T("Names and IPs")}</th><th>${T("Expires")}</th><th>${T("Download")}</th><th></th></tr>
        ${cur.certs.map(c => `<tr><td><b>${esc(c.cn)}</b>${c.from_csr ? ` <span class="x-badge">CSR</span>` : ""}</td><td class="x-faint">${c.sans.map(esc).join(", ")}</td><td>${when(c.not_after)} ${days(c.days_left)}</td>
          <td class="cm-dls"><a href="${dl(c.id + ".crt")}">.crt</a>${c.has_key ? `<a href="${dl(c.id + ".key")}">.key</a>` : ""}<a href="${dl(c.id + ".fullchain.pem")}">fullchain</a>${c.has_key ? `<a href="#" data-pfx="${c.id}">.pfx</a>` : ""}</td>
          <td><button type="button" class="x-icon-btn" data-del="${c.id}" title="${T("Delete")}">✕</button></td></tr>`).join("")}</table></div>` : `<p class="x-faint">${T("No certificates yet.")}</p>`}
        <p class="x-faint">${T("Nginx and Caddy want the full chain and the key, Windows and IIS the PFX.")}</p></div>`;
  }
  root.addEventListener("click", async e => {
    const c = e.target.closest("[data-ca]"); if (c) { cur = cas.find(x => x.id === c.dataset.ca); load(cur.id); return; }
    try {
      if (e.target.closest(".cm-mkca")) { const r = await post("/api/x/cert-manager/create-ca", { name: $(".cm-n").value, org: $(".cm-o").value, country: $(".cm-c").value, years: $(".cm-y").value, kind: $(".cm-k").value }); load(r.ca.id); }
      if (e.target.closest(".cm-issue")) {
        await post("/api/x/cert-manager/issue", { ca: cur.id, cn: $(".cm-cn").value, sans: $(".cm-sans").value, days: $(".cm-days").value, usage: $(".cm-use").value, kind: $(".cm-key").value, csr_text: $(".cm-csr").value.trim() });
        window.Color.toast(T("Certificate created.")); load();
      }
      const p = e.target.closest("[data-pfx]"); if (p) {
        e.preventDefault();
        const f = Object.assign(document.createElement("form"), { method: "post", action: dl(p.dataset.pfx + ".pfx") });
        f.appendChild(Object.assign(document.createElement("input"), { type: "hidden", name: "password", value: $(".cm-pfxpw").value }));
        document.body.appendChild(f); f.submit(); f.remove();
      }
      const d = e.target.closest("[data-del]"); if (d && confirm(T("Delete this certificate?"))) { await post("/api/x/cert-manager/delete", { ca: cur.id, cert: d.dataset.del }); load(); }
      if (e.target.closest(".cm-delca") && confirm(T("Delete this CA and all its certificates? Devices that trust it keep trusting it until you remove it there."))) { await post("/api/x/cert-manager/delete", { ca: cur.id }); cur = null; load(); }
    } catch (err) { window.Color.toast(err.message); }
  });
  load().catch(e => { $(".cm-main").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
