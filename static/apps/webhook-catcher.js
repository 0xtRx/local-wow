// Webhook catcher: URLs that record every request, shown live.
(() => {
  const { T, esc, get, post, size, ago } = window.LWX;
  const root = document.getElementById("app-root");
  let bins = [], cur = null, reqs = [], sel = null, last = 0, timer;
  root.innerHTML = `<div class="x-side"><div class="card-panel x-stack"><div class="x-row"><input type="text" class="wh-name" placeholder="${T("Name, e.g. GitHub")}" style="flex:1"><button type="button" class="btn primary small wh-new">+</button></div><div class="wh-bins"></div></div>
    <div class="x-stack wh-main"><div class="card-panel x-empty">${T("Create a webhook URL on the left.")}</div></div></div>`;
  const $ = s => root.querySelector(s);
  const url = b => `${location.origin}/hook/${b.id}`;
  async function loadBins() { bins = (await get("/api/x/webhook-catcher/list")).bins; $(".wh-bins").innerHTML = bins.map(b => `<button type="button" class="vc-item ${cur && b.id === cur.id ? "active" : ""}" data-b="${b.id}"><span class="vc-av">${b.count}</span><span><b>${esc(b.name)}</b><small>/hook/${b.id}</small></span></button>`).join(""); if (!cur && bins[0]) open(bins[0]); }
  function open(b) { cur = b; reqs = []; sel = null; last = 0; loadBins(); main(); poll(); }
  function main() {
    $(".wh-main").innerHTML = `<div class="card-panel x-stack"><div class="x-row"><b style="flex:1">${esc(cur.name)}</b><span class="x-dot ok wh-live" title="${T("Listening")}"></span><span class="x-faint">${T("Listening")}</span>
        <button type="button" class="btn ghost small wh-clear">${T("Clear")}</button><button type="button" class="btn ghost small wh-del">${T("Delete")}</button></div>
      <div class="x-row"><code class="mk-base">${esc(url(cur))}</code><button type="button" class="btn primary small" data-copy="${esc(url(cur))}">${T("Copy")}</button></div>
      <details><summary class="x-faint">${T("Test it")}</summary><pre class="x-term">curl -X POST ${esc(url(cur))} -H 'Content-Type: application/json' -d '{"hello": "world"}'</pre></details>
      <p class="x-faint" style="margin:0">${T("Any method and any sub-path work, without a login. The last 200 requests are kept.")}</p></div>
      <div class="x-split wh-split"><div class="card-panel wh-reqs x-scroll"></div><div class="card-panel wh-detail"></div></div>`;
    renderReqs();
  }
  function renderReqs() {
    $(".wh-reqs").innerHTML = reqs.map(r => `<button type="button" class="wh-r ${sel === r.id ? "active" : ""}" data-r="${r.id}"><span class="at-meth m-${r.method}">${r.method}</span><span class="mono">${esc(r.path)}${r.query ? "?" + esc(r.query) : ""}</span><small class="x-faint">${ago(r.time)}</small></button>`).join("") || `<div class="x-empty">${T("Waiting for the first request…")}</div>`;
    const r = reqs.find(x => x.id === sel) || reqs[0];
    if (!r) { $(".wh-detail").innerHTML = ""; return; }
    let body = r.body;
    if (!r.binary) { try { body = JSON.stringify(JSON.parse(r.body), null, 2); } catch { if (/x-www-form-urlencoded/.test(JSON.stringify(r.headers))) body = [...new URLSearchParams(r.body)].map(([k, v]) => `${k} = ${v}`).join("\n"); } }
    $(".wh-detail").innerHTML = `<div class="x-row"><span class="at-meth m-${r.method}">${r.method}</span><b class="mono">${esc(r.path)}</b><span class="x-faint" style="flex:1">${new Date(r.time * 1000).toLocaleString()} · ${esc(r.ip)} · ${size(r.size)}</span><button type="button" class="btn ghost small" data-copyb="${r.id}">${T("Copy body")}</button></div>
      ${r.query ? `<h4>${T("Query")}</h4><table class="x-table">${[...new URLSearchParams(r.query)].map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td class="mono">${esc(v)}</td></tr>`).join("")}</table>` : ""}
      <h4>${T("Body")}</h4><pre class="x-term" style="white-space:pre-wrap;max-height:380px;overflow:auto">${r.body ? esc(r.binary ? T("Binary data ({s})", { s: size(r.size) }) : body) : `<span class="x-faint">${T("empty")}</span>`}</pre>
      <h4>${T("Headers")}</h4><table class="x-table">${r.headers.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td class="mono">${esc(v)}</td></tr>`).join("")}</table>`;
  }
  async function poll() {
    clearTimeout(timer);
    if (!cur) return;
    try {
      const j = await get(`/api/x/webhook-catcher/${cur.id}/requests?since=${last}`);
      if (j.requests.length) { reqs = [...j.requests, ...reqs].slice(0, 200); last = reqs[0].time; renderReqs(); if (!document.hasFocus()) document.title = `(${j.requests.length}) ` + document.title.replace(/^\(\d+\) /, ""); }
    } catch { /* try again */ }
    timer = setTimeout(poll, document.hidden ? 5000 : 1500);
  }
  addEventListener("focus", () => { document.title = document.title.replace(/^\(\d+\) /, ""); });
  root.addEventListener("click", async e => {
    const t = e.target;
    const b = t.closest("[data-b]"); if (b) open(bins.find(x => x.id === b.dataset.b));
    const r = t.closest("[data-r]"); if (r) { sel = r.dataset.r; renderReqs(); }
    const cp = t.closest("[data-copy]"); if (cp) window.Color.copy(cp.dataset.copy);
    const cb = t.closest("[data-copyb]"); if (cb) window.Color.copy(reqs.find(x => x.id === cb.dataset.copyb).body);
    if (t.closest(".wh-new")) { const j = await post("/api/x/webhook-catcher/create", { name: $(".wh-name").value }); $(".wh-name").value = ""; open(j.bin); }
    if (t.closest(".wh-clear")) { await get(`/api/x/webhook-catcher/${cur.id}/requests?clear=1`); reqs = []; renderReqs(); }
    if (t.closest(".wh-del") && confirm(T("Delete this webhook URL and its requests?"))) { await post("/api/x/webhook-catcher/delete", { id: cur.id }); cur = null; $(".wh-main").innerHTML = ""; loadBins(); }
  });
  loadBins().catch(e => { $(".wh-main").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
