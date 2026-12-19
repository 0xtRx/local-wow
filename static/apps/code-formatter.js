// HTML, CSS & JS Formatter (and XML Formatter): beautify or minify on the server, compare sizes.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const XML = root.classList.contains("app-xml-formatter");
  const LANGS = XML ? [["xml", "XML"]] : [["html", "HTML"], ["css", "CSS"], ["js", "JavaScript"], ["json", "JSON"]];
  const SAMPLE = {
    html: '<!doctype html><html><head><title>LocalWOW</title><style>body{margin:0;font-family:sans-serif}h1{color:#9bc139}</style></head><body><h1>Hello</h1><ul><li>One</li><li>Two</li></ul><script>document.querySelectorAll("li").forEach(function(li){li.onclick=function(){alert(li.textContent)}})</script></body></html>',
    css: ".card{display:flex;gap:12px;padding:16px}.card:hover{background:#2b2b2b}@media (max-width:600px){.card{flex-direction:column}}",
    js: 'function greet(name){if(!name){return"Hello, stranger"}const parts=["Hello",name];return parts.join(", ")+"!"}console.log(greet("tRx"));',
    json: '{"name":"LocalWOW","tools":247,"tags":["local","offline"],"owner":{"name":"tRx"}}',
    xml: '<?xml version="1.0"?><catalog><book id="1"><title>Local tools</title><price currency="EUR">0</price></book><book id="2"><title>Offline first</title></book></catalog>',
  };
  root.innerHTML = `
    <div class="card-panel cf-bar">
      ${LANGS.length > 1 ? `<div class="ik-chips cf-langs">${LANGS.map(([k, n], i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-l="${k}">${n}</button>`).join("")}</div>` : ""}
      <div class="ik-chips"><button type="button" class="btn primary" data-m="pretty">${T("Beautify")}</button><button type="button" class="btn ghost" data-m="minify">${T("Minify")}</button></div>
      <label class="cf-ind">${T("Indent")} <select class="cf-indent"><option value="2">2</option><option value="4">4</option><option value="0">Tab</option></select></label>
      <span class="md-sp"></span><button type="button" class="btn small ghost cf-sample">${T("Example")}</button><button type="button" class="btn small ghost cf-open">${T("Open file")}</button><input type="file" hidden class="cf-file">
    </div>
    <div class="fd-grid">
      <div class="card-panel"><h3>${T("Input")}</h3><textarea class="tx-area cf-in" spellcheck="false" placeholder="${T("Paste your code here…")}"></textarea></div>
      <div class="card-panel"><h3>${T("Result")} <span class="cf-stat"></span></h3><textarea class="tx-area cf-out" spellcheck="false" readonly></textarea><p class="sn-err cf-err"></p>
        <div class="ik-chips"><button type="button" class="btn small ghost cf-copy">${T("Copy")}</button><button type="button" class="btn small ghost cf-dl">${T("Download")}</button><button type="button" class="btn small ghost cf-use">${T("Use as input")}</button></div></div>
    </div>`;
  const $ = s => root.querySelector(s);
  let lang = LANGS[0][0], mode = "pretty";
  const detect = t => { t = t.trim(); if (/^[\[{]/.test(t)) return "json"; if (/^<(!doctype|html|head|body|div|p|span|script|style|meta|link)\b/i.test(t)) return "html"; if (/^</.test(t)) return XML ? "xml" : "html"; if (/^[.#@a-z*][^{]*\{[^}]*:/i.test(t) && !/\bfunction\b|=>|\bconst\b|\blet\b/.test(t)) return "css"; return null; };
  function setLang(l) { lang = l; root.querySelectorAll("[data-l]").forEach(b => b.classList.toggle("active", b.dataset.l === l)); }
  async function run(m) {
    if (m) mode = m;
    root.querySelectorAll("[data-m]").forEach(b => { b.classList.toggle("primary", b.dataset.m === mode); b.classList.toggle("ghost", b.dataset.m !== mode); });
    const text = $(".cf-in").value; $(".cf-err").textContent = "";
    if (!text.trim()) { $(".cf-out").value = ""; $(".cf-stat").textContent = ""; return; }
    const fd = new FormData(); fd.append("lang", lang); fd.append("mode", mode); fd.append("text", text); fd.append("indent", $(".cf-indent").value);
    const r = await fetch("/api/util/code-format", { method: "POST", body: fd }), j = await r.json();
    if (j.error) { $(".cf-err").textContent = j.error; return; }
    $(".cf-out").value = j.result;
    const a = new Blob([text]).size, b = new Blob([j.result]).size, d = Math.round((b / a - 1) * 100);
    $(".cf-stat").textContent = `${(a / 1024).toFixed(1)} KB → ${(b / 1024).toFixed(1)} KB (${d > 0 ? "+" : ""}${d}%)`;
  }
  root.querySelectorAll("[data-l]").forEach(b => b.addEventListener("click", () => { setLang(b.dataset.l); run(); }));
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => run(b.dataset.m)));
  $(".cf-indent").addEventListener("change", () => run());
  $(".cf-in").addEventListener("paste", () => setTimeout(() => { const l = detect($(".cf-in").value); if (l && LANGS.some(x => x[0] === l)) setLang(l); run(); }, 0));
  let t; $(".cf-in").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => run(), 600); });
  $(".cf-sample").addEventListener("click", () => { $(".cf-in").value = SAMPLE[lang]; run(); });
  $(".cf-open").addEventListener("click", () => $(".cf-file").click());
  $(".cf-file").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; $(".cf-in").value = await f.text(); const ext = f.name.split(".").pop().toLowerCase(); const map = { htm: "html", html: "html", css: "css", js: "js", mjs: "js", json: "json", xml: "xml", svg: "xml" }; if (map[ext] && LANGS.some(x => x[0] === map[ext])) setLang(map[ext]); run(); e.target.value = ""; });
  $(".cf-copy").addEventListener("click", () => window.Color.copy($(".cf-out").value));
  $(".cf-dl").addEventListener("click", () => window.Color.download(`${mode === "minify" ? "minified" : "formatted"}.${lang}`, $(".cf-out").value, "text/plain"));
  $(".cf-use").addEventListener("click", () => { $(".cf-in").value = $(".cf-out").value; run(); });
})();
