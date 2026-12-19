// Config validator: .env, YAML, JSON, TOML and INI checked on the server, problems listed by line.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack"><div class="x-row"><label>${T("Format")} <select class="cv-kind"><option value="auto">${T("Detect")}</option><option value="env">.env</option><option value="yaml">YAML</option><option value="json">JSON</option><option value="toml">TOML</option><option value="ini">INI</option></select></label>
      <span style="flex:1"></span><button type="button" class="btn ghost small cv-open">${T("Open file")}</button><input type="file" class="cv-file" hidden></div>
      <div class="cv-ed"><pre class="cv-gut mono"></pre><textarea class="cv-text mono" spellcheck="false" rows="20"></textarea></div>
      <details><summary>${T("Compare with a .env.example (optional)")}</summary><textarea class="cv-ex mono" rows="6" placeholder="DB_HOST=\nDB_PASSWORD=\nAPP_URL="></textarea></details></div>
    <div class="card-panel x-stack cv-out"></div></div>`;
  const $ = s => root.querySelector(s);
  $(".cv-text").value = "# Example .env\nAPP_URL=https://example.com\nDB_HOST = localhost\nDB_PASSWORD=changeme\nGREETING=Hello world\nDB_HOST=db\nSECRET=\"abc\n";
  let t, issues = [];
  async function check() {
    try {
      const j = await post("/api/x/config-validator/check", { text: $(".cv-text").value, kind: $(".cv-kind").value, example: $(".cv-ex").value });
      issues = j.issues; gutter();
      const n = l => j.issues.filter(i => i.level === l).length;
      $(".cv-out").innerHTML = `<div class="x-row"><span class="x-badge ${j.ok ? (n("warn") ? "warn" : "ok") : "bad"}" style="font-size:14px">${j.ok ? (n("warn") ? "⚠ " + T("Valid, with warnings") : "✓ " + T("Valid")) : "✗ " + T("Errors found")}</span><span class="x-faint">${T("Format")}: ${esc(j.kind.toUpperCase())} · ${T("{n} keys", { n: j.keys.length })}</span></div>
        ${j.issues.map(i => `<button type="button" class="cv-issue cv-${i.level}" data-line="${i.line}"><b>${T("Line {n}", { n: i.line || "?" })}</b> ${esc(T(i.msg))}</button>`).join("") || `<p class="x-muted">${T("No problems found.")}</p>`}
        ${j.missing.length ? `<div class="x-note warn"><b>${T("Missing compared to the example:")}</b> ${j.missing.map(esc).join(", ")}</div>` : ""}${j.extra.length ? `<div class="x-note"><b>${T("Not in the example:")}</b> ${j.extra.map(esc).join(", ")}</div>` : ""}`;
    } catch (e) { $(".cv-out").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  function gutter() {
    const n = $(".cv-text").value.split("\n").length, by = {};
    issues.forEach(i => { if (!by[i.line] || i.level === "error") by[i.line] = i.level; });
    $(".cv-gut").innerHTML = Array.from({ length: n }, (_, i) => `<span class="${by[i + 1] ? "cv-g-" + by[i + 1] : ""}">${i + 1}</span>`).join("\n");
  }
  const sched = () => { clearTimeout(t); t = setTimeout(check, 350); gutter(); };
  $(".cv-text").addEventListener("input", sched); $(".cv-ex").addEventListener("input", sched); $(".cv-kind").addEventListener("change", check);
  $(".cv-text").addEventListener("scroll", () => { $(".cv-gut").scrollTop = $(".cv-text").scrollTop; });
  $(".cv-open").addEventListener("click", () => $(".cv-file").click());
  $(".cv-file").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; $(".cv-text").value = await f.text(); const ext = f.name.split(".").pop().toLowerCase(); $(".cv-kind").value = { yml: "yaml", yaml: "yaml", json: "json", toml: "toml", ini: "ini", cfg: "ini", conf: "ini", env: "env" }[ext] || (f.name.startsWith(".env") ? "env" : "auto"); check(); });
  root.addEventListener("click", e => { const b = e.target.closest("[data-line]"); if (b) { const ta = $(".cv-text"), lines = ta.value.split("\n"), n = +b.dataset.line - 1; const start = lines.slice(0, n).join("\n").length + (n ? 1 : 0); ta.focus(); ta.setSelectionRange(start, start + (lines[n] || "").length); ta.scrollTop = n * 19 - 60; } });
  check();
})();
