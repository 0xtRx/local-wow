// OpenAPI / Swagger viewer with "try it" (requests go through the server).
(() => {
  const { T, esc, post, size } = window.LWX;
  const root = document.getElementById("app-root");
  const M = ["get", "post", "put", "patch", "delete", "head", "options"];
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack ov-load"><div class="x-row"><input type="text" class="ov-url x-mono" style="flex:1" placeholder="https://…/openapi.json"><button type="button" class="btn ghost ov-fetch">${T("Load URL")}</button><label class="btn ghost">${T("Open file")}<input type="file" class="ov-file" accept=".json,.yaml,.yml" hidden></label><button type="button" class="btn ghost ov-demo">${T("Example")}</button></div>
      <details><summary class="x-faint">${T("Or paste the spec")}</summary><textarea class="x-mono ov-paste" rows="8" spellcheck="false" placeholder="openapi: 3.0.0 …"></textarea><button type="button" class="btn ghost small ov-pgo">${T("Show")}</button></details><p class="sn-err ov-err"></p></div>
    <div class="ov-doc" hidden><div class="card-panel x-stack ov-info"></div><div class="ov-wrap"><div class="card-panel ov-nav"></div><div class="x-stack ov-main"></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  let spec = null, server = "", auth = {};
  const DEMO = { openapi: "3.0.3", info: { title: "Pet Store (example)", version: "1.0.0", description: "A small example API to show how the viewer works." }, servers: [{ url: "https://petstore3.swagger.io/api/v3" }],
    tags: [{ name: "pet", description: "Everything about your pets" }],
    paths: { "/pet/{petId}": { get: { tags: ["pet"], summary: "Find a pet by ID", parameters: [{ name: "petId", in: "path", required: true, schema: { type: "integer", example: 1 } }], responses: { 200: { description: "The pet", content: { "application/json": { schema: { $ref: "#/components/schemas/Pet" } } } }, 404: { description: "Not found" } } } },
      "/pet": { post: { tags: ["pet"], summary: "Add a pet", requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Pet" } } } }, responses: { 200: { description: "Created" } } } },
      "/pet/findByStatus": { get: { tags: ["pet"], summary: "Find pets by status", parameters: [{ name: "status", in: "query", schema: { type: "string", enum: ["available", "pending", "sold"], default: "available" } }], responses: { 200: { description: "List of pets", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Pet" } } } } } } } } },
    components: { schemas: { Pet: { type: "object", required: ["name"], properties: { id: { type: "integer", example: 10 }, name: { type: "string", example: "Rex" }, status: { type: "string", enum: ["available", "pending", "sold"] }, tags: { type: "array", items: { type: "string" } } } } } } };
  function ref(o, seen = new Set()) {
    if (!o || typeof o !== "object" || !o.$ref) return o;
    if (seen.has(o.$ref) || !o.$ref.startsWith("#/")) return { type: "object", description: o.$ref };
    seen.add(o.$ref);
    const r = o.$ref.slice(2).split("/").reduce((a, k) => a && a[k.replace(/~1/g, "/").replace(/~0/g, "~")], spec);
    return ref(r || {}, seen);
  }
  const refName = o => o && o.$ref ? o.$ref.split("/").pop() : "";
  function example(s, depth = 0) {
    s = ref(s); if (!s || depth > 6) return null;
    if (s.example !== undefined) return s.example;
    if (s.examples && Array.isArray(s.examples)) return s.examples[0];
    if (s.default !== undefined) return s.default;
    if (s.enum) return s.enum[0];
    if (s.allOf) return Object.assign({}, ...s.allOf.map(x => example(x, depth + 1)));
    if (s.oneOf || s.anyOf) return example((s.oneOf || s.anyOf)[0], depth + 1);
    const t = Array.isArray(s.type) ? s.type[0] : s.type || (s.properties ? "object" : "string");
    if (t === "object") return Object.fromEntries(Object.entries(s.properties || {}).map(([k, v]) => [k, example(v, depth + 1)]));
    if (t === "array") return [example(s.items || {}, depth + 1)];
    if (t === "integer" || t === "number") return 0;
    if (t === "boolean") return true;
    return { "date-time": "2024-01-01T12:00:00Z", date: "2024-01-01", email: "user@example.com", uuid: "123e4567-e89b-12d3-a456-426614174000", uri: "https://example.com" }[s.format] || "string";
  }
  function schemaHTML(s, depth = 0) {
    const name = refName(s); s = ref(s);
    if (!s || depth > 5) return "";
    const t = s.type || (s.properties ? "object" : s.items ? "array" : "");
    if (t === "array") return `<span class="ov-ty">[${schemaHTML(s.items || {}, depth + 1) || esc(refName(s.items) || (s.items && s.items.type) || "")}]</span>`;
    if (t === "object" || s.properties || s.allOf) {
      const props = s.allOf ? Object.assign({}, ...s.allOf.map(x => ref(x).properties || {})) : s.properties || {}, req = new Set([...(s.required || []), ...((s.allOf || []).flatMap(x => ref(x).required || []))]);
      return `<div class="ov-sch">${name ? `<b>${esc(name)}</b> ` : ""}{${Object.entries(props).map(([k, v]) => { const rv = ref(v); return `<div class="ov-prop"><span class="x-mono">${esc(k)}${req.has(k) ? '<i class="ov-req">*</i>' : ""}</span> <span class="ov-ty">${esc(rv.type || refName(v) || "")}${rv.format ? ` (${esc(rv.format)})` : ""}${rv.enum ? ` ∈ ${esc(rv.enum.join(" | "))}` : ""}</span>${rv.description ? ` <span class="x-faint">${esc(rv.description)}</span>` : ""}${(rv.type === "object" || rv.properties || rv.type === "array") && depth < 3 ? schemaHTML(v, depth + 1) : ""}</div>`; }).join("")}}</div>`;
    }
    return `<span class="ov-ty">${esc(t)}${s.format ? ` (${esc(s.format)})` : ""}</span>`;
  }
  function servers() {
    if (spec.servers && spec.servers.length) return spec.servers.map(s => s.url.replace(/\{(\w+)\}/g, (m, k) => (s.variables && s.variables[k] && s.variables[k].default) || m));
    if (spec.swagger) return (spec.schemes || ["https"]).map(sc => `${sc}://${spec.host || "localhost"}${spec.basePath || ""}`);
    return [""];
  }
  function load(obj) {
    if (!obj || typeof obj !== "object" || !obj.paths) throw new Error(T("This is not an OpenAPI or Swagger file (paths are missing)."));
    spec = obj; const sv = servers(); server = sv[0] || "";
    const sec = Object.entries((spec.components && spec.components.securitySchemes) || spec.securityDefinitions || {});
    $(".ov-doc").hidden = false;
    $(".ov-info").innerHTML = `<div class="x-row"><b class="cm-title" style="flex:1">${esc(spec.info?.title || "API")}</b><span class="x-badge">${esc(spec.info?.version || "")}</span><span class="x-badge">${spec.openapi ? "OpenAPI " + esc(spec.openapi) : "Swagger " + esc(spec.swagger || "")}</span></div>
      ${spec.info?.description ? `<p class="x-faint ov-desc">${esc(spec.info.description)}</p>` : ""}
      <div class="x-fields"><label>${T("Server")}<select class="ov-srv">${sv.map(u => `<option>${esc(u)}</option>`).join("")}<option value="__custom">${T("Other…")}</option></select></label>
      ${sec.map(([k, s]) => `<label>${esc(k)} <span class="x-faint">(${esc(s.type === "http" ? s.scheme : s.type)}${s.in ? ", " + esc(s.in) + ": " + esc(s.name) : ""})</span><input type="text" class="x-mono" data-auth="${esc(k)}" placeholder="${s.type === "http" && s.scheme === "basic" || s.type === "basic" ? "user:password" : T("Token or key")}"></label>`).join("")}</div>`;
    const ops = [];
    for (const [p, item] of Object.entries(spec.paths)) for (const m of M) if (item[m]) ops.push({ path: p, method: m, op: item[m], common: item.parameters || [] });
    const tags = [...new Set(ops.flatMap(o => o.op.tags && o.op.tags.length ? o.op.tags : ["default"]))];
    $(".ov-nav").innerHTML = `<input type="search" class="ov-q" placeholder="${T("Filter endpoints…")}"><div class="ov-navl">${tags.map(t => `<a class="ov-navt" href="#ov-tag-${esc(t)}">${esc(t)}</a>`).join("")}</div><p class="x-faint">${T("{n} endpoints", { n: ops.length })}</p>`;
    $(".ov-main").innerHTML = tags.map(t => {
      const td = (spec.tags || []).find(x => x.name === t);
      return `<div class="card-panel x-stack ov-tag" id="ov-tag-${esc(t)}"><div><b class="cm-title">${esc(t)}</b>${td && td.description ? ` <span class="x-faint">${esc(td.description)}</span>` : ""}</div>` +
        ops.map((o, i) => [o, i]).filter(([o]) => (o.op.tags && o.op.tags.length ? o.op.tags : ["default"]).includes(t)).map(([o, i]) => `<details class="ov-op" data-op="${i}" data-s="${esc((o.method + " " + o.path + " " + (o.op.summary || "")).toLowerCase())}"><summary><span class="ov-m ov-${o.method}">${o.method.toUpperCase()}</span><span class="x-mono ov-path${o.op.deprecated ? " ov-dep" : ""}">${esc(o.path)}</span><span class="x-faint">${esc(o.op.summary || "")}</span></summary><div class="ov-body"></div></details>`).join("") + `</div>`;
    }).join("");
    $(".ov-main")._ops = ops;
  }
  function params(o) {
    const all = [...o.common, ...(o.op.parameters || [])].map(p => ref(p));
    return all.filter((p, i) => all.findIndex(q => q.name === p.name && q.in === p.in) === i);
  }
  function body(o) {
    if (o.op.requestBody) { const rb = ref(o.op.requestBody), ct = Object.keys(rb.content || {})[0]; return ct ? { ct, schema: rb.content[ct].schema, ex: rb.content[ct].example, required: rb.required, desc: rb.description } : null; }
    const b = params(o).find(p => p.in === "body"); if (b) return { ct: (spec.consumes || ["application/json"])[0], schema: b.schema, required: b.required, desc: b.description };
    const fd = params(o).filter(p => p.in === "formData"); if (fd.length) return { ct: "application/x-www-form-urlencoded", schema: { type: "object", properties: Object.fromEntries(fd.map(p => [p.name, p])) } };
    return null;
  }
  function opHTML(o) {
    const ps = params(o).filter(p => !["body", "formData"].includes(p.in)), b = body(o);
    const ex = b ? (b.ex !== undefined ? b.ex : example(b.schema)) : null;
    return `${o.op.description ? `<p class="x-faint">${esc(o.op.description)}</p>` : ""}
      ${ps.length ? `<h3>${T("Parameters")}</h3><table class="x-table"><tr><th>${T("Name")}</th><th>${T("In")}</th><th>${T("Type")}</th><th>${T("Value")}</th></tr>${ps.map((p, i) => { const s = ref(p.schema || p); return `<tr><td class="x-mono">${esc(p.name)}${p.required ? '<i class="ov-req">*</i>' : ""}${p.description ? `<div class="x-faint">${esc(p.description)}</div>` : ""}</td><td>${esc(p.in)}</td><td class="ov-ty">${esc(s.type || "")}${s.enum ? " ∈ " + esc(s.enum.join(" | ")) : ""}</td><td>${s.enum ? `<select data-p="${i}">${p.required ? "" : "<option></option>"}${s.enum.map(v => `<option${v === (s.default ?? p.example) ? " selected" : ""}>${esc(v)}</option>`).join("")}</select>` : `<input type="text" class="x-mono" data-p="${i}" value="${esc(p.example ?? s.example ?? s.default ?? "")}">`}</td></tr>`; }).join("")}</table>` : ""}
      ${b ? `<h3>${T("Request body")} <span class="x-faint">${esc(b.ct)}</span></h3>${schemaHTML(b.schema)}<textarea class="x-mono ov-rb" rows="${Math.min(14, JSON.stringify(ex, null, 2).split("\n").length + 1)}" spellcheck="false">${esc(typeof ex === "string" ? ex : JSON.stringify(ex, null, 2))}</textarea>` : ""}
      <h3>${T("Responses")}</h3>${Object.entries(o.op.responses || {}).map(([c, r]) => { r = ref(r); const ct = r.content ? Object.keys(r.content)[0] : null, sch = ct ? r.content[ct].schema : r.schema; return `<div class="ov-resp"><span class="x-badge ${/^2/.test(c) ? "ok" : /^[45]/.test(c) ? "bad" : ""}">${esc(c)}</span> ${esc(r.description || "")} ${ct ? `<span class="x-faint">${esc(ct)}</span>` : ""}${sch ? schemaHTML(sch) : ""}</div>`; }).join("")}
      <div class="x-row"><button type="button" class="btn primary small ov-try">▶ ${T("Try it")}</button><span class="x-faint ov-url2 x-mono"></span></div><div class="ov-res" hidden><div class="ov-rmeta"></div><pre class="x-term ov-rout"></pre></div>`;
  }
  async function tryIt(det) {
    const o = $(".ov-main")._ops[+det.dataset.op], ps = params(o).filter(p => !["body", "formData"].includes(p.in)), b = body(o);
    let path = o.path; const query = [], headers = [];
    ps.forEach((p, i) => {
      const v = det.querySelector(`[data-p="${i}"]`).value; if (v === "" && !p.required) return;
      if (p.in === "path") path = path.replace(`{${p.name}}`, encodeURIComponent(v));
      else if (p.in === "query") query.push({ k: p.name, v, on: true });
      else if (p.in === "header") headers.push({ k: p.name, v, on: true });
      else if (p.in === "cookie") headers.push({ k: "Cookie", v: `${p.name}=${v}`, on: true });
    });
    const sec = Object.entries((spec.components && spec.components.securitySchemes) || spec.securityDefinitions || {});
    let authObj = null;
    sec.forEach(([k, s]) => {
      const v = (auth[k] || "").trim(); if (!v) return;
      if ((s.type === "http" && s.scheme === "bearer") || s.type === "oauth2" || s.type === "openIdConnect") headers.push({ k: "Authorization", v: "Bearer " + v, on: true });
      else if ((s.type === "http" && s.scheme === "basic") || s.type === "basic") { const [u, ...pw] = v.split(":"); authObj = { type: "basic", user: u, password: pw.join(":") }; }
      else if (s.type === "apiKey") { if (s.in === "query") query.push({ k: s.name, v, on: true }); else headers.push({ k: s.in === "cookie" ? "Cookie" : s.name, v: s.in === "cookie" ? `${s.name}=${v}` : v, on: true }); }
    });
    const ta = det.querySelector(".ov-rb");
    if (b) headers.push({ k: "Content-Type", v: b.ct, on: true });
    const url = server.replace(/\/$/, "") + path;
    det.querySelector(".ov-url2").textContent = o.method.toUpperCase() + " " + url;
    const res = det.querySelector(".ov-res"); res.hidden = false; det.querySelector(".ov-rout").textContent = T("Sending…"); det.querySelector(".ov-rmeta").innerHTML = "";
    try {
      const r = await post("/api/x/openapi-viewer/send", { req: JSON.stringify({ url, method: o.method.toUpperCase(), params: query, headers, auth: authObj, body_type: ta ? (/json/.test(b.ct) ? "json" : "text") : "none", body: ta ? ta.value : "" }) });
      let t = r.text ?? T("(binary answer, {s})", { s: size(r.size) }); try { t = JSON.stringify(JSON.parse(t), null, 2); } catch { /* text */ }
      det.querySelector(".ov-rout").textContent = t;
      det.querySelector(".ov-rmeta").innerHTML = `<span class="x-badge ${r.status < 300 ? "ok" : r.status < 400 ? "warn" : "bad"}">${r.status} ${esc(r.reason || "")}</span> <span class="x-faint">${r.ms} ms · ${size(r.size)} · ${esc(r.content_type || "")}</span>`;
    } catch (e) { det.querySelector(".ov-rout").textContent = e.message; }
  }
  async function parseText(text) {
    $(".ov-err").textContent = "";
    try {
      let obj; try { obj = JSON.parse(text); } catch { const r = await post("/api/util/yaml", { text, direction: "yaml2json", indent: 0 }); obj = JSON.parse(r.result); }
      load(obj);
    } catch (e) { $(".ov-err").textContent = e.message; }
  }
  root.addEventListener("toggle", e => { const d = e.target; if (d.classList && d.classList.contains("ov-op") && d.open && !d.querySelector(".ov-body").innerHTML) d.querySelector(".ov-body").innerHTML = opHTML($(".ov-main")._ops[+d.dataset.op]); }, true);
  root.addEventListener("click", e => { const t = e.target.closest(".ov-try"); if (t) tryIt(t.closest(".ov-op")); });
  root.addEventListener("input", e => {
    if (e.target.dataset.auth) auth[e.target.dataset.auth] = e.target.value;
    if (e.target.closest(".ov-q")) { const q = e.target.value.toLowerCase(); root.querySelectorAll(".ov-op").forEach(d => { d.hidden = q && !d.dataset.s.includes(q); }); root.querySelectorAll(".ov-tag").forEach(t => { t.hidden = ![...t.querySelectorAll(".ov-op")].some(d => !d.hidden); }); }
  });
  root.addEventListener("change", async e => {
    if (e.target.closest(".ov-srv")) { if (e.target.value === "__custom") { const u = prompt(T("Server URL"), server); if (u) { server = u; e.target.insertAdjacentHTML("afterbegin", `<option selected>${esc(u)}</option>`); } } else server = e.target.value; }
    if (e.target.closest(".ov-file") && e.target.files[0]) { parseText(await e.target.files[0].text()); e.target.value = ""; }
  });
  $(".ov-fetch").addEventListener("click", async () => { $(".ov-err").textContent = ""; try { const r = await post("/api/x/openapi-viewer/fetch", { url: $(".ov-url").value.trim() }); parseText(r.text); } catch (e) { $(".ov-err").textContent = e.message; } });
  $(".ov-pgo").addEventListener("click", () => parseText($(".ov-paste").value));
  $(".ov-demo").addEventListener("click", () => load(DEMO));
})();
