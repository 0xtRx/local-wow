// JSON Schema validator and generator (the server checks with the jsonschema library).
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  const EX_SCHEMA = { $schema: "https://json-schema.org/draft/2020-12/schema", title: "User", type: "object", required: ["id", "email"],
    properties: { id: { type: "integer", minimum: 1 }, email: { type: "string", format: "email" }, age: { type: "integer", minimum: 0, maximum: 150 }, tags: { type: "array", items: { type: "string" }, uniqueItems: true } }, additionalProperties: false };
  const EX_DATA = { id: 0, email: "not-an-email", age: 200, tags: ["a", "a"], nickname: "x" };
  root.innerHTML = `<div class="x-stack"><div class="x-tabs js-tabs"><button type="button" class="tab-btn active" data-m="validate">${T("Validate")}</button><button type="button" class="tab-btn" data-m="generate">${T("Generate schema")}</button></div>
    <div class="js-val x-stack"><div class="x-split"><div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1">${T("Schema")}</h3><label class="btn ghost small">${T("Open file")}<input type="file" class="js-fs" accept=".json,.yaml,.yml" hidden></label></div><textarea class="x-mono js-schema" rows="16" spellcheck="false"></textarea></div>
      <div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1">${T("JSON data")}</h3><label class="btn ghost small">${T("Open file")}<input type="file" class="js-fd" accept=".json,.yaml,.yml" hidden></label></div><textarea class="x-mono js-data" rows="16" spellcheck="false"></textarea></div></div>
      <div class="x-row"><button type="button" class="btn primary js-go">${T("Validate")}</button><label class="check"><input type="checkbox" class="js-live" checked> ${T("Check while typing")}</label></div>
      <div class="card-panel js-res" hidden></div></div>
    <div class="js-gen x-stack" hidden><div class="x-split"><div class="card-panel x-stack"><h3>${T("Example JSON")}</h3><textarea class="x-mono js-ex" rows="16" spellcheck="false"></textarea>
        <div class="x-fields"><label>${T("Title")}<input type="text" class="js-title" placeholder="${T("optional")}"></label></div>
        <label class="check"><input type="checkbox" class="js-o" data-o="required" checked> ${T("Mark fields that are in every example as required")}</label>
        <label class="check"><input type="checkbox" class="js-o" data-o="formats" checked> ${T("Detect formats (date, e-mail, UUID, URL …)")}</label>
        <label class="check"><input type="checkbox" class="js-o" data-o="strict"> ${T("Forbid unknown fields (additionalProperties: false)")}</label>
        <label class="check"><input type="checkbox" class="js-o" data-o="enums"> ${T("Turn repeated values into enums")}</label>
        <label class="check"><input type="checkbox" class="js-o" data-o="examples"> ${T("Add example values")}</label>
        <label class="check"><input type="checkbox" class="js-o" data-o="each"> ${T("Top-level array is a list of examples")}</label></div>
      <div class="card-panel x-stack"><h3>${T("Schema")}</h3><pre class="x-term js-out" style="min-height:300px"></pre>
        <div class="x-row"><button type="button" class="btn primary js-copy">${T("Copy")}</button><button type="button" class="btn ghost js-dl">${T("Download")}</button><button type="button" class="btn ghost js-use">${T("Use for validation")}</button></div></div></div><p class="sn-err js-gerr"></p></div></div>`;
  const $ = s => root.querySelector(s);
  $(".js-schema").value = JSON.stringify(EX_SCHEMA, null, 2); $(".js-data").value = JSON.stringify(EX_DATA, null, 2);
  $(".js-ex").value = JSON.stringify([{ id: 1, name: "Lamp", price: 19.9, sku: "3f2b8c1e-4a5d-4e6f-8a9b-0c1d2e3f4a5b", added: "2024-05-01", tags: ["home"] }, { id: 2, name: "Chair", price: 49, sku: "9a8b7c6d-5e4f-4a3b-8c1d-0e9f8a7b6c5d", added: "2024-06-12" }], null, 2);
  $(".js-tabs").addEventListener("click", e => { const b = e.target.closest("[data-m]"); if (!b) return; root.querySelectorAll(".js-tabs .tab-btn").forEach(x => x.classList.toggle("active", x === b)); $(".js-val").hidden = b.dataset.m !== "validate"; $(".js-gen").hidden = b.dataset.m !== "generate"; if (b.dataset.m === "generate") gen(); });
  let timer, busy = false;
  async function validate() {
    if (busy) return; busy = true;
    try {
      const r = await post("/api/x/json-schema/validate", { schema: $(".js-schema").value, data: $(".js-data").value }), el = $(".js-res");
      el.hidden = false;
      if (!r.schema_ok) el.innerHTML = `<p class="x-note bad">${T("The schema itself is invalid")}: ${esc(r.schema_error)}${r.path ? ` <span class="x-mono">(${esc(r.path)})</span>` : ""}</p>`;
      else if (r.valid) el.innerHTML = `<p class="x-note"><span class="x-badge ok">✓</span> ${T("The data matches the schema.")}</p>`;
      else el.innerHTML = `<p><span class="x-badge bad">${T("{n} errors", { n: r.errors.length })}</span></p><table class="x-table"><tr><th>${T("Where")}</th><th>${T("Problem")}</th><th>${T("Rule")}</th></tr>${r.errors.map(e => `<tr><td class="x-mono">${esc(e.path === "/" ? T("(root)") : e.path)}</td><td>${esc(e.message)}</td><td class="x-mono x-faint">${esc(e.keyword)}</td></tr>`).join("")}</table>`;
    } catch (e) { $(".js-res").hidden = false; $(".js-res").innerHTML = `<p class="x-note bad">${esc(e.message)}</p>`; }
    finally { busy = false; }
  }
  async function gen() {
    $(".js-gerr").textContent = "";
    const o = {}; root.querySelectorAll(".js-o").forEach(c => { o[c.dataset.o] = c.checked ? "1" : "0"; });
    try { const r = await post("/api/x/json-schema/generate", { data: $(".js-ex").value, title: $(".js-title").value, ...o }); $(".js-out").textContent = JSON.stringify(r.schema, null, 2); }
    catch (e) { $(".js-gerr").textContent = e.message; }
  }
  $(".js-go").addEventListener("click", validate);
  root.addEventListener("input", e => {
    if (e.target.closest(".js-schema,.js-data") && $(".js-live").checked) { clearTimeout(timer); timer = setTimeout(validate, 500); }
    if (e.target.closest(".js-ex,.js-title")) { clearTimeout(timer); timer = setTimeout(gen, 400); }
  });
  root.addEventListener("change", async e => {
    if (e.target.closest(".js-o")) gen();
    const f = e.target.closest(".js-fs,.js-fd"); if (f && f.files[0]) { (f.classList.contains("js-fs") ? $(".js-schema") : $(".js-data")).value = await f.files[0].text(); f.value = ""; validate(); }
  });
  $(".js-copy").addEventListener("click", () => window.Color.copy($(".js-out").textContent));
  $(".js-dl").addEventListener("click", () => window.Color.download("schema.json", $(".js-out").textContent, "application/json"));
  $(".js-use").addEventListener("click", () => { $(".js-schema").value = $(".js-out").textContent; root.querySelector('[data-m="validate"]').click(); validate(); });
  validate();
})();
