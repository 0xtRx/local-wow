// API tester: build a request, the server sends it, inspect status, headers and a pretty body. History + saved requests in the browser.
(() => {
  const { T, esc, post, size } = window.LWX;
  const root = document.getElementById("app-root");
  const KV = () => ({ k: "", v: "", on: true });
  let req = JSON.parse(localStorage.getItem("lw-api-cur") || "null") || { method: "GET", url: "https://jsonplaceholder.typicode.com/todos/1", params: [KV()], headers: [KV()], body_type: "none", body: "", form: [KV()], auth: { type: "none" }, follow: true, insecure: false };
  let hist = JSON.parse(localStorage.getItem("lw-api-hist") || "[]"), saved = JSON.parse(localStorage.getItem("lw-api-saved") || "[]"), tab = "params", resp = null, rtab = "body";
  root.innerHTML = `<div class="x-side at-side"><div class="card-panel x-stack"><h4 style="margin:0">${T("Saved")}</h4><div class="at-saved"></div><h4 style="margin:6px 0 0">${T("History")}</h4><div class="at-hist"></div></div>
    <div class="x-stack"><div class="card-panel x-stack"><div class="at-bar"><select class="at-m">${["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].map(m => `<option>${m}</option>`).join("")}</select>
        <input type="text" class="at-url mono" placeholder="https://api.example.com/items"><button type="button" class="btn primary at-send">${T("Send")}</button><button type="button" class="btn ghost at-save" title="${T("Save request")}">☆</button></div>
      <div class="x-tabs at-tabs">${[["params", T("Query")], ["headers", T("Headers")], ["body", T("Body")], ["auth", T("Auth")], ["opts", T("Options")], ["code", T("Code")]].map(([k, l]) => `<button type="button" data-tab="${k}">${l}</button>`).join("")}</div>
      <div class="at-pane"></div></div>
    <div class="card-panel x-stack at-resp"><div class="x-empty">${T("Press Send (Ctrl+Enter). The request is sent by the LocalWOW server, so it also reaches services in your network.")}</div></div></div></div>`;
  const $ = s => root.querySelector(s);
  const persist = () => localStorage.setItem("lw-api-cur", JSON.stringify(req));
  const kvRows = (list, name) => `<div class="at-kv" data-list="${name}">${list.map((p, i) => `<div class="x-row"><input type="checkbox" data-i="${i}" data-f="on" ${p.on !== false ? "checked" : ""}><input type="text" data-i="${i}" data-f="k" value="${esc(p.k)}" placeholder="${T("Name")}"><input type="text" data-i="${i}" data-f="v" value="${esc(p.v)}" placeholder="${T("Value")}"><button type="button" class="x-icon-btn danger" data-rm="${i}">✕</button></div>`).join("")}<button type="button" class="btn ghost small" data-addkv>+ ${T("Add")}</button></div>`;
  function curl() {
    let u = req.url; const ps = req.params.filter(p => p.k && p.on !== false); if (ps.length) u += (u.includes("?") ? "&" : "?") + ps.map(p => `${encodeURIComponent(p.k)}=${encodeURIComponent(p.v)}`).join("&");
    const h = req.headers.filter(p => p.k && p.on !== false).map(p => ` \\\n  -H '${p.k}: ${p.v.replace(/'/g, "'\\''")}'`).join("");
    const a = req.auth.type === "bearer" ? ` \\\n  -H 'Authorization: Bearer ${req.auth.token || ""}'` : req.auth.type === "basic" ? ` \\\n  -u '${req.auth.user || ""}:${req.auth.password || ""}'` : req.auth.type === "apikey" ? ` \\\n  -H '${req.auth.name}: ${req.auth.value || ""}'` : "";
    const b = req.body_type === "json" || req.body_type === "text" ? ` \\\n  -H 'Content-Type: ${req.body_type === "json" ? "application/json" : "text/plain"}' \\\n  --data '${req.body.replace(/'/g, "'\\''")}'` : req.body_type === "form" ? req.form.filter(p => p.k).map(p => ` \\\n  --data-urlencode '${p.k}=${p.v}'`).join("") : "";
    const fetchJs = `await fetch(${JSON.stringify(u)}, {\n  method: "${req.method}",\n  headers: ${JSON.stringify(Object.fromEntries(req.headers.filter(p => p.k && p.on !== false).map(p => [p.k, p.v])), null, 2).replace(/\n/g, "\n  ")}${req.body_type === "json" || req.body_type === "text" ? `,\n  body: ${JSON.stringify(req.body)}` : ""}\n});`;
    const py = `import requests\n\nr = requests.request(${JSON.stringify(req.method)}, ${JSON.stringify(u)}${req.headers.some(p => p.k) ? `,\n    headers=${JSON.stringify(Object.fromEntries(req.headers.filter(p => p.k && p.on !== false).map(p => [p.k, p.v])))}` : ""}${req.body_type === "json" ? `,\n    data=${JSON.stringify(req.body)}` : ""})\nprint(r.status_code, r.text)`;
    return { curl: `curl -X ${req.method} '${u}'${h}${a}${b}`, fetch: fetchJs, python: py };
  }
  function pane() {
    root.querySelectorAll(".at-tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    const p = $(".at-pane"), a = req.auth;
    if (tab === "params") p.innerHTML = kvRows(req.params, "params");
    if (tab === "headers") p.innerHTML = kvRows(req.headers, "headers");
    if (tab === "body") p.innerHTML = `<div class="x-tabs at-bt">${[["none", T("None")], ["json", "JSON"], ["form", T("Form")], ["text", T("Text")]].map(([k, l]) => `<button type="button" data-bt="${k}" class="${req.body_type === k ? "active" : ""}">${l}</button>`).join("")}<button type="button" class="btn ghost small at-pretty" ${req.body_type !== "json" ? "hidden" : ""}>${T("Format JSON")}</button></div>
      ${req.body_type === "form" ? kvRows(req.form, "form") : req.body_type === "none" ? "" : `<textarea class="mono at-body" rows="9">${esc(req.body)}</textarea>`}`;
    if (tab === "auth") p.innerHTML = `<div class="x-fields"><label>${T("Type")}<select class="at-auth" data-a="type">${[["none", T("None")], ["bearer", "Bearer token"], ["basic", "Basic (user + password)"], ["apikey", T("API key in a header")]].map(([k, l]) => `<option value="${k}" ${a.type === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      ${a.type === "bearer" ? `<label class="wide">Token<input type="text" data-a="token" value="${esc(a.token || "")}"></label>` : ""}${a.type === "basic" ? `<label>${T("User name")}<input type="text" data-a="user" value="${esc(a.user || "")}"></label><label>${T("Password")}<input type="password" data-a="password" value="${esc(a.password || "")}"></label>` : ""}
      ${a.type === "apikey" ? `<label>${T("Header name")}<input type="text" data-a="name" value="${esc(a.name || "X-API-Key")}"></label><label>${T("Value")}<input type="text" data-a="value" value="${esc(a.value || "")}"></label>` : ""}</div>`;
    if (tab === "opts") p.innerHTML = `<div class="x-fields"><label class="check"><input type="checkbox" data-o="follow" ${req.follow ? "checked" : ""}> ${T("Follow redirects")}</label><label class="check"><input type="checkbox" data-o="insecure" ${req.insecure ? "checked" : ""}> ${T("Ignore certificate errors")}</label><label>${T("Timeout (seconds)")}<input type="number" data-o="timeout" value="${req.timeout || 30}"></label></div>`;
    if (tab === "code") { const c = curl(); p.innerHTML = ["curl", "fetch", "python"].map(k => `<div class="x-row"><b style="flex:1">${k}</b><button type="button" class="btn ghost small" data-copy="${k}">${T("Copy")}</button></div><pre class="x-term at-code">${esc(c[k])}</pre>`).join(""); }
  }
  function sideLists() {
    const item = (r, i, kind) => `<button type="button" class="at-item" data-${kind}="${i}"><span class="at-meth m-${r.method}">${r.method}</span><span>${esc(r.name || r.url.replace(/^https?:\/\//, ""))}</span>${r.status ? `<small class="${r.status < 400 ? "x-ok" : "x-bad"}">${r.status}</small>` : ""}</button>`;
    $(".at-saved").innerHTML = saved.map((r, i) => item(r, i, "sv")).join("") || `<p class="x-faint" style="margin:0">${T("Nothing saved yet.")}</p>`;
    $(".at-hist").innerHTML = hist.map((r, i) => item(r, i, "hs")).join("") || `<p class="x-faint" style="margin:0">${T("No requests yet.")}</p>`;
  }
  function pretty(text, ctype) {
    if (/json/.test(ctype) || /^\s*[[{]/.test(text)) { try { return hl(JSON.stringify(JSON.parse(text), null, 2)); } catch { /* not json */ } }
    return esc(text);
  }
  const hl = s => esc(s).replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi, (m, str, colon, kw, n) => str ? `<span class="${colon ? "j-k" : "j-s"}">${str}</span>${colon || ""}` : kw ? `<span class="j-b">${kw}</span>` : `<span class="j-n">${n}</span>`);
  function showResp() {
    const r = resp, el = $(".at-resp");
    const body = r.text != null ? pretty(r.text, r.content_type) : /image\//.test(r.content_type) ? `<img src="data:${r.content_type};base64,${r.base64}" style="max-width:100%">` : `<span class="x-faint">${T("Binary data ({s})", { s: size(r.size) })}</span>`;
    el.innerHTML = `<div class="x-row"><span class="x-badge ${r.status < 300 ? "ok" : r.status < 400 ? "warn" : "bad"}" style="font-size:14px">${r.status} ${esc(r.reason || "")}</span><span class="x-faint">${r.ms} ms · ${size(r.size)}</span><span class="x-faint" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.url)}</span>
      <button type="button" class="btn ghost small at-copyr">${T("Copy")}</button><button type="button" class="btn ghost small at-dl">${T("Download")}</button></div>
      <div class="x-tabs at-rt"><button type="button" data-rt="body" class="${rtab === "body" ? "active" : ""}">${T("Body")}</button><button type="button" data-rt="headers" class="${rtab === "headers" ? "active" : ""}">${T("Headers")} (${r.headers.length})</button></div>
      ${rtab === "body" ? `<pre class="x-term at-out">${body}</pre>` : `<table class="x-table">${r.headers.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td class="mono">${esc(v)}</td></tr>`).join("")}</table>`}${r.truncated ? `<p class="x-faint">${T("Only the first 20 MB are shown.")}</p>` : ""}`;
  }
  async function send() {
    req.url = $(".at-url").value.trim(); req.method = $(".at-m").value; persist();
    const btn = $(".at-send"); btn.disabled = true; $(".at-resp").innerHTML = `<div class="x-empty">${T("Sending…")}</div>`;
    try {
      resp = await post("/api/x/api-tester/send", { req: JSON.stringify(req) }); rtab = "body"; showResp();
      hist.unshift({ ...JSON.parse(JSON.stringify(req)), status: resp.status, time: Date.now() }); hist = hist.slice(0, 30); localStorage.setItem("lw-api-hist", JSON.stringify(hist)); sideLists();
    } catch (e) { $(".at-resp").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
    btn.disabled = false;
  }
  function loadReq(r) { req = { ...JSON.parse(JSON.stringify(r)) }; delete req.status; delete req.time; ["params", "headers", "form"].forEach(k => { if (!req[k] || !req[k].length) req[k] = [KV()]; }); $(".at-url").value = req.url; $(".at-m").value = req.method; persist(); pane(); }
  root.addEventListener("input", e => {
    const t = e.target, list = t.closest("[data-list]");
    if (list && t.dataset.f) { req[list.dataset.list][+t.dataset.i][t.dataset.f] = t.type === "checkbox" ? t.checked : t.value; }
    if (t.classList.contains("at-body")) req.body = t.value;
    if (t.dataset.a) { req.auth[t.dataset.a] = t.value; if (t.dataset.a === "type") pane(); }
    if (t.dataset.o) req[t.dataset.o] = t.type === "checkbox" ? t.checked : t.value;
    if (t.classList.contains("at-url")) { req.url = t.value; const m = t.value.match(/^curl\s/); if (m) importCurl(t.value); }
    persist();
  });
  root.addEventListener("change", e => { if (e.target.dataset.a === "type") { req.auth.type = e.target.value; pane(); persist(); } });
  root.addEventListener("click", e => {
    const t = e.target;
    const tb = t.closest("[data-tab]"); if (tb) { tab = tb.dataset.tab; pane(); }
    if (t.closest("[data-addkv]")) { req[t.closest("[data-list]").dataset.list].push(KV()); pane(); }
    if (t.dataset.rm != null && t.closest("[data-list]")) { const l = req[t.closest("[data-list]").dataset.list]; l.splice(+t.dataset.rm, 1); if (!l.length) l.push(KV()); pane(); }
    const bt = t.closest("[data-bt]"); if (bt) { req.body_type = bt.dataset.bt; pane(); }
    if (t.closest(".at-pretty")) { try { req.body = JSON.stringify(JSON.parse(req.body), null, 2); pane(); } catch (err) { window.Color.toast(T("The JSON is not valid: {e}", { e: err.message })); } }
    const rt = t.closest("[data-rt]"); if (rt) { rtab = rt.dataset.rt; showResp(); }
    const cp = t.closest("[data-copy]"); if (cp) window.Color.copy(curl()[cp.dataset.copy]);
    if (t.closest(".at-copyr")) window.Color.copy(resp.text ?? "");
    if (t.closest(".at-dl")) window.Color.download("response" + (/json/.test(resp.content_type) ? ".json" : /html/.test(resp.content_type) ? ".html" : ".txt"), resp.text != null ? resp.text : Uint8Array.from(atob(resp.base64), c => c.charCodeAt(0)), resp.content_type);
    const sv = t.closest("[data-sv]"); if (sv) loadReq(saved[+sv.dataset.sv]);
    const hs = t.closest("[data-hs]"); if (hs) loadReq(hist[+hs.dataset.hs]);
    if (t.closest(".at-send")) send();
    if (t.closest(".at-save")) { const n = prompt(T("Name for this request"), req.url.replace(/^https?:\/\//, "").slice(0, 40)); if (n) { saved.push({ ...JSON.parse(JSON.stringify(req)), name: n }); localStorage.setItem("lw-api-saved", JSON.stringify(saved)); sideLists(); } }
  });
  root.addEventListener("contextmenu", e => { const sv = e.target.closest("[data-sv]"); if (sv) { e.preventDefault(); if (confirm(T("Delete this saved request?"))) { saved.splice(+sv.dataset.sv, 1); localStorage.setItem("lw-api-saved", JSON.stringify(saved)); sideLists(); } } });
  addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
  $(".at-url").addEventListener("keydown", e => { if (e.key === "Enter") send(); });
  function importCurl(s) {
    const m = s.match(/-X\s+(\w+)/), u = s.match(/'(https?:[^']+)'|"(https?:[^"]+)"|\s(https?:\S+)/);
    req.method = m ? m[1].toUpperCase() : /--data|-d\s/.test(s) ? "POST" : "GET"; req.url = u ? (u[1] || u[2] || u[3]) : "";
    req.headers = [...s.matchAll(/-H\s+['"]([^:'"]+):\s*([^'"]*)['"]/g)].map(x => ({ k: x[1], v: x[2], on: true })); if (!req.headers.length) req.headers = [KV()];
    const d = s.match(/(?:--data(?:-raw)?|-d)\s+'([^']*)'/); if (d) { req.body = d[1]; req.body_type = /^\s*[[{]/.test(d[1]) ? "json" : "text"; }
    $(".at-url").value = req.url; $(".at-m").value = req.method; pane(); window.Color.toast(T("curl command imported."));
  }
  $(".at-url").value = req.url; $(".at-m").value = req.method; pane(); sideLists();
})();
