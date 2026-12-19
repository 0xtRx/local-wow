// Drop Folder: share files in the network with expiring links and QR codes.
(() => {
  const { T, esc, size, get, post, upload, when, ago } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack"><div class="fd-dz"></div>
      <div class="x-fields"><label>${T("Link expires after")}<select class="fd-exp"><option value="1h">${T("1 hour")}</option><option value="1d" selected>${T("1 day")}</option><option value="7d">${T("7 days")}</option><option value="30d">${T("30 days")}</option><option value="never">${T("Never")}</option></select></label>
        <label>${T("Download limit")}<select class="fd-max"><option value="0">${T("No limit")}</option><option value="1">${T("1 download")}</option><option value="5">5</option><option value="10">10</option></select></label>
        <label>${T("Password (optional)")}<input type="password" class="fd-pw" autocomplete="new-password"></label>
        <label>${T("Note (optional)")}<input type="text" class="fd-note"></label></div>
      <div class="x-progress fd-prog" hidden><div class="x-bar"><i style="width:0"></i></div><span class="x-faint"></span></div>
      <p class="hint-line">${T("Anyone with the link can download the file until it expires, without signing in.")}</p></div>
    <div class="card-panel x-stack fd-share" hidden><h3>${T("Share")}</h3><div class="fd-share-body"></div></div></div>
    <div class="card-panel x-stack" style="margin-top:18px"><div class="x-row"><h3 style="flex:1;margin:0">${T("Shared files")}</h3><button type="button" class="btn ghost small fd-reload">${T("Refresh")}</button></div><div class="x-scroll fd-list"></div></div>`;
  const $ = s => root.querySelector(s);
  const abs = u => location.origin + u;
  async function qr(text) {
    const fd = new FormData(); fd.append("data", text); fd.append("kind", "svg"); fd.append("scale", "5"); fd.append("border", "2");
    const r = await fetch("/api/qr", { method: "POST", body: fd }); return r.ok ? r.text() : "";
  }
  async function share(f) {
    $(".fd-share").hidden = false;
    $(".fd-share-body").innerHTML = `<b>${esc(f.name)}</b><div class="x-row"><input type="text" class="x-mono fd-link" readonly value="${esc(abs(f.url))}"><button class="btn primary small" data-copy="${esc(abs(f.url))}">${T("Copy link")}</button></div>
      <div class="wg-qr fd-qr">${await qr(abs(f.url))}<span class="x-faint">${T("Scan with your phone")}</span></div>`;
  }
  async function list() {
    try {
      const j = await get("/api/x/file-drop/list");
      $(".fd-list").innerHTML = j.files.length ? `<table class="x-table"><tr><th>${T("File")}</th><th class="num">${T("Size")}</th><th>${T("Shared")}</th><th>${T("Expires")}</th><th class="num">${T("Downloads")}</th><th></th></tr>
        ${j.files.map(f => `<tr><td><a href="${f.url}" target="_blank">${esc(f.name)}</a> ${f.password ? "🔒" : ""}${f.note ? `<div class="x-faint">${esc(f.note)}</div>` : ""}${f.by ? `<div class="x-faint">${esc(f.by)}</div>` : ""}</td>
        <td class="num">${size(f.size)}</td><td>${ago(f.created)}</td><td>${f.expires ? when(f.expires) : T("Never")}</td><td class="num">${f.downloads}${f.max_downloads ? " / " + f.max_downloads : ""}</td>
        <td><div class="x-actions"><button class="x-icon-btn" data-share='${esc(JSON.stringify(f))}'>${T("Share")}</button>${f.mine || !f.by ? `<button class="x-icon-btn danger" data-del="${f.id}">${T("Delete")}</button>` : ""}</div></td></tr>`).join("")}</table>`
        : `<p class="x-empty">${T("Nothing shared right now.")}</p>`;
    } catch (e) { $(".fd-list").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  window.ImgKit.dropzone($(".fd-dz"), { multiple: true, accept: "*/*", title: T("Drop files to share"), button: T("Choose files"), onFiles: async files => {
    $(".fd-prog").hidden = false;
    try {
      const j = await upload("/api/x/file-drop/upload", { files, expires: $(".fd-exp").value, max_downloads: $(".fd-max").value, password: $(".fd-pw").value, note: $(".fd-note").value },
        p => { $(".fd-prog i").style.width = (p * 100) + "%"; $(".fd-prog span").textContent = T("Uploading… {p}%", { p: Math.round(p * 100) }); });
      share(j.files[0]); list();
    } catch (e) { window.Color.toast(e.message); }
    finally { $(".fd-prog").hidden = true; }
  } });
  root.addEventListener("click", async e => {
    const t = e.target;
    if (t.dataset.copy) window.Color.copy(t.dataset.copy);
    if (t.dataset.share) share(JSON.parse(t.dataset.share));
    if (t.dataset.del && confirm(T("Delete this file?"))) { try { await post("/api/x/file-drop/delete", { id: t.dataset.del }); list(); } catch (err) { window.Color.toast(err.message); } }
  });
  $(".fd-reload").addEventListener("click", list);
  list();
})();
