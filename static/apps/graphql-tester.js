// GraphQL tester: queries, variables, headers, schema explorer by introspection. The server sends the requests.
(() => {
  const { T, esc, post, size } = window.LWX;
  const root = document.getElementById("app-root");
  const INTRO = `query IntrospectionQuery { __schema { queryType { name } mutationType { name } subscriptionType { name }
    types { kind name description fields(includeDeprecated: true) { name description isDeprecated deprecationReason args { name description type { ...TypeRef } defaultValue } type { ...TypeRef } }
      inputFields { name description type { ...TypeRef } defaultValue } enumValues(includeDeprecated: true) { name description } } } }
  fragment TypeRef on __Type { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } }`;
  const st = JSON.parse(localStorage.getItem("lw-gql") || "{}");
  st.url = st.url || "https://countries.trevorblades.com/"; st.query = st.query || "query {\n  countries(filter: { code: { in: [\"DE\", \"AT\", \"CH\"] } }) {\n    code\n    name\n    capital\n    currency\n  }\n}";
  st.vars = st.vars || "{}"; st.headers = st.headers || [{ k: "", v: "" }]; st.saved = st.saved || [];
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-row gq-top"><input type="text" class="gq-url x-mono" style="flex:1" placeholder="https://…/graphql"><label class="check"><input type="checkbox" class="gq-k"> ${T("Ignore TLS errors")}</label><button type="button" class="btn ghost gq-schema">${T("Load schema")}</button><button type="button" class="btn primary gq-run">▶ ${T("Run")}</button></div>
    <div class="gq-grid"><div class="card-panel x-stack gq-docs"><div class="x-row"><h3 style="flex:1">${T("Schema")}</h3><button type="button" class="x-icon-btn gq-back" hidden>←</button></div><input type="search" class="gq-find" placeholder="${T("Search types and fields…")}"><div class="gq-tree x-faint">${T("Load the schema to browse types and fields.")}</div></div>
      <div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1">${T("Query")}</h3><select class="gq-saved" style="width:auto"></select><button type="button" class="btn ghost small gq-save">${T("Save")}</button><button type="button" class="btn ghost small gq-pretty">${T("Format")}</button></div>
        <textarea class="x-mono gq-q" rows="16" spellcheck="false"></textarea>
        <div class="x-tabs gq-tabs"><button type="button" class="tab-btn active" data-t="vars">${T("Variables")}</button><button type="button" class="tab-btn" data-t="headers">${T("Headers")}</button></div>
        <textarea class="x-mono gq-v" rows="5" spellcheck="false"></textarea><div class="gq-h x-stack" hidden></div><p class="x-faint">Ctrl+Enter = ${T("Run")}</p></div>
      <div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1">${T("Response")}</h3><span class="gq-meta x-faint"></span><button type="button" class="btn ghost small gq-copy">${T("Copy")}</button></div><pre class="x-term gq-out"></pre></div></div></div>`;
  const $ = s => root.querySelector(s);
  let schema = null, types = {}, hist = [];
  const persist = () => { st.url = $(".gq-url").value; st.query = $(".gq-q").value; st.vars = $(".gq-v").value; localStorage.setItem("lw-gql", JSON.stringify(st)); };
  $(".gq-url").value = st.url; $(".gq-q").value = st.query; $(".gq-v").value = st.vars;
  function headersUI() {
    $(".gq-h").innerHTML = st.headers.map((h, i) => `<div class="x-row"><input type="text" class="x-mono" data-hk="${i}" value="${esc(h.k)}" placeholder="Authorization"><input type="text" class="x-mono" data-hv="${i}" value="${esc(h.v)}" placeholder="Bearer …" style="flex:2"><button type="button" class="x-icon-btn" data-hd="${i}">✕</button></div>`).join("") + `<button type="button" class="btn ghost small gq-hadd">＋ ${T("Header")}</button>`;
  }
  function savedUI() { $(".gq-saved").innerHTML = `<option value="">${T("Saved queries")} (${st.saved.length})</option>` + st.saved.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join(""); }
  headersUI(); savedUI();
  async function send(query, variables) {
    persist();
    return post("/api/x/graphql-tester/send", { req: JSON.stringify({ url: $(".gq-url").value.trim(), query, variables, headers: st.headers.filter(h => h.k), insecure: $(".gq-k").checked }) });
  }
  async function run() {
    $(".gq-out").textContent = T("Sending…"); $(".gq-meta").textContent = "";
    try {
      const op = /^\s*(?:query|mutation|subscription)\s+(\w+)/m.exec($(".gq-q").value);
      const r = await send($(".gq-q").value, $(".gq-v").value || "{}");
      let body = r.text ?? ""; try { body = JSON.stringify(JSON.parse(body), null, 2); } catch { /* keep text */ }
      $(".gq-out").textContent = body;
      const errs = (() => { try { return (JSON.parse(r.text).errors || []).length; } catch { return 0; } })();
      $(".gq-meta").innerHTML = `<span class="x-badge ${r.status < 300 && !errs ? "ok" : "bad"}">${r.status}</span> ${r.ms} ms · ${size(r.size)}${errs ? " · " + T("{n} errors", { n: errs }) : ""}${op ? " · " + esc(op[1]) : ""}`;
    } catch (e) { $(".gq-out").textContent = e.message; }
  }
  const tname = t => t.kind === "NON_NULL" ? tname(t.ofType) + "!" : t.kind === "LIST" ? "[" + tname(t.ofType) + "]" : t.name;
  const base = t => t.ofType ? base(t.ofType) : t.name;
  async function loadSchema() {
    $(".gq-tree").textContent = T("Loading…");
    try {
      const r = await send(INTRO, "{}"), j = JSON.parse(r.text || "{}");
      if (!j.data) throw new Error((j.errors && j.errors[0] && j.errors[0].message) || T("The server did not return a schema (is introspection switched off?)."));
      schema = j.data.__schema; types = Object.fromEntries(schema.types.map(t => [t.name, t])); hist = []; showRoot();
    } catch (e) { $(".gq-tree").textContent = e.message; }
  }
  function showRoot() {
    $(".gq-back").hidden = true;
    const roots = [["Query", schema.queryType], ["Mutation", schema.mutationType], ["Subscription", schema.subscriptionType]].filter(x => x[1]);
    const other = schema.types.filter(t => !t.name.startsWith("__") && !roots.some(r => r[1].name === t.name)).sort((a, b) => a.name.localeCompare(b.name));
    $(".gq-tree").innerHTML = `<div class="gq-sec">${T("Root types")}</div>` + roots.map(([l, t]) => `<a class="gq-t" data-type="${esc(t.name)}">${l}: <b>${esc(t.name)}</b></a>`).join("") +
      `<div class="gq-sec">${T("All types")} (${other.length})</div>` + other.map(t => `<a class="gq-t" data-type="${esc(t.name)}"><b>${esc(t.name)}</b> <span class="x-faint">${t.kind.toLowerCase()}</span></a>`).join("");
  }
  function showType(name, push = true) {
    const t = types[name]; if (!t) return; if (push) hist.push(name); $(".gq-back").hidden = false;
    const f = (t.fields || t.inputFields || []);
    $(".gq-tree").innerHTML = `<div class="gq-head"><b>${esc(t.name)}</b> <span class="x-faint">${t.kind.toLowerCase()}</span></div>${t.description ? `<p class="x-faint">${esc(t.description)}</p>` : ""}` +
      f.map(x => `<div class="gq-f${x.isDeprecated ? " dep" : ""}"><a class="gq-ins" data-ins="${esc(x.name)}" title="${T("Insert into the query")}">${esc(x.name)}</a>${x.args && x.args.length ? `<span class="x-faint">(${x.args.map(a => `${esc(a.name)}: <a class="gq-t" data-type="${esc(base(a.type))}">${esc(tname(a.type))}</a>`).join(", ")})</span>` : ""}: <a class="gq-t" data-type="${esc(base(x.type))}">${esc(tname(x.type))}</a>${x.description ? `<div class="x-faint">${esc(x.description)}</div>` : ""}</div>`).join("") +
      (t.enumValues || []).map(v => `<div class="gq-f"><b>${esc(v.name)}</b>${v.description ? ` <span class="x-faint">${esc(v.description)}</span>` : ""}</div>`).join("");
  }
  function find(q) {
    if (!schema) return; if (!q) return showRoot();
    q = q.toLowerCase(); const hits = [];
    for (const t of schema.types) { if (t.name.startsWith("__")) continue; if (t.name.toLowerCase().includes(q)) hits.push(`<a class="gq-t" data-type="${esc(t.name)}"><b>${esc(t.name)}</b></a>`); (t.fields || []).forEach(f => { if (f.name.toLowerCase().includes(q)) hits.push(`<a class="gq-t" data-type="${esc(t.name)}">${esc(t.name)}.<b>${esc(f.name)}</b></a>`); }); }
    $(".gq-tree").innerHTML = hits.slice(0, 200).join("") || `<p class="x-faint">${T("Nothing found.")}</p>`;
  }
  function pretty(q) {
    let out = "", ind = 0, inStr = false;
    const s = q.replace(/\s+/g, " ").trim();
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '"' && s[i - 1] !== "\\") inStr = !inStr;
      if (inStr) { out += c; continue; }
      if (c === "{") { ind++; out = out.trimEnd() + " {\n" + "  ".repeat(ind); }
      else if (c === "}") { ind = Math.max(0, ind - 1); out = out.trimEnd() + "\n" + "  ".repeat(ind) + "}\n" + "  ".repeat(ind); }
      else if (c === " " && /[\w)"]$/.test(out) && /[\w.@]/.test(s[i + 1]) && !openParen(out)) out += "\n" + "  ".repeat(ind);
      else if (c === " " && /\n\s*$/.test(out)) { /* skip */ }
      else out += c;
    }
    return out.replace(/\n\s*\n/g, "\n").trim();
  }
  const openParen = s => (s.match(/\(/g) || []).length > (s.match(/\)/g) || []).length;
  root.addEventListener("click", e => {
    const t = e.target.closest("[data-type]"); if (t) { showType(t.dataset.type); return; }
    const ins = e.target.closest("[data-ins]");
    if (ins) { const ta = $(".gq-q"), p = ta.selectionStart; ta.setRangeText(ins.dataset.ins + "\n", p, ta.selectionEnd, "end"); ta.focus(); persist(); }
    const hd = e.target.closest("[data-hd]"); if (hd) { st.headers.splice(+hd.dataset.hd, 1); if (!st.headers.length) st.headers.push({ k: "", v: "" }); headersUI(); persist(); }
    if (e.target.closest(".gq-hadd")) { st.headers.push({ k: "", v: "" }); headersUI(); }
    const tb = e.target.closest(".gq-tabs [data-t]"); if (tb) { root.querySelectorAll(".gq-tabs .tab-btn").forEach(x => x.classList.toggle("active", x === tb)); $(".gq-v").hidden = tb.dataset.t !== "vars"; $(".gq-h").hidden = tb.dataset.t !== "headers"; }
  });
  root.addEventListener("input", e => {
    const k = e.target.dataset.hk ?? e.target.dataset.hv; if (k != null) { st.headers[+k][e.target.dataset.hk != null ? "k" : "v"] = e.target.value; persist(); }
    if (e.target.closest(".gq-q,.gq-v,.gq-url")) persist();
  });
  $(".gq-back").addEventListener("click", () => { hist.pop(); const p = hist[hist.length - 1]; p ? showType(p, false) : showRoot(); });
  $(".gq-find").addEventListener("input", e => find(e.target.value.trim()));
  $(".gq-run").addEventListener("click", run); $(".gq-schema").addEventListener("click", loadSchema);
  $(".gq-pretty").addEventListener("click", () => { $(".gq-q").value = pretty($(".gq-q").value); persist(); });
  $(".gq-copy").addEventListener("click", () => window.Color.copy($(".gq-out").textContent));
  $(".gq-save").addEventListener("click", () => { const n = prompt(T("Name for this query")); if (!n) return; st.saved.push({ name: n, query: $(".gq-q").value, vars: $(".gq-v").value, url: $(".gq-url").value }); persist(); savedUI(); });
  $(".gq-saved").addEventListener("change", e => { const s = st.saved[+e.target.value]; if (s) { $(".gq-q").value = s.query; $(".gq-v").value = s.vars; if (s.url) $(".gq-url").value = s.url; persist(); } e.target.value = ""; });
  addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); } });
})();
