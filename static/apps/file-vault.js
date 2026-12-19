// Encrypted file vault: files and names are encrypted in this browser (AES-256-GCM, key from the
// passphrase via PBKDF2). The server only stores ciphertext.
(() => {
  const { T, esc, get, post, upload, save, size, when } = window.LWX;
  const root = document.getElementById("app-root");
  const CH = 4 * 1024 * 1024, ITER = 600000, enc = new TextEncoder(), dec = new TextDecoder();
  let key = null, idx = null, items = [], idle;
  const b64 = u => { let s = ""; const a = new Uint8Array(u); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  // crypto.subtle is missing on plain http in the LAN; LWCrypto then uses the bundled pure-JS versions.
  const derive = (pass, salt) => window.LWCrypto.aesFromPassphrase(pass, salt, ITER);
  const seal = bytes => key.seal(bytes);
  const open = bytes => key.open(new Uint8Array(bytes));
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack fv-lock"></div><div class="fv-main x-stack" hidden>
      <div class="card-panel x-row"><b class="fv-sum" style="flex:1"></b><button type="button" class="btn ghost small fv-lockbtn">🔒 ${T("Lock")}</button></div>
      <div class="fv-dz"></div><div class="x-progress fv-prog" hidden><div class="x-bar"><i style="width:0"></i></div><span class="x-faint"></span></div>
      <div class="card-panel"><input type="search" class="fv-q" placeholder="${T("Search")}"><div class="fv-list x-scroll"></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  async function start() {
    idx = await get("/api/x/file-vault/index");
    const first = !idx.salt;
    $(".fv-lock").innerHTML = `<h3>${first ? T("Create your vault") : T("Unlock the vault")}</h3>
      <div class="x-row"><input type="password" class="fv-pw" placeholder="${T("Passphrase")}" autocomplete="${first ? "new-password" : "current-password"}" style="flex:1">${first ? `<input type="password" class="fv-pw2" placeholder="${T("Repeat passphrase")}" style="flex:1">` : ""}
      <button type="button" class="btn primary fv-go">${first ? T("Create") : T("Unlock")}</button></div>
      <p class="x-faint">${first ? T("Choose a long passphrase and keep it safe. If you forget it, the files can't be recovered by anyone.") : T("{n} files · {s}", { n: idx.items.length, s: size(idx.used) })}</p>
      ${first ? "" : `<details><summary class="x-faint">${T("Forgot the passphrase?")}</summary><button type="button" class="btn ghost small fv-reset">${T("Delete the vault and start over")}</button></details>`}
      <p class="sn-err fv-err"></p>`;
    $(".fv-lock").hidden = false; $(".fv-main").hidden = true; $(".fv-pw").focus();
  }
  async function unlock() {
    const pw = $(".fv-pw").value; $(".fv-err").textContent = "";
    if (pw.length < 8) { $(".fv-err").textContent = T("Use at least 8 characters."); return; }
    $(".fv-go").disabled = true; $(".fv-go").textContent = T("Working…");
    try {
      if (!idx.salt) {
        if (pw !== $(".fv-pw2").value) throw new Error(T("The passphrases are not the same."));
        const salt = crypto.getRandomValues(new Uint8Array(16)); key = await derive(pw, salt);
        await post("/api/x/file-vault/init", { salt: b64(salt), check: b64(await seal(enc.encode("localwow-vault-ok"))) });
        idx = await get("/api/x/file-vault/index");
      } else {
        key = await derive(pw, unb64(idx.salt));
        try { await open(unb64(idx.check)); } catch { key = null; throw new Error(T("Wrong passphrase.")); }
      }
      await list(); $(".fv-lock").hidden = true; $(".fv-main").hidden = false; touch();
    } catch (e) { $(".fv-err").textContent = e.message; $(".fv-go").disabled = false; $(".fv-go").textContent = idx.salt ? T("Unlock") : T("Create"); }
  }
  async function list() {
    idx = await get("/api/x/file-vault/index");
    items = [];
    for (const it of idx.items) { try { items.push({ ...it, ...JSON.parse(dec.decode(await open(unb64(it.meta)))) }); } catch { items.push({ ...it, name: T("(cannot be read)"), broken: true }); } }
    items.sort((a, b) => b.created - a.created); render();
  }
  function render() {
    const q = $(".fv-q").value.toLowerCase();
    $(".fv-sum").textContent = T("{n} files · {s} of 4 GB", { n: items.length, s: size(idx.used) });
    $(".fv-list").innerHTML = `<table class="x-table">${items.filter(i => !q || i.name.toLowerCase().includes(q)).map(i => `<tr><td>🔐 <b>${esc(i.name)}</b></td><td class="num">${size(i.size_plain ?? i.size)}</td><td class="x-faint">${when(i.created)}</td>
      <td class="fv-acts">${i.broken ? "" : `${/^(image|text|application\/pdf|audio|video)/.test(i.type || "") ? `<button type="button" class="btn ghost small" data-open="${i.id}">${T("Open")}</button>` : ""}<button type="button" class="btn ghost small" data-dl="${i.id}">⬇</button>`}<button type="button" class="x-icon-btn" data-del="${i.id}">✕</button></td></tr>`).join("") || `<tr><td class="x-faint">${T("The vault is empty. Drop files above.")}</td></tr>`}</table>`;
  }
  async function encryptFile(f, onP) {
    const parts = [enc.encode("LWV1")];
    for (let off = 0; off < f.size || off === 0; off += CH) {
      parts.push(await seal(new Uint8Array(await f.slice(off, off + CH).arrayBuffer())));
      onP(Math.min(1, (off + CH) / Math.max(1, f.size)));
      if (f.size === 0) break;
    }
    return new Blob(parts);
  }
  async function decryptItem(it) {
    const buf = new Uint8Array(await (await fetch(`/api/x/file-vault/blob/${it.id}`)).arrayBuffer());
    if (dec.decode(buf.subarray(0, 4)) !== "LWV1") throw new Error(T("This file is damaged."));
    const out = []; let pos = 4, left = it.size_plain;
    do { const n = Math.min(CH, left), rec = buf.subarray(pos, pos + 12 + n + 16); out.push(await open(rec)); pos += 12 + n + 16; left -= n; } while (left > 0);
    return new Blob(out, { type: it.type || "application/octet-stream" });
  }
  window.ImgKit.dropzone($(".fv-dz"), { multiple: true, accept: "*/*", title: T("Drop files to encrypt and store"), button: T("Choose files"), onFiles: async files => {
    $(".fv-prog").hidden = false;
    try {
      for (const f of files) {
        if (f.size > 2 * 1024 ** 3) { window.Color.toast(T("{x} is too big (2 GB at most per file).", { x: f.name })); continue; }
        const bar = p => { $(".fv-prog i").style.width = (p * 100) + "%"; };
        $(".fv-prog span").textContent = T("Encrypting {f}…", { f: f.name });
        const blob = await encryptFile(f, p => bar(p * 0.5));
        const meta = b64(await seal(enc.encode(JSON.stringify({ name: f.name, type: f.type, size_plain: f.size, mtime: f.lastModified }))));
        $(".fv-prog span").textContent = T("Uploading {f}…", { f: f.name });
        const fd = new FormData(); fd.append("meta", meta); fd.append("blob", blob, "x.bin");
        await upload("/api/x/file-vault/upload", fd, p => bar(0.5 + p * 0.5));
      }
      await list();
    } catch (e) { window.Color.toast(e.message); }
    finally { $(".fv-prog").hidden = true; }
  } });
  function touch() { clearTimeout(idle); idle = setTimeout(lock, 15 * 60 * 1000); }
  function lock() { key = null; items = []; $(".fv-list").innerHTML = ""; start(); }
  root.addEventListener("click", async e => {
    touch();
    if (e.target.closest(".fv-go")) unlock();
    if (e.target.closest(".fv-lockbtn")) lock();
    if (e.target.closest(".fv-reset") && confirm(T("Delete all files in the vault and set a new passphrase?"))) { await post("/api/x/file-vault/init", { reset: "1" }); start(); }
    const o = e.target.closest("[data-open]"), d = e.target.closest("[data-dl]"), x = e.target.closest("[data-del]");
    try {
      if (o || d) { const it = items.find(i => i.id === (o || d).dataset.open || i.id === (o || d).dataset.dl); const blob = await decryptItem(it);
        if (o) { const u = URL.createObjectURL(blob); window.open(u, "_blank"); setTimeout(() => URL.revokeObjectURL(u), 60000); } else save(it.name, blob); }
      if (x && confirm(T("Delete this file from the vault?"))) { await post("/api/x/file-vault/delete", { id: x.dataset.del }); await list(); }
    } catch (err) { window.Color.toast(err.message); }
  });
  root.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.closest(".fv-pw, .fv-pw2")) unlock(); });
  $(".fv-q").addEventListener("input", render);
  start().catch(e => { $(".fv-lock").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
