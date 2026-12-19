// SSH key generator and public key inspector.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="x-tabs sk-tabs"><button type="button" class="tab-btn active" data-m="gen">${T("New key pair")}</button><button type="button" class="tab-btn" data-m="ins">${T("Inspect public keys")}</button></div>
    <div class="sk-gen x-stack"><div class="card-panel x-stack"><div class="x-fields">
        <label>${T("Key type")}<select class="sk-type"><option value="ed25519">Ed25519 (${T("recommended")})</option><option value="ecdsa">ECDSA</option><option value="rsa">RSA</option></select></label>
        <label class="sk-bitsl" hidden>${T("Size")}<select class="sk-bits"></select></label>
        <label>${T("Comment")}<input type="text" class="sk-com" placeholder="user@laptop"></label>
        <label>${T("Private key format")}<select class="sk-fmt"><option value="openssh">OpenSSH (${T("recommended")})</option><option value="pkcs8">PKCS#8 PEM</option><option value="pem">${T("Classic PEM (old tools)")}</option></select></label>
        <label>${T("Passphrase (optional)")}<input type="password" class="sk-pw" autocomplete="new-password"></label><label>${T("Repeat passphrase")}<input type="password" class="sk-pw2" autocomplete="new-password"></label></div>
      <div class="x-row"><button type="button" class="btn primary sk-go">${T("Generate key pair")}</button><span class="sn-err sk-err"></span></div>
      <p class="x-faint">${T("The key is made on the LocalWOW server and is not stored there. For the most sensitive keys, run ssh-keygen on the computer that will use them.")}</p></div>
      <div class="sk-out x-stack" hidden></div></div>
    <div class="sk-ins x-stack" hidden><div class="card-panel x-stack"><textarea class="x-mono sk-pub" rows="8" spellcheck="false" placeholder="ssh-ed25519 AAAA… user@host"></textarea><div class="x-row"><button type="button" class="btn primary sk-check">${T("Check keys")}</button><label class="btn ghost">${T("Open authorized_keys")}<input type="file" class="sk-f" hidden></label></div></div><div class="sk-insout"></div></div></div>`;
  const $ = s => root.querySelector(s);
  const BITS = { ecdsa: [[256, "256 (nistp256)"], [384, "384"], [521, "521"]], rsa: [[4096, "4096"], [3072, "3072"], [2048, "2048"]] };
  $(".sk-type").addEventListener("change", e => { const b = BITS[e.target.value]; $(".sk-bitsl").hidden = !b; $(".sk-bits").innerHTML = (b || []).map(([v, n]) => `<option value="${v}">${n}</option>`).join(""); });
  const block = (title, text, file, cls = "") => `<div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1">${title}</h3><button type="button" class="btn ghost small" data-copy>${T("Copy")}</button><button type="button" class="btn ghost small" data-dl="${esc(file)}">${T("Download")}</button></div><pre class="x-term ${cls}">${esc(text)}</pre></div>`;
  $(".sk-go").addEventListener("click", async () => {
    $(".sk-err").textContent = "";
    try {
      const r = await post("/api/x/ssh-keygen/generate", { type: $(".sk-type").value, bits: $(".sk-bits").value || 0, comment: $(".sk-com").value, format: $(".sk-fmt").value, passphrase: $(".sk-pw").value, passphrase2: $(".sk-pw2").value });
      const base = "id_" + ($(".sk-type").value === "ecdsa" ? "ecdsa" : $(".sk-type").value);
      $(".sk-out").hidden = false;
      $(".sk-out").innerHTML = `<div class="card-panel x-row sk-sum"><pre class="sk-art x-mono">${esc(r.art)}</pre><div class="x-stack"><div><span class="x-badge ok">${esc(r.type)}</span> <span class="x-badge">${esc(r.bits)} bit</span>${$(".sk-pw").value ? ` <span class="x-badge ok">🔒 ${T("passphrase")}</span>` : ` <span class="x-badge warn">${T("no passphrase")}</span>`}</div><div class="x-mono">${esc(r.sha256)}</div><div class="x-mono x-faint">${esc(r.md5)}</div></div></div>`
        + block(T("Public key") + ` (${base}.pub)`, r.public, base + ".pub") + block(T("Private key") + ` (${base}) – ${T("keep it secret")}`, r.private, base, "sk-priv")
        + `<div class="card-panel x-stack"><h3>${T("How to use it")}</h3><pre class="x-term">${esc(`# ${T("save both files and protect the private key")}\nmv ${base} ${base}.pub ~/.ssh/ && chmod 600 ~/.ssh/${base}\n\n# ${T("copy the public key to a server")}\nssh-copy-id -i ~/.ssh/${base}.pub user@server\n\n# ${T("or add it there by hand")}\necho '${r.public}' >> ~/.ssh/authorized_keys\n\n# Windows (PowerShell)\ntype $env:USERPROFILE\\.ssh\\${base}.pub | ssh user@server "cat >> .ssh/authorized_keys"`)}</pre></div>`;
      $(".sk-pw").value = $(".sk-pw2").value = "";
    } catch (e) { $(".sk-err").textContent = e.message; }
  });
  root.addEventListener("click", e => {
    const c = e.target.closest("[data-copy]"); if (c) window.Color.copy(c.closest(".card-panel").querySelector("pre").textContent);
    const d = e.target.closest("[data-dl]"); if (d) window.Color.download(d.dataset.dl, d.closest(".card-panel").querySelector("pre").textContent + "\n", "text/plain");
    const t = e.target.closest(".sk-tabs [data-m]"); if (t) { root.querySelectorAll(".sk-tabs .tab-btn").forEach(x => x.classList.toggle("active", x === t)); $(".sk-gen").hidden = t.dataset.m !== "gen"; $(".sk-ins").hidden = t.dataset.m !== "ins"; }
  });
  async function inspect() {
    try {
      const r = await post("/api/x/ssh-keygen/inspect", { text: $(".sk-pub").value });
      $(".sk-insout").innerHTML = `<div class="card-panel"><table class="x-table"><tr><th>${T("Key type")}</th><th>${T("Bits")}</th><th>${T("Comment")}</th><th>${T("Fingerprint")}</th><th></th></tr>${r.keys.map(k => k.error ? `<tr><td colspan="4" class="x-mono x-faint">${esc(k.line)}</td><td><span class="x-badge bad">${esc(k.error)}</span></td></tr>` : `<tr><td class="x-mono">${esc(k.type)}</td><td>${k.bits || ""}</td><td>${esc(k.comment)}${k.options ? `<div class="x-faint x-mono">${esc(k.options)}</div>` : ""}</td><td class="x-mono">${esc(k.sha256)}</td><td>${k.weak ? `<span class="x-badge bad">${T("weak")}</span>` : `<span class="x-badge ok">OK</span>`}</td></tr>`).join("")}</table></div>`;
    } catch (e) { $(".sk-insout").innerHTML = `<p class="x-note bad">${esc(e.message)}</p>`; }
  }
  $(".sk-check").addEventListener("click", inspect);
  $(".sk-f").addEventListener("change", async e => { if (e.target.files[0]) { $(".sk-pub").value = await e.target.files[0].text(); inspect(); } e.target.value = ""; });
})();
