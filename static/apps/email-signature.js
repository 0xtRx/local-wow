// Email Signature Generator: table-based HTML that survives Outlook, Thunderbird and Gmail.
(() => {
  const { T, esc, save } = window.LWX;
  const root = document.getElementById("app-root");
  const F = [["name", T("Name"), "Alex Example"], ["title", T("Job title"), "IT Administrator"], ["company", T("Company"), "Example GmbH"], ["phone", T("Phone"), "+49 30 1234567"],
    ["mobile", T("Mobile"), ""], ["email", T("Email"), "alex@example.com"], ["web", T("Website"), "example.com"], ["address", T("Address"), "Musterstraße 1, 10115 Berlin"],
    ["logo", T("Logo address (https://…)"), ""], ["linkedin", "LinkedIn", ""], ["github", "GitHub", ""], ["xing", "Xing", ""], ["legal", T("Small print (e.g. register, CEO)"), ""]];
  const data = Object.assign(Object.fromEntries(F.map(f => [f[0], f[2]])), { color: "#1abc9c", layout: "side", font: "Arial" }, JSON.parse(localStorage.getItem("lw-sig") || "{}"));
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack"><div class="x-fields">${F.map(([k, l]) => `<label class="${["address", "logo", "legal"].includes(k) ? "wide" : ""}">${l}<input type="text" data-k="${k}" value="${esc(data[k])}"></label>`).join("")}
      <label>${T("Logo file (small PNG/JPG)")}<input type="file" class="es-logo" accept="image/png,image/jpeg,image/gif"></label>
      <label>${T("Accent color")}<input type="color" data-k="color" value="${data.color}"></label>
      <label>${T("Layout")}<select data-k="layout"><option value="side">${T("Logo left")}</option><option value="stack">${T("Stacked")}</option><option value="mini">${T("Minimal")}</option></select></label>
      <label>${T("Font")}<select data-k="font"><option>Arial</option><option>Verdana</option><option>Georgia</option><option>Tahoma</option><option>Calibri</option></select></label></div>
      <p class="hint-line">${T("A logo from a web address shows up most reliably. Uploaded logos are embedded, which some mail programs (e.g. Gmail) block.")}</p></div>
    <div class="x-stack"><div class="card-panel x-stack"><h3>${T("Preview")}</h3><div class="es-prev"></div></div>
      <div class="card-panel x-row"><button type="button" class="btn primary es-copy">${T("Copy signature")}</button><button type="button" class="btn ghost es-html">${T("Copy HTML code")}</button><button type="button" class="btn ghost es-dl">${T("Download .htm")}</button></div>
      <div class="card-panel"><h3>${T("How to add it")}</h3><ul class="x-muted es-help"><li><b>Outlook:</b> ${T("File › Options › Mail › Signatures › New, then paste.")}</li><li><b>Outlook (new) / Web:</b> ${T("Settings › Account › Signatures, then paste.")}</li>
        <li><b>Thunderbird:</b> ${T("Account settings › Use HTML › paste the HTML code, or attach the .htm file.")}</li><li><b>Gmail:</b> ${T("Settings › General › Signature, then paste.")}</li><li><b>Apple Mail:</b> ${T("Settings › Signatures, untick “Always match my default font”, then paste.")}</li></ul></div></div></div>`;
  const $ = s => root.querySelector(s);
  root.querySelectorAll("select[data-k]").forEach(s => { s.value = data[s.dataset.k]; });
  const link = (href, text, c) => `<a href="${esc(href)}" style="color:${c};text-decoration:none">${esc(text)}</a>`;
  function html() {
    const d = data, c = d.color, f = `font-family:${d.font},Helvetica,sans-serif`, url = u => /^https?:/.test(u) ? u : "https://" + u;
    const lines = [d.phone && `${T("Phone")}: ${link("tel:" + d.phone.replace(/[^\d+]/g, ""), d.phone, "#333333")}`, d.mobile && `${T("Mobile")}: ${link("tel:" + d.mobile.replace(/[^\d+]/g, ""), d.mobile, "#333333")}`,
      d.email && link("mailto:" + d.email, d.email, c), d.web && link(url(d.web), d.web.replace(/^https?:\/\//, ""), c), d.address && esc(d.address)].filter(Boolean);
    const social = [["linkedin", "LinkedIn"], ["github", "GitHub"], ["xing", "Xing"]].filter(([k]) => d[k]).map(([k, n]) => link(url(d[k]), n, c)).join(" &nbsp;·&nbsp; ");
    const logo = d.logo ? `<img src="${esc(d.logo)}" alt="${esc(d.company)}" width="90" style="display:block;border:0;max-width:90px;height:auto">` : "";
    const who = `<div style="${f};font-size:16px;font-weight:bold;color:#202020">${esc(d.name)}</div>${d.title || d.company ? `<div style="${f};font-size:13px;color:${c};padding-bottom:6px">${esc([d.title, d.company].filter(Boolean).join(" · "))}</div>` : ""}`;
    const info = `${lines.map(l => `<div style="${f};font-size:12px;color:#333333;line-height:18px">${l}</div>`).join("")}${social ? `<div style="${f};font-size:12px;padding-top:6px">${social}</div>` : ""}`;
    const legal = d.legal ? `<tr><td colspan="2" style="${f};font-size:10px;color:#888888;padding-top:10px">${esc(d.legal)}</td></tr>` : "";
    if (d.layout === "mini") return `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td style="${f};font-size:13px;color:#333333"><b>${esc(d.name)}</b>${d.title ? " · " + esc(d.title) : ""}${d.company ? " · " + esc(d.company) : ""}<br>${lines.join(" &nbsp;|&nbsp; ")}${social ? "<br>" + social : ""}</td></tr>${legal}</table>`;
    if (d.layout === "stack") return `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">${logo ? `<tr><td style="padding-bottom:10px">${logo}</td></tr>` : ""}<tr><td style="border-top:3px solid ${c};padding-top:10px">${who}${info}</td></tr>${legal}</table>`;
    return `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>${logo ? `<td valign="top" style="padding-right:16px;border-right:3px solid ${c}">${logo}</td>` : ""}<td valign="top" style="padding-left:${logo ? 16 : 0}px">${who}${info}</td></tr>${legal}</table>`;
  }
  function render() { localStorage.setItem("lw-sig", JSON.stringify({ ...data, logo: data.logo.startsWith("data:") && data.logo.length > 60000 ? "" : data.logo })); $(".es-prev").innerHTML = `<div class="es-mail">${html()}</div>`; }
  root.addEventListener("input", e => { if (e.target.dataset.k) { data[e.target.dataset.k] = e.target.value; render(); } });
  $(".es-logo").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    const bmp = await createImageBitmap(f), w = Math.min(180, bmp.width), c = document.createElement("canvas");
    c.width = w; c.height = Math.round(bmp.height * w / bmp.width); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    data.logo = c.toDataURL(f.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.9);
    root.querySelector('[data-k="logo"]').value = T("(embedded image)"); render();
  });
  $(".es-copy").addEventListener("click", () => {
    const el = $(".es-mail"), r = document.createRange(); r.selectNodeContents(el);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand("copy"); s.removeAllRanges();
    window.Color.toast(T("Signature copied. Paste it into your mail program."));
  });
  $(".es-html").addEventListener("click", () => window.Color.copy(html()));
  $(".es-dl").addEventListener("click", () => save("signature.htm", new Blob([`<html><head><meta charset="utf-8"></head><body>${html()}</body></html>`], { type: "text/html" })));
  render();
})();
