// TOTP / 2FA codes (RFC 6238) in the browser. Accounts are kept in localStorage, optionally encrypted with a passphrase.
(() => {
  const { T, esc, upload } = window.LWX;
  const C = window.LWCrypto, enc = new TextEncoder(), dec = new TextDecoder();
  const root = document.getElementById("app-root");
  const KEY = "lw-totp", ITER = 200000;
  let accounts = [], pass = null, store = JSON.parse(localStorage.getItem(KEY) || "null");
  const b64 = u => btoa(String.fromCharCode(...u)), unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  function base32(s) {
    s = s.toUpperCase().replace(/[\s=-]/g, ""); const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, val = 0; const out = [];
    for (const c of s) { const i = A.indexOf(c); if (i < 0) throw new Error(T("The secret has characters that are not Base32 (A–Z, 2–7).")); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
    if (out.length < 5) throw new Error(T("The secret is too short.")); return new Uint8Array(out);
  }
  async function code(a, t = Date.now()) {
    const ctr = Math.floor(t / 1000 / a.period), msg = new Uint8Array(8); let c = ctr;
    for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
    const h = await C.hmac(a.algo, base32(a.secret), msg), o = h[h.length - 1] & 15;
    const n = ((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 10 ** a.digits;
    return String(n).padStart(a.digits, "0");
  }
  function parseUri(u) {
    const m = /^otpauth:\/\/(totp|hotp)\/([^?]*)\?(.*)$/i.exec(u.trim()); if (!m) throw new Error(T("This is not an otpauth:// link."));
    if (m[1].toLowerCase() !== "totp") throw new Error(T("Only time-based (TOTP) codes are supported."));
    const p = new URLSearchParams(m[3]), label = decodeURIComponent(m[2]), [iss, acc] = label.includes(":") ? label.split(/:(.*)/s) : [p.get("issuer") || "", label];
    return { issuer: p.get("issuer") || iss.trim(), account: (acc || "").trim(), secret: (p.get("secret") || "").toUpperCase(), digits: +(p.get("digits") || 6), period: +(p.get("period") || 30), algo: (p.get("algorithm") || "SHA1").toLowerCase().replace("-", "") };
  }
  const toUri = a => `otpauth://totp/${encodeURIComponent(a.issuer ? a.issuer + ":" + a.account : a.account)}?secret=${a.secret}${a.issuer ? "&issuer=" + encodeURIComponent(a.issuer) : ""}${a.digits !== 6 ? "&digits=" + a.digits : ""}${a.period !== 30 ? "&period=" + a.period : ""}${a.algo !== "sha1" ? "&algorithm=" + a.algo.toUpperCase() : ""}`;
  async function persist() {
    if (pass) { const salt = store && store.salt ? unb64(store.salt) : crypto.getRandomValues(new Uint8Array(16)); const k = await C.aesFromPassphrase(pass, salt, ITER); store = { salt: b64(salt), enc: b64(await k.seal(enc.encode(JSON.stringify(accounts)))) }; }
    else store = { plain: accounts };
    localStorage.setItem(KEY, JSON.stringify(store));
  }
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack tp-lock" hidden><b class="cm-title">🔒 ${T("Locked")}</b><p class="x-faint">${T("Your 2FA secrets are encrypted in this browser.")}</p><div class="x-row"><input type="password" class="tp-pw" placeholder="${T("Passphrase")}" style="flex:1"><button type="button" class="btn primary tp-unlock">${T("Unlock")}</button></div><p class="sn-err tp-lerr"></p></div>
    <div class="tp-main x-stack" hidden><div class="x-row"><input type="search" class="tp-q" placeholder="${T("Search")}" style="flex:1"><button type="button" class="btn primary tp-addb">＋ ${T("Add account")}</button><button type="button" class="btn ghost tp-more">⋯</button></div>
      <div class="card-panel x-stack tp-add" hidden><div class="x-tabs tp-atabs"><button type="button" class="tab-btn active" data-a="key">${T("Secret key")}</button><button type="button" class="tab-btn" data-a="uri">${T("otpauth:// link")}</button><button type="button" class="tab-btn" data-a="qr">${T("QR code picture")}</button></div>
        <div class="tp-a-key x-fields"><label>${T("Service")}<input type="text" class="tp-iss" placeholder="GitHub"></label><label>${T("Account")}<input type="text" class="tp-acc" placeholder="name@example.com"></label><label style="grid-column:1/-1">${T("Secret key (Base32)")}<input type="text" class="tp-sec x-mono" placeholder="JBSW Y3DP EHPK 3PXP" autocomplete="off" spellcheck="false"></label>
          <label>${T("Digits")}<select class="tp-dig"><option>6</option><option>8</option></select></label><label>${T("Period (s)")}<select class="tp-per"><option>30</option><option>60</option></select></label><label>${T("Algorithm")}<select class="tp-alg"><option value="sha1">SHA-1</option><option value="sha256">SHA-256</option><option value="sha512">SHA-512</option></select></label></div>
        <div class="tp-a-uri" hidden><textarea class="x-mono tp-uri" rows="3" placeholder="otpauth://totp/…"></textarea><p class="x-faint">${T("One link per line; several accounts at once work too.")}</p></div>
        <div class="tp-a-qr" hidden><label class="btn ghost">${T("Choose a screenshot of the QR code")}<input type="file" class="tp-qrf" accept="image/*" hidden></label><p class="x-faint">${T("Or paste a picture with Ctrl+V. The picture is only read, not stored.")}</p></div>
        <div class="x-row"><button type="button" class="btn primary tp-save">${T("Add")}</button><button type="button" class="btn ghost tp-cancel">${T("Cancel")}</button><span class="sn-err tp-err"></span></div></div>
      <div class="card-panel x-stack tp-menu" hidden><div class="x-row"><button type="button" class="btn ghost small tp-exp">${T("Export links")}</button><button type="button" class="btn ghost small tp-imp">${T("Import links")}</button><button type="button" class="btn ghost small tp-setpw"></button><button type="button" class="btn ghost small tp-lockb" hidden>🔒 ${T("Lock now")}</button></div><p class="x-note warn">${T("Secrets in a browser are only as safe as this computer. Keep a backup of your recovery codes.")}</p></div>
      <div class="tp-list"></div><p class="x-faint tp-empty" hidden>${T("No accounts yet. Add one with the secret key from the 2FA setup page.")}</p></div></div>`;
  const $ = s => root.querySelector(s);
  let mode = "key";
  async function start() {
    if (store && store.enc) { $(".tp-lock").hidden = false; $(".tp-main").hidden = true; $(".tp-pw").focus(); return; }
    accounts = (store && store.plain) || []; showMain();
  }
  function showMain() { $(".tp-lock").hidden = true; $(".tp-main").hidden = false; $(".tp-setpw").textContent = pass ? T("Change or remove passphrase") : T("Protect with a passphrase"); $(".tp-lockb").hidden = !pass; draw(); }
  $(".tp-unlock").addEventListener("click", async () => {
    $(".tp-lerr").textContent = "";
    try { const k = await C.aesFromPassphrase($(".tp-pw").value, unb64(store.salt), ITER); accounts = JSON.parse(dec.decode(await k.open(unb64(store.enc)))); pass = $(".tp-pw").value; $(".tp-pw").value = ""; showMain(); }
    catch { $(".tp-lerr").textContent = T("Wrong passphrase."); }
  });
  $(".tp-pw").addEventListener("keydown", e => { if (e.key === "Enter") $(".tp-unlock").click(); });
  function draw() {
    const q = $(".tp-q").value.toLowerCase();
    $(".tp-empty").hidden = accounts.length > 0;
    $(".tp-list").innerHTML = accounts.map((a, i) => [a, i]).filter(([a]) => !q || (a.issuer + " " + a.account).toLowerCase().includes(q)).map(([a, i]) =>
      `<div class="card-panel tp-item" data-i="${i}"><div class="tp-av">${esc((a.issuer || a.account || "?")[0].toUpperCase())}</div><div class="tp-who"><b>${esc(a.issuer || a.account)}</b><span class="x-faint">${esc(a.issuer ? a.account : "")}</span></div>
        <div class="tp-code x-mono" title="${T("Click to copy")}">······</div><div class="tp-next x-faint x-mono"></div><svg class="tp-ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" class="bg"/><circle cx="18" cy="18" r="15" class="fg"/></svg>
        <div class="tp-acts"><button type="button" class="x-icon-btn" data-up="${i}" title="${T("Move up")}">↑</button><button type="button" class="x-icon-btn" data-qr="${i}" title="QR">▦</button><button type="button" class="x-icon-btn" data-del="${i}" title="${T("Delete")}">✕</button></div><div class="tp-qr" hidden></div></div>`).join("");
    tick();
  }
  async function tick() {
    const now = Date.now();
    for (const el of root.querySelectorAll(".tp-item")) {
      const a = accounts[+el.dataset.i]; if (!a) continue;
      try {
        const left = a.period - (now / 1000) % a.period, c = await code(a, now), n = await code(a, now + a.period * 1000);
        const fmt = s => s.length === 6 ? s.slice(0, 3) + " " + s.slice(3) : s.slice(0, 4) + " " + s.slice(4);
        el.querySelector(".tp-code").textContent = fmt(c); el.querySelector(".tp-code").dataset.c = c;
        el.querySelector(".tp-next").textContent = left < 8 ? T("next") + " " + fmt(n) : "";
        const fg = el.querySelector(".fg"); fg.style.strokeDashoffset = 94.25 * (1 - left / a.period); el.classList.toggle("tp-soon", left < 6);
      } catch (e) { el.querySelector(".tp-code").textContent = "⚠"; el.querySelector(".tp-code").title = e.message; }
    }
  }
  setInterval(tick, 1000);
  async function addAll(list) {
    for (const a of list) { base32(a.secret); await code(a); if (!accounts.some(x => x.secret === a.secret && x.account === a.account)) accounts.push(a); }
    await persist(); $(".tp-add").hidden = true; draw(); window.Color.toast(T("{n} accounts added.", { n: list.length }));
  }
  $(".tp-save").addEventListener("click", async () => {
    $(".tp-err").textContent = "";
    try {
      if (mode === "key") await addAll([{ issuer: $(".tp-iss").value.trim(), account: $(".tp-acc").value.trim(), secret: $(".tp-sec").value.toUpperCase().replace(/[\s=-]/g, ""), digits: +$(".tp-dig").value, period: +$(".tp-per").value, algo: $(".tp-alg").value }]);
      else if (mode === "uri") await addAll($(".tp-uri").value.split(/\s+/).filter(Boolean).map(parseUri));
      ["tp-iss", "tp-acc", "tp-sec", "tp-uri"].forEach(c => { $("." + c).value = ""; });
    } catch (e) { $(".tp-err").textContent = e.message; }
  });
  async function qrFile(file) {
    $(".tp-err").textContent = "";
    try { const r = await upload("/api/x/totp/qr", { file }); const links = r.texts.filter(t => /^otpauth:\/\/totp/i.test(t)); if (!links.length) throw new Error(T("The QR code is not a 2FA (otpauth) code.")); await addAll(links.map(parseUri)); }
    catch (e) { $(".tp-err").textContent = e.message; }
  }
  $(".tp-qrf").addEventListener("change", e => { if (e.target.files[0]) qrFile(e.target.files[0]); e.target.value = ""; });
  addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith("image/")); if (f && !$(".tp-main").hidden) { $(".tp-add").hidden = false; qrFile(f); } });
  $(".tp-atabs").addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (!b) return; mode = b.dataset.a; root.querySelectorAll(".tp-atabs .tab-btn").forEach(x => x.classList.toggle("active", x === b)); $(".tp-a-key").hidden = mode !== "key"; $(".tp-a-uri").hidden = mode !== "uri"; $(".tp-a-qr").hidden = mode !== "qr"; $(".tp-save").hidden = mode === "qr"; });
  $(".tp-addb").addEventListener("click", () => { $(".tp-add").hidden = !$(".tp-add").hidden; });
  $(".tp-cancel").addEventListener("click", () => { $(".tp-add").hidden = true; });
  $(".tp-more").addEventListener("click", () => { $(".tp-menu").hidden = !$(".tp-menu").hidden; });
  $(".tp-q").addEventListener("input", draw);
  $(".tp-list").addEventListener("click", async e => {
    const c = e.target.closest(".tp-code"); if (c && c.dataset.c) { window.Color.copy(c.dataset.c); return; }
    const d = e.target.closest("[data-del]"); if (d) { const a = accounts[+d.dataset.del]; if (confirm(T("Delete {n}? Make sure 2FA is switched off for it, or you have another way to sign in.", { n: a.issuer || a.account }))) { accounts.splice(+d.dataset.del, 1); await persist(); draw(); } return; }
    const u = e.target.closest("[data-up]"); if (u && +u.dataset.up > 0) { const i = +u.dataset.up; [accounts[i - 1], accounts[i]] = [accounts[i], accounts[i - 1]]; await persist(); draw(); return; }
    const q = e.target.closest("[data-qr]");
    if (q) { const box = q.closest(".tp-item").querySelector(".tp-qr"); box.hidden = !box.hidden; if (!box.hidden && !box.innerHTML) { const r = await fetch("/api/qr", { method: "POST", body: new URLSearchParams({ data: toUri(accounts[+q.dataset.qr]), kind: "svg", border: "2" }) }); box.innerHTML = r.ok ? `<img alt="" src="${URL.createObjectURL(await r.blob())}"><p class="x-faint">${T("Scan this with another authenticator app to move the account.")}</p>` : ""; } }
  });
  $(".tp-exp").addEventListener("click", () => window.Color.download("2fa-accounts.txt", accounts.map(toUri).join("\n") + "\n", "text/plain"));
  $(".tp-imp").addEventListener("click", () => { $(".tp-add").hidden = false; root.querySelector('[data-a="uri"]').click(); });
  $(".tp-setpw").addEventListener("click", async () => {
    const p = prompt(pass ? T("New passphrase (leave empty to remove it)") : T("Passphrase to encrypt your 2FA secrets")); if (p === null) return;
    if (p && p !== prompt(T("Repeat the passphrase"))) return window.Color.toast(T("The passphrases are not the same."));
    pass = p || null; store = null; await persist(); showMain(); window.Color.toast(pass ? T("Encrypted with your passphrase.") : T("Passphrase removed."));
  });
  $(".tp-lockb").addEventListener("click", () => { accounts = []; pass = null; store = JSON.parse(localStorage.getItem(KEY)); start(); });
  start();
})();
