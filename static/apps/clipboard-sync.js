// Clipboard sync: a shared room of text, links, pictures and files that every open device sees within seconds.
(() => {
  const { T, esc, get, post, upload, size, ago } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack cb-top">
      <div class="x-row"><div class="x-tabs cb-rooms"></div><span style="flex:1"></span>
        <label class="cb-devl">${T("This device")} <input type="text" class="cb-dev" maxlength="40"></label></div>
      <div class="cb-share x-row" hidden><div class="cb-qr"></div><div class="x-stack" style="flex:1;min-width:220px">
        <b>${T("Open this room on another device")}</b><p class="x-faint" style="margin:0">${T("Scan the QR code with the phone, or enter the room code there.")}</p>
        <div class="x-row"><input type="text" class="cb-code x-mono" spellcheck="false"><button type="button" class="btn ghost small cb-join">${T("Join")}</button><button type="button" class="btn ghost small cb-newroom">${T("New room")}</button></div></div></div>
    </div>
    <div class="card-panel x-stack cb-drop">
      <textarea class="cb-text" rows="3" placeholder="${T("Type or paste text, a link, a picture or a file… (Ctrl+Enter sends)")}"></textarea>
      <div class="x-row"><button type="button" class="btn primary cb-send">${T("Send")}</button><label class="btn ghost">📎 ${T("Files")}<input type="file" class="cb-files" multiple hidden></label>
        <button type="button" class="btn ghost cb-paste">📋 ${T("Paste from clipboard")}</button><span class="x-faint cb-status"></span><div class="x-bar cb-up" hidden style="flex:1"><i style="width:0"></i></div></div>
    </div>
    <p class="sn-err cb-err"></p>
    <div class="x-row"><h3 style="margin:0;flex:1">${T("Recent")}</h3><button type="button" class="btn ghost small cb-clear">${T("Clear all")}</button></div>
    <div class="cb-list x-stack"></div></div>`;
  const $ = s => root.querySelector(s);
  const guess = () => /iphone|ipad/i.test(navigator.userAgent) ? "iPhone" : /android/i.test(navigator.userAgent) ? "Android" : /mac/i.test(navigator.platform) ? "Mac" : /win/i.test(navigator.platform) ? "Windows PC" : "Browser";
  $(".cb-dev").value = localStorage.getItem("lw-clip-device") || guess();
  $(".cb-dev").addEventListener("change", e => localStorage.setItem("lw-clip-device", e.target.value.trim() || guess()));
  let room = null, code = new URLSearchParams(location.search).get("room") || localStorage.getItem("lw-clip-room") || "", hasMe = false, items = [], since = 0, timer = 0;

  async function newCode() { code = (await post("/api/x/clipboard-sync/new-room", {})).room; localStorage.setItem("lw-clip-room", code); }
  async function qr() {
    const url = `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}`;
    const r = await fetch("/api/qr", { method: "POST", body: new URLSearchParams({ data: url, kind: "svg", border: "1", scale: "5" }) });
    $(".cb-qr").innerHTML = r.ok ? await r.text() : ""; $(".cb-code").value = code;
  }
  function tabs() {
    $(".cb-rooms").innerHTML = (hasMe ? `<button type="button" class="tab-btn${room === "me" ? " active" : ""}" data-r="me">👤 ${T("My devices")}</button>` : "")
      + `<button type="button" class="tab-btn${room !== "me" ? " active" : ""}" data-r="code">🔑 ${T("Room")} ${esc(code)}</button>`;
    $(".cb-share").hidden = room === "me";
  }
  async function select(r) {
    room = r; items = []; since = 0; $(".cb-list").innerHTML = ""; tabs();
    if (r !== "me") await qr();
    refresh(true);
  }
  const isUrl = s => /^https?:\/\/\S+$/i.test(s.trim());
  const linkify = s => esc(s).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  function render() {
    $(".cb-list").innerHTML = items.length ? items.slice().reverse().map(i => `<div class="cb-item card-panel" data-id="${i.id}">
      <div class="cb-meta x-faint">${esc(i.device || "")} · ${ago(i.t)}</div>
      ${i.kind === "text" ? `<div class="cb-txt${isUrl(i.text) ? " link" : ""}">${linkify(i.text)}</div>`
        : i.kind === "image" ? `<img class="cb-img" src="/api/x/clipboard-sync/${room}/file/${i.id}?view=1" alt="${esc(i.name)}" loading="lazy"><div class="x-faint">${esc(i.name)} · ${size(i.size)}</div>`
        : `<div class="cb-file">📄 <b>${esc(i.name)}</b> <span class="x-faint">${size(i.size)}</span></div>`}
      <div class="x-row cb-acts">${i.kind === "text" ? `<button type="button" class="btn small primary" data-copy>${T("Copy")}</button>` : `<a class="btn small primary" href="/api/x/clipboard-sync/${room}/file/${i.id}">⬇ ${T("Download")}</a>`}
        ${i.kind === "image" && window.isSecureContext && window.ClipboardItem ? `<button type="button" class="btn small ghost" data-copyimg>${T("Copy picture")}</button>` : ""}
        <button type="button" class="x-icon-btn" data-del title="${T("Remove")}">✕</button></div></div>`).join("")
      : `<div class="x-empty">${T("Nothing here yet. Anything you send shows up on all devices in this room.")}</div>`;
  }
  async function refresh(full) {
    clearTimeout(timer);
    if (!room) return;
    try {
      const j = await get(`/api/x/clipboard-sync/${room}?since=${full ? 0 : since}`);
      const known = new Set(j.ids);
      const before = items.length;
      items = (full ? [] : items.filter(i => known.has(i.id))).concat(j.items.filter(i => !items.some(x => x.id === i.id)));
      since = Math.max(since, ...items.map(i => i.t), 0);
      if (full || j.items.length || items.length !== before) render();
      $(".cb-err").textContent = "";
    } catch (e) { $(".cb-err").textContent = e.message; }
    timer = setTimeout(() => refresh(false), document.hidden ? 8000 : 2000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(false); });
  async function send(data) {
    $(".cb-err").textContent = ""; $(".cb-up").hidden = false;
    try {
      await upload(`/api/x/clipboard-sync/${room}/add`, { ...data, device: $(".cb-dev").value }, p => { $(".cb-up i").style.width = p * 100 + "%"; });
      $(".cb-status").textContent = T("Sent"); setTimeout(() => { $(".cb-status").textContent = ""; }, 1500);
      refresh(false);
    } catch (e) { $(".cb-err").textContent = e.message; } finally { $(".cb-up").hidden = true; }
  }
  const sendText = () => { const t = $(".cb-text").value; if (!t.trim()) return; send({ text: t }); $(".cb-text").value = ""; };
  $(".cb-send").addEventListener("click", sendText);
  $(".cb-text").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendText(); } });
  $(".cb-files").addEventListener("change", e => { if (e.target.files.length) send({ files: [...e.target.files] }); e.target.value = ""; });
  // pasting pictures or files anywhere sends them; text goes into the box
  document.addEventListener("paste", e => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); send({ files }); }
  });
  $(".cb-paste").addEventListener("click", async () => {
    try {
      if (navigator.clipboard?.read) {
        const list = await navigator.clipboard.read(), files = [];
        for (const it of list) { const tp = it.types.find(t => t.startsWith("image/")); if (tp) { const b = await it.getType(tp); files.push(new File([b], `clipboard.${tp.split("/")[1]}`, { type: tp })); } }
        if (files.length) return send({ files });
      }
      const t = await navigator.clipboard.readText(); if (t) send({ text: t });
    } catch { window.Color.toast(T("The browser does not allow reading the clipboard here. Press Ctrl+V instead.")); }
  });
  const drop = $(".cb-drop");
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => { if (e.dataTransfer.files.length) send({ files: [...e.dataTransfer.files] }); else { const t = e.dataTransfer.getData("text"); if (t) send({ text: t }); } });
  function copyText(t) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
    const ta = document.createElement("textarea"); ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); ta.remove(); return Promise.resolve();
  }
  $(".cb-list").addEventListener("click", async e => {
    const el = e.target.closest(".cb-item"); if (!el) return; const it = items.find(i => i.id === el.dataset.id);
    if (e.target.closest("[data-copy]")) { await copyText(it.text); window.Color.toast(T("Copied")); }
    if (e.target.closest("[data-copyimg]")) {
      try { const b = await (await fetch(`/api/x/clipboard-sync/${room}/file/${it.id}?view=1`)).blob(); const png = b.type === "image/png" ? b : await toPng(b); await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); window.Color.toast(T("Copied")); }
      catch { window.Color.toast(T("Copying pictures is not supported here.")); }
    }
    if (e.target.closest("[data-del]")) { await post(`/api/x/clipboard-sync/${room}/delete`, { id: it.id }); items = items.filter(i => i !== it); render(); }
  });
  async function toPng(b) { const im = await createImageBitmap(b), c = document.createElement("canvas"); c.width = im.width; c.height = im.height; c.getContext("2d").drawImage(im, 0, 0); return new Promise(r => c.toBlob(r, "image/png")); }
  $(".cb-clear").addEventListener("click", async () => { if (!confirm(T("Remove everything in this room?"))) return; await post(`/api/x/clipboard-sync/${room}/delete`, { all: "1" }); items = []; render(); });
  $(".cb-rooms").addEventListener("click", e => { const b = e.target.closest("[data-r]"); if (b) select(b.dataset.r === "me" ? "me" : code); });
  $(".cb-join").addEventListener("click", () => { const c = $(".cb-code").value.trim(); if (!/^[A-Za-z0-9_-]{6,40}$/.test(c)) { window.Color.toast(T("Room codes have 6 to 40 letters, digits, - or _.")); return; } code = c; localStorage.setItem("lw-clip-room", code); select(code); });
  $(".cb-newroom").addEventListener("click", async () => { await newCode(); select(code); });
  (async () => {
    try { hasMe = (await get("/api/x/clipboard-sync/whoami")).login; } catch { hasMe = false; }
    if (!code) await newCode(); else localStorage.setItem("lw-clip-room", code);
    select(new URLSearchParams(location.search).get("room") || !hasMe ? code : "me");
  })();
})();
