// WHOIS lookup and a watch list for domain and SSL certificate expiry.
(() => {
  const { T, esc, get, post, when } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-tabs dw-tabs"><button type="button" data-t="watch" class="active">${T("Watch list")}</button><button type="button" data-t="whois">${T("WHOIS lookup")}</button></div>
    <div class="dw-watch x-stack">
      <div class="card-panel x-stack"><div class="x-fields"><label>${T("Domain or host")}<input type="text" class="dw-d" placeholder="example.com"></label>
        <label>${T("Warn this many days before")}<input type="number" class="dw-w" value="21" min="1"></label>
        <label>${T("Notify (optional)")}<input type="url" class="dw-n" placeholder="https://ntfy.sh/my-topic"></label>
        <label>${T("Notification format")}<select class="dw-nf"><option value="ntfy">ntfy</option><option value="discord">Discord</option><option value="slack">Slack</option><option value="json">JSON</option></select></label>
        <label class="check"><input type="checkbox" class="dw-ssl" checked> ${T("SSL certificate")}</label><label class="check"><input type="checkbox" class="dw-who" checked> ${T("Domain registration (WHOIS)")}</label></div>
        <div class="x-row"><button type="button" class="btn primary dw-add">${T("Add and check")}</button><span class="x-faint">${T("Checked twice a day by the server.")}</span></div></div>
      <div class="card-panel x-scroll dw-list"></div></div>
    <div class="dw-whois x-stack" hidden><div class="card-panel x-row"><input type="text" class="dw-q" placeholder="example.com" style="flex:1"><button type="button" class="btn primary dw-look">${T("Look up")}</button></div><div class="dw-res"></div></div>`;
  const $ = s => root.querySelector(s);
  const days = (n, err) => n == null ? `<span class="x-badge" title="${esc(err || "")}">${err ? "⚠ " + T("error") : "–"}</span>` : `<span class="x-badge ${n < 0 ? "bad" : n <= 21 ? "warn" : "ok"}">${n < 0 ? T("expired") : T("{n} days", { n })}</span>`;
  async function list() {
    const { items } = await get("/api/x/domain-watch/list");
    $(".dw-list").innerHTML = items.length ? `<table class="x-table"><tr><th>${T("Domain")}</th><th>${T("SSL certificate")}</th><th>${T("Domain registration")}</th><th>${T("Checked")}</th><th></th></tr>${items.map(i => { const r = i.result || {}; return `<tr><td><b>${esc(i.domain)}</b>${i.port !== 443 ? `<span class="x-faint">:${i.port}</span>` : ""}<div class="x-faint">${esc(r.registrar || "")}</div></td>
      <td>${i.ssl ? `${days(r.ssl_days, r.ssl_error)} <span class="x-faint">${esc(r.ssl_expires || "")}</span>${r.ssl_trusted === false ? ` <span class="x-badge bad">${T("Not trusted")}</span>` : ""}` : "–"}</td>
      <td>${i.whois ? `${days(r.domain_days, r.whois_error)} <span class="x-faint">${esc(r.domain_expires || "")}</span>` : "–"}</td>
      <td class="x-faint">${r.checked ? when(r.checked) : "–"}</td><td style="white-space:nowrap"><button type="button" class="x-icon-btn" data-chk="${i.id}" title="${T("Check now")}">↻</button><button type="button" class="x-icon-btn danger" data-del="${i.id}">✕</button></td></tr>`; }).join("")}</table>`
      : `<div class="x-empty">${T("Add your domains to get a warning before a certificate or the domain itself runs out.")}</div>`;
  }
  async function whois() {
    const out = $(".dw-res"); out.innerHTML = `<div class="x-empty">${T("Looking up…")}</div>`;
    try {
      const w = await post("/api/x/domain-watch/whois", { domain: $(".dw-q").value });
      out.innerHTML = `<div class="card-panel x-stack"><div class="x-row"><h3 style="margin:0;flex:1">${esc(w.domain)}</h3>${w.available ? `<span class="x-badge ok">${T("looks available")}</span>` : days(w.days_left)}</div>
        <table class="x-table"><tr><td>${T("Registrar")}</td><td>${esc(w.registrar || "–")}</td></tr><tr><td>${T("Registered")}</td><td>${esc(w.created || "–")}</td></tr><tr><td>${T("Expires")}</td><td>${esc(w.expires || "–")}</td></tr><tr><td>${T("Updated")}</td><td>${esc(w.updated || "–")}</td></tr>
        <tr><td>${T("Name servers")}</td><td>${w.nameservers.map(esc).join("<br>") || "–"}</td></tr><tr><td>${T("Status")}</td><td>${w.status.map(esc).join(", ") || "–"}</td></tr><tr><td>${T("Source")}</td><td>${esc(w.source)}</td></tr></table>
        <details><summary>${T("Full answer")}</summary><pre class="x-term" style="white-space:pre-wrap;max-height:420px;overflow:auto">${esc(w.raw)}</pre></details></div>`;
    } catch (e) { out.innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  root.addEventListener("click", async e => {
    const t = e.target.closest("[data-t]");
    if (t) { root.querySelectorAll(".dw-tabs button").forEach(b => b.classList.toggle("active", b === t)); $(".dw-watch").hidden = t.dataset.t !== "watch"; $(".dw-whois").hidden = t.dataset.t !== "whois"; }
    if (e.target.closest(".dw-add")) {
      const b = e.target.closest(".dw-add"); b.disabled = true;
      try { await post("/api/x/domain-watch/save", { item: { domain: $(".dw-d").value, warn_days: +$(".dw-w").value, notify: $(".dw-n").value, notify_format: $(".dw-nf").value, ssl: $(".dw-ssl").checked, whois: $(".dw-who").checked } }); $(".dw-d").value = ""; list(); }
      catch (err) { window.Color.toast(err.message); } b.disabled = false;
    }
    const c = e.target.closest("[data-chk]"); if (c) { c.textContent = "…"; try { await post("/api/x/domain-watch/check", { id: c.dataset.chk }); } catch (err) { window.Color.toast(err.message); } list(); }
    const d = e.target.closest("[data-del]"); if (d && confirm(T("Remove this domain from the list?"))) { await post("/api/x/domain-watch/delete", { id: d.dataset.del }); list(); }
    if (e.target.closest(".dw-look")) whois();
  });
  $(".dw-q").addEventListener("keydown", e => { if (e.key === "Enter") whois(); });
  list().catch(e => { $(".dw-list").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
