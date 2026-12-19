// Text Encryption: AES-256-GCM on the server (crypto.subtle is not available over plain http in the LAN).
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel cf-bar"><div class="ik-chips"><button type="button" class="tab-btn active" data-m="encrypt">🔒 ${T("Encrypt")}</button><button type="button" class="tab-btn" data-m="decrypt">🔓 ${T("Decrypt")}</button></div></div>
    <div class="fd-grid">
      <div class="card-panel">
        <div class="opt"><label class="te-l1"></label><textarea class="tx-area te-in" spellcheck="false"></textarea></div>
        <div class="opt"><label>${T("Password")}</label><div class="dn-row"><input type="password" class="te-pw" autocomplete="new-password"><button type="button" class="btn small ghost te-show">👁</button></div></div>
        <div class="opt te-pw2w"><label>${T("Repeat password")}</label><input type="password" class="te-pw2" autocomplete="new-password"></div>
        <button type="button" class="btn primary te-go"></button><p class="sn-err te-err"></p>
      </div>
      <div class="card-panel"><div class="opt"><label class="te-l2"></label><textarea class="tx-area te-out" spellcheck="false" readonly></textarea></div>
        <div class="ik-chips"><button type="button" class="btn small ghost te-copy">${T("Copy")}</button><button type="button" class="btn small ghost te-dl">${T("Download .txt")}</button></div></div>
    </div>
    <p class="hint-line">${T("AES-256-GCM with a key derived from your password (PBKDF2, 310,000 rounds). Nothing is stored on the server. If you forget the password, the text cannot be recovered.")}</p>`;
  const $ = s => root.querySelector(s);
  let mode = "encrypt";
  function labels() {
    root.querySelectorAll("[data-m]").forEach(b => b.classList.toggle("active", b.dataset.m === mode));
    $(".te-l1").textContent = mode === "encrypt" ? T("Text") : T("Encrypted text"); $(".te-l2").textContent = mode === "encrypt" ? T("Encrypted text") : T("Text");
    $(".te-go").textContent = mode === "encrypt" ? T("Encrypt") : T("Decrypt"); $(".te-pw2w").hidden = mode !== "encrypt";
    $(".te-in").placeholder = mode === "encrypt" ? T("Type or paste your text here…") : "LWENC1:…";
  }
  async function go() {
    $(".te-err").textContent = "";
    if (mode === "encrypt" && $(".te-pw").value !== $(".te-pw2").value) { $(".te-err").textContent = T("The passwords don't match."); return; }
    const fd = new FormData(); fd.append("mode", mode); fd.append("text", $(".te-in").value); fd.append("password", $(".te-pw").value);
    const j = await (await fetch("/api/util/crypt", { method: "POST", body: fd })).json();
    if (j.error) { $(".te-err").textContent = j.error; $(".te-out").value = ""; return; }
    $(".te-out").value = j.result;
  }
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => { if (mode !== b.dataset.m && $(".te-out").value) $(".te-in").value = $(".te-out").value; mode = b.dataset.m; $(".te-out").value = ""; labels(); }));
  $(".te-in").addEventListener("input", () => { if (mode === "encrypt" && $(".te-in").value.trim().startsWith("LWENC1:")) { mode = "decrypt"; labels(); } });
  $(".te-go").addEventListener("click", go);
  $(".te-show").addEventListener("click", () => { const t = $(".te-pw").type === "password" ? "text" : "password"; $(".te-pw").type = $(".te-pw2").type = t; });
  $(".te-copy").addEventListener("click", () => window.Color.copy($(".te-out").value));
  $(".te-dl").addEventListener("click", () => window.Color.download(mode === "encrypt" ? "encrypted.txt" : "decrypted.txt", $(".te-out").value));
  labels();
})();
