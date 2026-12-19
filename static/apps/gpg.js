// GPG encrypt & sign. Keys live in this browser; the server runs gpg with a throwaway keyring per action.
(() => {
  const { T, esc, post, upload, when, save } = window.LWX;
  const root = document.getElementById("app-root");
  const KEY = "lw-gpg-keys";
  let ring = JSON.parse(localStorage.getItem(KEY) || "[]"), tab = "encrypt", lastOut = null;
  const persist = () => localStorage.setItem(KEY, JSON.stringify(ring.filter(k => !k.session)));
  const pubs = () => ring.filter(k => !k.secret), secs = () => ring.filter(k => k.secret);
  root.innerHTML = `<div class="x-stack"><div class="x-tabs gp-tabs">${[["encrypt", T("Encrypt")], ["decrypt", T("Decrypt")], ["sign", T("Sign message")], ["verify", T("Verify")], ["keys", T("Keys")]].map(([k, n], i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-t="${k}">${n}</button>`).join("")}</div><div class="gp-body x-stack"></div></div>`;
  const $ = s => root.querySelector(s);
  const uidOf = k => esc((k.info.uids || [""])[0] || k.info.keyid);
  const input = () => `<div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1">${T("Message or file")}</h3><label class="btn ghost small">${T("Choose file")}<input type="file" class="gp-file" hidden></label><span class="x-faint gp-fname"></span><button type="button" class="x-icon-btn gp-fclear" hidden>✕</button></div><textarea class="x-mono gp-text" rows="8" spellcheck="false"></textarea></div>`;
  const signer = (label) => secs().length ? `<label>${label}<select class="gp-sec">${secs().map((k, i) => `<option value="${i}">${uidOf(k)}</option>`).join("")}</select></label><label>${T("Passphrase of your key")}<input type="password" class="gp-pw" autocomplete="off"></label>` : `<p class="x-faint">${T("Add your private key under Keys to sign or decrypt.")}</p>`;
  function view() {
    root.querySelectorAll(".gp-tabs .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.t === tab));
    const b = $(".gp-body"); lastOut = null;
    if (tab === "encrypt") b.innerHTML = input() + `<div class="card-panel x-stack"><div class="x-tabs gp-mode"><button type="button" class="tab-btn active" data-mode="keys">${T("For people (public keys)")}</button><button type="button" class="tab-btn" data-mode="password">${T("With a password")}</button></div>
      <div class="gp-m-keys x-stack">${pubs().length + secs().length ? `<div class="gp-recs">${[...pubs(), ...secs()].map(k => `<label class="check"><input type="checkbox" class="gp-rec" value="${ring.indexOf(k)}"> ${uidOf(k)} <span class="x-faint x-mono">${esc(k.info.keyid.slice(-8))}</span>${k.secret ? ` <span class="x-badge">${T("me")}</span>` : ""}</label>`).join("")}</div>` : `<p class="x-faint">${T("No public keys yet. Import the recipients' keys under Keys.")}</p>`}
        <label class="check"><input type="checkbox" class="gp-sign"> ${T("Also sign with my key")}</label><div class="x-fields gp-signer" hidden>${signer(T("My key"))}</div></div>
      <div class="gp-m-pw x-fields" hidden><label>${T("Password")}<input type="password" class="gp-sym" autocomplete="new-password"></label></div>
      <label class="check gp-armorl"><input type="checkbox" class="gp-armor" checked> ${T("ASCII armor (text instead of binary .gpg)")}</label>
      <div class="x-row"><button type="button" class="btn primary gp-go" data-a="encrypt">🔒 ${T("Encrypt")}</button><span class="sn-err gp-err"></span></div></div><div class="gp-out"></div>`;
    if (tab === "decrypt") b.innerHTML = input() + `<div class="card-panel x-stack"><div class="x-fields">${signer(T("My key"))}<label>${T("Or the password (if encrypted with one)")}<input type="password" class="gp-sym" autocomplete="off"></label></div><div class="x-row"><button type="button" class="btn primary gp-go" data-a="decrypt">🔓 ${T("Decrypt")}</button><span class="sn-err gp-err"></span></div></div><div class="gp-out"></div>`;
    if (tab === "sign") b.innerHTML = input() + `<div class="card-panel x-stack"><div class="x-fields">${signer(T("Sign with"))}<label>${T("Kind")}<select class="gp-kind"><option value="clearsign">${T("Readable signed text (clearsign)")}</option><option value="detach">${T("Separate signature file (.asc)")}</option><option value="sign">${T("Signed and packed (.gpg)")}</option></select></label></div><div class="x-row"><button type="button" class="btn primary gp-go" data-a="sign" ${secs().length ? "" : "disabled"}>✍ ${T("Sign message")}</button><span class="sn-err gp-err"></span></div></div><div class="gp-out"></div>`;
    if (tab === "verify") b.innerHTML = input() + `<div class="card-panel x-stack"><h3>${T("Separate signature (only for detached signatures)")}</h3><textarea class="x-mono gp-sig" rows="4" placeholder="-----BEGIN PGP SIGNATURE-----"></textarea><div class="x-row"><button type="button" class="btn primary gp-go" data-a="verify">✓ ${T("Verify")}</button><span class="sn-err gp-err"></span></div></div><div class="gp-out"></div>`;
    if (tab === "keys") b.innerHTML = `<div class="card-panel x-stack"><h3>${T("Keyring in this browser")}</h3>${ring.length ? `<table class="x-table"><tr><th>${T("Name")}</th><th>${T("Key")}</th><th>${T("Created")}</th><th>${T("Expires")}</th><th></th></tr>${ring.map((k, i) => `<tr><td>${uidOf(k)} ${k.secret ? `<span class="x-badge ok">${T("private")}</span>` : ""}${k.session ? ` <span class="x-badge warn">${T("until reload")}</span>` : ""}</td><td class="x-mono x-faint" title="${esc(k.info.fingerprint)}">${esc(k.info.algo)} · ${esc(k.info.fingerprint.replace(/(.{4})/g, "$1 ").trim().slice(-24))}</td><td class="x-faint">${when(k.info.created)}</td><td class="x-faint">${k.info.expires ? when(k.info.expires) : T("never")}${k.info.expired ? ` <span class="x-badge bad">${T("expired")}</span>` : ""}</td><td><button type="button" class="x-icon-btn" data-exp="${i}" title="${T("Download")}">⬇</button><button type="button" class="x-icon-btn" data-del="${i}" title="${T("Delete")}">✕</button></td></tr>`).join("")}</table>` : `<p class="x-faint">${T("No keys yet.")}</p>`}</div>
      <div class="x-split"><div class="card-panel x-stack"><h3>${T("Import a key")}</h3><textarea class="x-mono gp-imp" rows="6" placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----"></textarea><div class="x-row"><button type="button" class="btn primary gp-impgo">${T("Import")}</button><label class="btn ghost">${T("Open .asc file")}<input type="file" class="gp-impf" accept=".asc,.gpg,.pub,.key,.txt" hidden></label></div><label class="check"><input type="checkbox" class="gp-remember"> ${T("Remember private keys in this browser")}</label><p class="sn-err gp-ierr"></p></div>
        <div class="card-panel x-stack"><h3>${T("New key pair")}</h3><div class="x-fields"><label>${T("Name")}<input type="text" class="gp-n"></label><label>${T("E-mail")}<input type="text" class="gp-e"></label>
          <label>${T("Key type")}<select class="gp-alg"><option value="ed25519">Ed25519 / Curve25519 (${T("recommended")})</option><option value="rsa4096">RSA 4096</option><option value="rsa3072">RSA 3072</option></select></label><label>${T("Valid for")}<select class="gp-x"><option value="1">${T("1 year")}</option><option value="2" selected>${T("2 years")}</option><option value="5">${T("5 years")}</option><option value="0">${T("never expires")}</option></select></label>
          <label>${T("Passphrase")}<input type="password" class="gp-gpw" autocomplete="new-password"></label></div><div class="x-row"><button type="button" class="btn primary gp-gen">${T("Generate")}</button><span class="x-faint gp-gn"></span></div><div class="gp-genout x-stack"></div></div></div>`;
    $(".gp-file") && $(".gp-file").addEventListener("change", e => { const f = e.target.files[0]; $(".gp-fname").textContent = f ? f.name : ""; $(".gp-fclear").hidden = !f; $(".gp-text").disabled = !!f; });
  }
  function outBox(r) {
    const o = $(".gp-out"); lastOut = r;
    const sig = r.signature && r.signature.status !== "none" ? `<p class="x-note ${r.signature.status === "good" ? "" : "bad"}">${r.signature.status === "good" ? `<span class="x-badge ok">✓ ${T("Valid signature")}</span> ${esc(r.signature.by)}${r.signature.time ? " · " + when(r.signature.time) : ""}` : r.signature.status === "bad" ? `<span class="x-badge bad">✗ ${T("BAD signature")}</span> ${T("The content was changed after signing.")}` : `<span class="x-badge warn">?</span> ${T("Signed by key {k}, but that public key is not in your keyring.", { k: r.signature.keyid })}`}</p>` : "";
    o.innerHTML = r.text !== undefined || r.base64 ? `<div class="card-panel x-stack">${sig}${r.text !== undefined ? `<pre class="x-term gp-res">${esc(r.text)}</pre>` : `<p class="x-faint">${T("Binary result")} (${esc(r.name)})</p>`}<div class="x-row">${r.text !== undefined ? `<button type="button" class="btn ghost gp-copy">${T("Copy")}</button>` : ""}<button type="button" class="btn primary gp-save">⬇ ${T("Download")}</button></div></div>` : `<div class="card-panel">${sig}</div>`;
  }
  async function go(action) {
    $(".gp-err").textContent = "";
    const fd = new FormData(), f = $(".gp-file").files[0], s = secs()[+($(".gp-sec") || {}).value || 0];
    fd.append("action", action === "sign" ? $(".gp-kind").value : action);
    if (f) fd.append("file", f); else fd.append("text", $(".gp-text").value);
    fd.append("passphrase", ($(".gp-pw") || {}).value || "");
    fd.append("public_keys", pubs().map(k => k.armored).join("\n"));
    if (action === "encrypt") {
      const mode = root.querySelector(".gp-mode .active").dataset.mode; fd.append("mode", mode); fd.append("armor", $(".gp-armor").checked ? "1" : "0");
      if (mode === "password") fd.append("sym_password", $(".gp-sym").value);
      else {
        const recs = [...root.querySelectorAll(".gp-rec:checked")].map(c => ring[+c.value]);
        if (!recs.length) { $(".gp-err").textContent = T("Choose at least one recipient."); return; }
        fd.set("public_keys", recs.filter(k => !k.secret).map(k => k.armored).join("\n") + "\n" + recs.filter(k => k.secret).map(k => k.pub || k.armored).join("\n"));
        if ($(".gp-sign").checked) { fd.append("sign", "1"); fd.append("secret_key", s.armored); }
      }
    } else if (action === "decrypt") { if (s) fd.append("secret_key", s.armored); fd.append("sym_password", $(".gp-sym").value); }
    else if (action === "sign") fd.append("secret_key", s.armored);
    else if (action === "verify") fd.append("signature", $(".gp-sig").value);
    try { outBox(await upload("/api/x/gpg/run", fd)); if ($(".gp-pw")) $(".gp-pw").value = ""; }
    catch (e) { $(".gp-err").textContent = e.message; }
  }
  async function importKey(text) {
    $(".gp-ierr").textContent = "";
    try {
      const r = await post("/api/x/gpg/inspect", { key: text }), secret = /PRIVATE KEY BLOCK/.test(text);
      r.keys.forEach(info => { ring = ring.filter(k => !(k.info.fingerprint === info.fingerprint && k.secret === secret)); ring.push({ armored: text, info, secret, session: secret && !$(".gp-remember").checked }); });
      persist(); window.Color.toast(T("{n} keys imported.", { n: r.keys.length })); view();
    } catch (e) { $(".gp-ierr").textContent = e.message; }
  }
  root.addEventListener("click", async e => {
    const t = e.target.closest(".gp-tabs [data-t]"); if (t) { tab = t.dataset.t; view(); return; }
    const m = e.target.closest(".gp-mode [data-mode]"); if (m) { root.querySelectorAll(".gp-mode .tab-btn").forEach(x => x.classList.toggle("active", x === m)); $(".gp-m-keys").hidden = m.dataset.mode !== "keys"; $(".gp-m-pw").hidden = m.dataset.mode !== "password"; }
    const g = e.target.closest(".gp-go"); if (g) go(g.dataset.a);
    if (e.target.closest(".gp-fclear")) { $(".gp-file").value = ""; $(".gp-fname").textContent = ""; $(".gp-fclear").hidden = true; $(".gp-text").disabled = false; }
    if (e.target.closest(".gp-copy")) window.Color.copy(lastOut.text);
    if (e.target.closest(".gp-save")) save(lastOut.name, lastOut.base64 ? new Blob([Uint8Array.from(atob(lastOut.base64), c => c.charCodeAt(0))]) : new Blob([lastOut.text], { type: "text/plain" }));
    if (e.target.closest(".gp-impgo")) importKey($(".gp-imp").value);
    const d = e.target.closest("[data-del]"); if (d && confirm(T("Delete this key from the browser keyring?"))) { ring.splice(+d.dataset.del, 1); persist(); view(); }
    const x = e.target.closest("[data-exp]"); if (x) { const k = ring[+x.dataset.exp]; save(`${(k.info.uids[0] || k.info.keyid).replace(/[^\w@.-]+/g, "_")}${k.secret ? "-private" : ""}.asc`, new Blob([k.armored], { type: "text/plain" })); }
    const dl = e.target.closest("[data-gdl]"); if (dl) save(dl.dataset.gdl, new Blob([dl.closest(".card-panel").querySelector("pre").textContent], { type: "text/plain" }));
    if (e.target.closest(".gp-gen")) {
      $(".gp-gn").textContent = T("Generating…");
      try {
        const r = await post("/api/x/gpg/generate", { name: $(".gp-n").value, email: $(".gp-e").value, algo: $(".gp-alg").value, expire: $(".gp-x").value, passphrase: $(".gp-gpw").value });
        ring.push({ armored: r.public, info: { ...r.key, secret: false }, secret: false }, { armored: r.secret, pub: r.public, info: r.key, secret: true, session: !$(".gp-remember").checked });
        persist(); $(".gp-gn").textContent = "";
        const out = [[T("Public key – share it"), r.public, "public.asc"], [T("Private key – keep it safe"), r.secret, "private.asc"], [T("Revocation certificate – store it offline"), r.revoke, "revoke.asc"]].filter(x => x[1]);
        view(); $(".gp-genout").innerHTML = out.map(([n, txt, f]) => `<div class="card-panel x-stack"><div class="x-row"><b style="flex:1">${n}</b><button type="button" class="btn ghost small" data-gdl="${f}">⬇ ${T("Download")}</button></div><pre class="x-term" style="max-height:140px;overflow:auto">${esc(txt)}</pre></div>`).join("");
      } catch (err) { $(".gp-gn").textContent = err.message; }
    }
  });
  root.addEventListener("change", async e => {
    if (e.target.closest(".gp-sign")) $(".gp-signer").hidden = !e.target.checked;
    if (e.target.closest(".gp-impf") && e.target.files[0]) { const f = e.target.files[0], buf = new Uint8Array(await f.arrayBuffer()); const txt = new TextDecoder().decode(buf); if (/-----BEGIN PGP/.test(txt)) importKey(txt); else $(".gp-ierr").textContent = T("Please use an ASCII-armored key (.asc). Export it with gpg --armor --export."); e.target.value = ""; }
  });
  view();
})();
