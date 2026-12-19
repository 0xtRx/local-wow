// URL Encoder / Decoder, plus a URL parser with editable query parameters.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel yj-bar">
      <div class="ik-chips"><button type="button" class="tab-btn active" data-m="enc">${T("Encode")}</button><button type="button" class="tab-btn" data-m="dec">${T("Decode")}</button>
        <button type="button" class="tab-btn" data-m="parse">${T("Split a URL")}</button></div>
      <select class="ue-kind"><option value="component">${T("Encode everything (for a parameter value)")}</option><option value="uri">${T("Keep URL characters like / ? & =")}</option><option value="form">${T("Form style (space as +)")}</option></select>
    </div>
    <div class="ue-text"><div class="md-grid"><textarea class="md-in ue-in" spellcheck="false"></textarea><textarea class="md-in ue-out" readonly spellcheck="false"></textarea></div>
      <div class="ik-chips"><button type="button" class="btn small ghost ue-copy">${T("Copy result")}</button><button type="button" class="btn small ghost ue-swap">${T("Use result as input")}</button></div>
      <p class="ue-err"></p></div>
    <div class="ue-parse" hidden>
      <div class="card-panel"><input type="text" class="cp-input ue-url" spellcheck="false"><table class="vm-table ue-parts"></table></div>
      <div class="card-panel"><h3>${T("Query parameters")}</h3><div class="ue-params"></div>
        <div class="ik-chips"><button type="button" class="btn small ghost ue-addp">${T("Add parameter")}</button><button type="button" class="btn small ghost ue-copyurl">${T("Copy URL")}</button></div></div>
    </div>`;
  const $ = s => root.querySelector(s);
  let mode = "enc";
  $(".ue-in").value = "Grüße & Preise: 10 € / Stück?";
  $(".ue-url").value = "https://example.com:8080/search/tools?q=pdf%20merge&lang=de&page=2#results";
  function conv() {
    const s = $(".ue-in").value, k = $(".ue-kind").value;
    $(".ue-err").textContent = "";
    try {
      if (mode === "enc") $(".ue-out").value = k === "uri" ? encodeURI(s) : k === "form" ? encodeURIComponent(s).replace(/%20/g, "+") : encodeURIComponent(s);
      else $(".ue-out").value = decodeURIComponent(k === "form" ? s.replace(/\+/g, " ") : s);
    } catch (_) { $(".ue-err").className = "ue-err error-line"; $(".ue-err").textContent = T("This text has a broken % sequence and cannot be decoded."); }
  }
  function parse() {
    let u;
    try { u = new URL($(".ue-url").value.trim()); } catch (_) { $(".ue-parts").innerHTML = `<tr><td class="error-line">${T("This is not a complete URL (it needs e.g. https://).")}</td></tr>`; $(".ue-params").innerHTML = ""; return; }
    const parts = [[T("Protocol"), u.protocol], [T("Host"), u.hostname], [T("Port"), u.port || T("default")], [T("Path"), decodeURIComponent(u.pathname)], [T("Query"), u.search], [T("Fragment"), u.hash]];
    if (u.username) parts.splice(1, 0, [T("User"), u.username]);
    $(".ue-parts").innerHTML = parts.map(([k, v]) => `<tr><th>${k}</th><td><code>${K.esc(v)}</code></td></tr>`).join("");
    const ps = [...u.searchParams];
    $(".ue-params").innerHTML = ps.map(([k, v]) => row(k, v)).join("") || `<p class="hint-line">${T("No parameters.")}</p>`;
    bindParams();
  }
  const row = (k, v) => `<div class="ue-p"><input class="cp-input" value="${K.esc(k)}"><input class="cp-input" value="${K.esc(v)}"><button type="button" class="btn small ghost ue-del" aria-label="${T("Remove")}">✕</button></div>`;
  function rebuild() {
    let u; try { u = new URL($(".ue-url").value.trim()); } catch (_) { return; }
    const sp = new URLSearchParams();
    root.querySelectorAll(".ue-p").forEach(p => { const [k, v] = p.querySelectorAll("input"); if (k.value) sp.append(k.value, v.value); });
    u.search = sp.toString();
    $(".ue-url").value = u.toString();
    parse();
  }
  function bindParams() {
    root.querySelectorAll(".ue-p input").forEach(i => i.addEventListener("change", rebuild));
    root.querySelectorAll(".ue-del").forEach(b => b.addEventListener("click", () => { b.closest(".ue-p").remove(); rebuild(); }));
  }
  function setMode(m) {
    mode = m;
    root.querySelectorAll("[data-m]").forEach(b => b.classList.toggle("active", b.dataset.m === m));
    $(".ue-text").hidden = m === "parse"; $(".ue-parse").hidden = m !== "parse"; $(".ue-kind").hidden = m === "parse";
    m === "parse" ? parse() : conv();
  }
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => setMode(b.dataset.m)));
  $(".ue-in").addEventListener("input", conv); $(".ue-kind").addEventListener("change", conv);
  $(".ue-url").addEventListener("input", parse);
  $(".ue-copy").addEventListener("click", e => window.Color.copy($(".ue-out").value, e.target));
  $(".ue-swap").addEventListener("click", () => { $(".ue-in").value = $(".ue-out").value; setMode(mode === "enc" ? "dec" : "enc"); });
  $(".ue-copyurl").addEventListener("click", e => window.Color.copy($(".ue-url").value, e.target));
  $(".ue-addp").addEventListener("click", () => {
    const box = $(".ue-params"); if (!box.querySelector(".ue-p")) box.innerHTML = "";
    box.insertAdjacentHTML("beforeend", row("", "")); bindParams(); box.querySelector(".ue-p:last-child input").focus();
  });
  conv();
})();
