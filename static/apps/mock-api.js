// Mock JSON API: define routes with JSON answers, each API gets a real URL on this server.
(() => {
  const { T, esc, get, post } = window.LWX;
  const root = document.getElementById("app-root");
  const SAMPLE = () => ({ name: T("My test API"), cors: true, routes: [
    { method: "GET", path: "/users", status: 200, type: "json", delay: 0, headers: "", body: '[\n  {"id": 1, "name": "Alex"},\n  {"id": 2, "name": "Sam"}\n]' },
    { method: "GET", path: "/users/{id}", status: 200, type: "json", delay: 0, headers: "", body: '{"id": "{{id}}", "name": "User {{id}}"}' },
    { method: "POST", path: "/users", status: 201, type: "json", delay: 300, headers: "", body: '{"ok": true}' }] });
  let apis = [], cur = null;
  root.innerHTML = `<div class="x-side"><div class="card-panel x-stack"><button type="button" class="btn primary small mk-new">+ ${T("New mock API")}</button><div class="mk-list"></div></div><div class="x-stack mk-edit"></div></div>`;
  const $ = s => root.querySelector(s);
  const base = a => `${location.origin}/mock/${a.id}`;
  async function load(sel) { apis = (await get("/api/x/mock-api/list")).apis; if (sel) cur = JSON.parse(JSON.stringify(apis.find(a => a.id === sel) || cur)); if (!cur) cur = apis[0] ? JSON.parse(JSON.stringify(apis[0])) : SAMPLE(); list(); edit(); }
  function list() { $(".mk-list").innerHTML = apis.map(a => `<button type="button" class="vc-item ${cur && a.id === cur.id ? "active" : ""}" data-id="${a.id}"><span class="vc-av">${a.routes.length}</span><span><b>${esc(a.name)}</b><small>/mock/${a.id}</small></span></button>`).join("") || `<p class="x-faint">${T("Nothing saved yet.")}</p>`; }
  function edit() {
    const a = cur;
    $(".mk-edit").innerHTML = `<div class="card-panel x-stack"><div class="x-row"><input type="text" class="mk-name" value="${esc(a.name)}" style="flex:1;font-weight:700"><label class="check"><input type="checkbox" class="mk-cors" ${a.cors ? "checked" : ""}> CORS</label>
        <button type="button" class="btn primary mk-save">${T("Save")}</button>${a.id ? `<button type="button" class="btn ghost mk-del">${T("Delete")}</button>` : ""}</div>
        ${a.id ? `<div class="x-row"><code class="mk-base">${esc(base(a))}</code><button type="button" class="btn ghost small" data-copy="${esc(base(a))}">${T("Copy")}</button></div>` : `<p class="x-faint" style="margin:0">${T("Save to get the address.")}</p>`}
        <p class="x-faint" style="margin:0">${T("Use {name} in a path for a variable part, and {{name}} in the answer to repeat it (query parameters work too). These addresses answer without a login.")}</p></div>
      ${a.routes.map((r, i) => `<div class="card-panel x-stack mk-route" data-i="${i}"><div class="x-row"><select data-k="method">${["GET", "POST", "PUT", "PATCH", "DELETE", "ANY"].map(m => `<option ${r.method === m ? "selected" : ""}>${m}</option>`).join("")}</select>
          <input type="text" data-k="path" value="${esc(r.path)}" class="mono" style="flex:1"><label>${T("Status")} <input type="number" data-k="status" value="${r.status}" style="width:80px"></label><label>${T("Delay")} <input type="number" data-k="delay" value="${r.delay}" style="width:80px"> ms</label>
          <select data-k="type"><option value="json" ${r.type === "json" ? "selected" : ""}>JSON</option><option value="text" ${r.type === "text" ? "selected" : ""}>${T("Text")}</option><option value="html" ${r.type === "html" ? "selected" : ""}>HTML</option></select>
          ${a.id && r.method !== "ANY" ? `<a class="x-icon-btn" target="_blank" href="${esc(base(a) + r.path.replace(/\{(\w+)\}/g, "1"))}" title="${T("Open")}">↗</a>` : ""}<button type="button" class="x-icon-btn danger" data-rm="${i}">✕</button></div>
        <textarea data-k="body" class="mono" rows="${Math.min(12, Math.max(3, r.body.split("\n").length))}">${esc(r.body)}</textarea><span class="mk-err sn-err"></span>
        <details><summary class="x-faint">${T("Extra headers")}</summary><textarea data-k="headers" class="mono" rows="2" placeholder="X-Total-Count: 2">${esc(r.headers || "")}</textarea></details></div>`).join("")}
      <button type="button" class="btn ghost mk-add">+ ${T("Add route")}</button>`;
    check();
  }
  function check() { root.querySelectorAll(".mk-route").forEach(el => { const r = cur.routes[+el.dataset.i]; let m = ""; if (r.type === "json" && r.body.trim()) { try { JSON.parse(r.body.replace(/\{\{\w+\}\}/g, "0")); } catch (e) { m = T("The JSON is not valid: {e}", { e: e.message }); } } el.querySelector(".mk-err").textContent = m; }); }
  root.addEventListener("input", e => {
    const t = e.target, rt = t.closest(".mk-route");
    if (rt && t.dataset.k) { cur.routes[+rt.dataset.i][t.dataset.k] = t.type === "number" ? +t.value : t.value; if (t.dataset.k === "body") check(); }
    if (t.classList.contains("mk-name")) cur.name = t.value; if (t.classList.contains("mk-cors")) cur.cors = t.checked;
  });
  root.addEventListener("change", e => { const rt = e.target.closest(".mk-route"); if (rt && e.target.tagName === "SELECT") { cur.routes[+rt.dataset.i][e.target.dataset.k] = e.target.value; edit(); } });
  root.addEventListener("click", async e => {
    const t = e.target, it = t.closest("[data-id]");
    if (it) { cur = JSON.parse(JSON.stringify(apis.find(a => a.id === it.dataset.id))); list(); edit(); }
    if (t.closest(".mk-new")) { cur = SAMPLE(); list(); edit(); }
    if (t.closest(".mk-add")) { cur.routes.push({ method: "GET", path: "/new", status: 200, type: "json", delay: 0, headers: "", body: "{}" }); edit(); }
    if (t.dataset.rm) { cur.routes.splice(+t.dataset.rm, 1); edit(); }
    const cp = t.closest("[data-copy]"); if (cp) window.Color.copy(cp.dataset.copy);
    if (t.closest(".mk-save")) { try { const j = await post("/api/x/mock-api/save", { api: JSON.stringify(cur) }); cur = j.api; window.Color.toast(T("Saved.")); load(cur.id); } catch (err) { window.Color.toast(err.message); } }
    if (t.closest(".mk-del") && confirm(T("Delete this mock API?"))) { await post("/api/x/mock-api/delete", { id: cur.id }); cur = null; load(); }
  });
  load().catch(e => { $(".mk-edit").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
