// Certificate expiry calendar: hosts, local CA certificates, uploaded files and server folders in one view.
(() => {
  const { T, esc, get, post, upload, lang, folderPicker } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack">
    <div class="x-stats cc-stats"></div>
    <div class="cc-main">
      <div class="card-panel x-stack"><div class="x-row cc-nav"><button type="button" class="btn ghost small cc-prev">‹</button><b class="cc-month"></b><button type="button" class="btn ghost small cc-next">›</button><button type="button" class="btn ghost small cc-today">${T("Today")}</button></div>
        <div class="cc-cal"></div></div>
      <div class="card-panel x-stack cc-side">
        <h3>${T("Add certificates")}</h3>
        <div class="x-tabs cc-tabs"><button type="button" class="tab-btn active" data-t="host">${T("Website / host")}</button><button type="button" class="tab-btn" data-t="file">${T("File")}</button><button type="button" class="tab-btn" data-t="folder">${T("Server folder")}</button></div>
        <div class="cc-add" data-t="host"><div class="x-fields"><label>${T("Host")} <input type="text" class="cc-host" placeholder="nas.local:5001"></label><label>${T("Name (optional)")} <input type="text" class="cc-label"></label>
          <label>${T("Protocol")} <select class="cc-proto"><option value="">HTTPS / TLS</option><option value="smtp">SMTP STARTTLS</option><option value="imap">IMAP STARTTLS</option><option value="ftp">FTP AUTH TLS</option></select></label></div>
          <button type="button" class="btn primary cc-add-host">${T("Add and check")}</button></div>
        <div class="cc-add" data-t="file" hidden><label class="btn ghost">${T("Choose .pem / .crt files")}<input type="file" class="cc-files" accept=".pem,.crt,.cer,.der" multiple hidden></label>
          <textarea class="cc-pem" rows="4" placeholder="-----BEGIN CERTIFICATE-----"></textarea><button type="button" class="btn ghost cc-add-pem">${T("Add pasted certificate")}</button></div>
        <div class="cc-add" data-t="folder" hidden><div class="cc-fp"></div><button type="button" class="btn ghost cc-scan">${T("Scan folder")}</button>
          <p class="x-faint">${T("Finds .pem, .crt and .cer files, e.g. in /etc/letsencrypt/live (add it to host_tools.folders).")}</p></div>
        <p class="sn-err cc-err"></p>
        <h3>${T("Calendar feed")}</h3>
        <p class="x-faint">${T("Subscribe in Outlook, Thunderbird or your phone. You get a reminder 14 days before each expiry.")}</p>
        <div class="x-row"><input type="text" class="cc-feed x-mono" readonly><button type="button" class="btn ghost small cc-copy">${T("Copy")}</button></div>
        <div class="x-row"><a class="btn ghost small" href="/api/x/cert-calendar/calendar.ics">⬇ ${T("Download .ics")}</a><button type="button" class="btn ghost small cc-newtok">${T("New secret link")}</button></div>
      </div></div>
    <div class="card-panel x-stack"><div class="x-row"><h3 style="margin:0;flex:1">${T("All certificates")}</h3><button type="button" class="btn ghost small cc-recheck">↻ ${T("Check hosts now")}</button></div><div class="cc-list x-scroll"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let entries = [], month = new Date(); month.setDate(1);
  const SRC = { host: "🌐", ca: "🔐", file: "📄", folder: "📁" };
  const cls = d => d == null ? "" : d < 0 ? "bad" : d <= 14 ? "bad" : d <= 30 ? "warn" : "ok";
  const day = ts => new Date(ts * 1000).toLocaleDateString(lang, { dateStyle: "medium" });
  function render() {
    const n = f => entries.filter(f).length;
    $(".cc-stats").innerHTML = [[entries.length, "Certificates"], [n(e => e.days_left != null && e.days_left < 0), "Expired"], [n(e => e.days_left != null && e.days_left >= 0 && e.days_left <= 30), "Expire within 30 days"], [n(e => e.error), "Problems"]]
      .map(([v, l]) => `<div class="x-stat"><b>${v}</b><span>${T(l)}</span></div>`).join("");
    $(".cc-list").innerHTML = entries.length ? `<table class="x-table"><tr><th></th><th>${T("Name")}</th><th>${T("Issuer")}</th><th>${T("Expires")}</th><th>${T("Days left")}</th><th></th></tr>${entries.map(e => `<tr>
      <td title="${esc(e.source)}">${SRC[e.source] || ""}</td><td><b>${esc(e.label || e.cn || "")}</b>${e.cn && e.cn !== e.label ? `<div class="x-faint x-mono">${esc(e.cn)}</div>` : ""}${e.error ? `<div class="sn-err">${esc(e.error)}</div>` : ""}</td>
      <td class="x-faint">${esc(e.issuer || "")}</td><td>${e.not_after ? day(e.not_after) : "–"}</td>
      <td>${e.days_left != null ? `<span class="x-badge ${cls(e.days_left)}">${e.days_left < 0 ? T("expired") : e.days_left}</span>` : ""}</td>
      <td>${e.source === "ca" ? "" : `<button type="button" class="x-icon-btn cc-del" data-id="${esc(e.id)}" title="${T("Remove")}">✕</button>`}</td></tr>`).join("")}</table>`
      : `<div class="x-empty">${T("No certificates yet. Add a host, a file or a folder.")}</div>`;
    cal();
  }
  function cal() {
    const y = month.getFullYear(), m = month.getMonth(), first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate();
    $(".cc-month").textContent = first.toLocaleDateString(lang, { month: "long", year: "numeric" });
    const start = (first.getDay() + 6) % 7, wd = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(lang, { weekday: "short" }));
    const today = new Date(); let html = wd.map(d => `<div class="cc-wd">${d}</div>`).join("") + "<div></div>".repeat(start);
    for (let d = 1; d <= days; d++) {
      const items = entries.filter(e => { if (!e.not_after) return false; const t = new Date(e.not_after * 1000); return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d; });
      const isToday = today.getFullYear() === y && today.getMonth() === m && today.getDate() === d;
      html += `<div class="cc-day${isToday ? " today" : ""}${items.length ? " has" : ""}"><span>${d}</span>${items.slice(0, 3).map(e => `<i class="cc-ev ${cls(e.days_left)}" title="${esc((e.label || e.cn) + " · " + day(e.not_after))}">${esc(e.label || e.cn)}</i>`).join("")}${items.length > 3 ? `<i class="x-faint">+${items.length - 3}</i>` : ""}</div>`;
    }
    $(".cc-cal").innerHTML = html;
  }
  const err = e => { $(".cc-err").textContent = e ? e.message : ""; };
  async function load() {
    try { const j = await get("/api/x/cert-calendar/"); entries = j.entries; $(".cc-feed").value = `${location.origin}/cal/${j.token}.ics`; render(); } catch (e) { err(e); }
  }
  $(".cc-tabs").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (!b) return; root.querySelectorAll(".cc-tabs .tab-btn").forEach(x => x.classList.toggle("active", x === b)); root.querySelectorAll(".cc-add").forEach(x => { x.hidden = x.dataset.t !== b.dataset.t; }); if (b.dataset.t === "folder" && !fp) initFp(); });
  $(".cc-add-host").addEventListener("click", async () => {
    const b = $(".cc-add-host"); b.disabled = true; err();
    try { entries = (await post("/api/x/cert-calendar/host", { host: $(".cc-host").value, label: $(".cc-label").value, proto: $(".cc-proto").value })).entries; $(".cc-host").value = $(".cc-label").value = ""; render(); } catch (e) { err(e); }
    finally { b.disabled = false; }
  });
  $(".cc-files").addEventListener("change", async e => { err(); try { const r = await upload("/api/x/cert-calendar/pem", { files: [...e.target.files] }); entries = r.entries; render(); window.Color.toast(T("{n} certificates added.", { n: r.added })); } catch (x) { err(x); } e.target.value = ""; });
  $(".cc-add-pem").addEventListener("click", async () => { err(); try { const r = await post("/api/x/cert-calendar/pem", { text: $(".cc-pem").value }); entries = r.entries; $(".cc-pem").value = ""; render(); } catch (e) { err(e); } });
  let fp = null;
  async function initFp() { fp = await folderPicker($(".cc-fp")); }
  $(".cc-scan").addEventListener("click", async () => { if (!fp) return; err(); const b = $(".cc-scan"); b.disabled = true; try { const r = await post("/api/x/cert-calendar/scan", { path: fp.path }); entries = r.entries; render(); window.Color.toast(T("{n} certificates found.", { n: r.added })); } catch (e) { err(e); } finally { b.disabled = false; } });
  $(".cc-list").addEventListener("click", async e => { const b = e.target.closest(".cc-del"); if (!b) return; try { entries = (await post("/api/x/cert-calendar/delete", { id: b.dataset.id })).entries; render(); } catch (x) { err(x); } });
  $(".cc-recheck").addEventListener("click", async () => { const b = $(".cc-recheck"); b.disabled = true; try { entries = (await post("/api/x/cert-calendar/check", {})).entries; render(); } catch (e) { err(e); } finally { b.disabled = false; } });
  $(".cc-copy").addEventListener("click", () => { navigator.clipboard?.writeText($(".cc-feed").value).then(() => window.Color.toast(T("Copied"))).catch(() => { $(".cc-feed").select(); }); });
  $(".cc-newtok").addEventListener("click", async () => { const j = await post("/api/x/cert-calendar/token", {}); $(".cc-feed").value = `${location.origin}/cal/${j.token}.ics`; window.Color.toast(T("The old link no longer works.")); });
  $(".cc-prev").addEventListener("click", () => { month.setMonth(month.getMonth() - 1); cal(); });
  $(".cc-next").addEventListener("click", () => { month.setMonth(month.getMonth() + 1); cal(); });
  $(".cc-today").addEventListener("click", () => { month = new Date(); month.setDate(1); cal(); });
  load();
})();
