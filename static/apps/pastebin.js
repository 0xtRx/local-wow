// Pastebin: share text and code with a link.
(() => {
  const { T, esc, get, post, ago, when } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack">
      <input type="text" class="pb-title" placeholder="${T("Title (optional)")}">
      <textarea class="code-out pb-text" rows="16" spellcheck="false" placeholder="${T("Paste text or code here…")}"></textarea>
      <div class="x-fields"><label>${T("Language")}<select class="pb-lang"></select></label>
        <label>${T("Expires after")}<select class="pb-exp"><option value="1h">${T("1 hour")}</option><option value="1d">${T("1 day")}</option><option value="7d" selected>${T("7 days")}</option><option value="30d">${T("30 days")}</option><option value="never">${T("Never")}</option></select></label>
        <label>${T("Password (optional)")}<input type="password" class="pb-pw" autocomplete="new-password"></label>
        <label class="check"><input type="checkbox" class="pb-burn"> ${T("Delete after the first view")}</label>
        <label class="check"><input type="checkbox" class="pb-listed"> ${T("Show in the list below for everyone")}</label></div>
      <div class="x-row"><button type="button" class="btn primary pb-go">${T("Create link")}</button><div class="pb-link x-row" style="flex:1"></div></div></div>
    <div class="card-panel"><h3>${T("Pastes")}</h3><div class="x-scroll pb-list"></div></div></div>`;
  const $ = s => root.querySelector(s);
  async function list() {
    const j = await get("/api/x/pastebin/list");
    if (!$(".pb-lang").options.length) $(".pb-lang").innerHTML = j.langs.map(([v, l]) => `<option value="${v}">${esc(T(l))}</option>`).join("");
    $(".pb-list").innerHTML = j.pastes.length ? `<table class="x-table"><tr><th>${T("Title")}</th><th>${T("Language")}</th><th class="num">${T("Lines")}</th><th>${T("Created")}</th><th>${T("Expires")}</th><th></th></tr>
      ${j.pastes.map(p => `<tr><td><a href="${p.url}" target="_blank">${esc(p.title)}</a> ${p.password ? "🔒" : ""}${p.burn ? " 🔥" : ""}</td><td>${esc(p.lang)}</td><td class="num">${p.lines}</td><td>${ago(p.created)}</td>
      <td>${p.expires ? when(p.expires) : T("Never")}</td><td><div class="x-actions"><button class="x-icon-btn" data-copy="${esc(location.origin + p.url)}">${T("Copy link")}</button>${p.mine ? `<button class="x-icon-btn danger" data-del="${p.id}">${T("Delete")}</button>` : ""}</div></td></tr>`).join("")}</table>`
      : `<p class="hint-line">${T("Your pastes and the ones shared for everyone show up here.")}</p>`;
  }
  $(".pb-go").addEventListener("click", async () => {
    try {
      const j = await post("/api/x/pastebin/create", { title: $(".pb-title").value, text: $(".pb-text").value, lang: $(".pb-lang").value, expires: $(".pb-exp").value,
        password: $(".pb-pw").value, burn: $(".pb-burn").checked ? "on" : "", listed: $(".pb-listed").checked ? "on" : "" });
      const url = location.origin + j.url;
      $(".pb-link").innerHTML = `<input type="text" class="x-mono" readonly value="${esc(url)}"><button class="btn ghost small" data-copy="${esc(url)}">${T("Copy link")}</button><a class="btn ghost small" href="${j.url}" target="_blank">${T("Open")}</a>`;
      window.Color.copy(url); list();
    } catch (e) { window.Color.toast(e.message); }
  });
  root.addEventListener("click", async e => {
    const t = e.target;
    if (t.dataset.copy) window.Color.copy(t.dataset.copy);
    if (t.dataset.del && confirm(T("Delete this paste?"))) { await post("/api/x/pastebin/delete", { id: t.dataset.del }); list(); }
  });
  $(".pb-text").addEventListener("keydown", e => {
    if (e.key === "Tab") { e.preventDefault(); const ta = e.target, s = ta.selectionStart; ta.setRangeText("  ", s, ta.selectionEnd, "end"); }
  });
  list().catch(e => { $(".pb-list").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
