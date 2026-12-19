// SQL on CSV / Excel: each file (or sheet) becomes a table; run SELECT queries (SQLite on the local server).
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel sq-drop"></div>
    <div class="sq-main" hidden>
      <div class="sq-layout">
        <aside class="card-panel sq-tables"></aside>
        <div>
          <div class="card-panel">
            <textarea class="md-in sq-q" rows="6" spellcheck="false"></textarea>
            <div class="ik-chips"><button type="button" class="btn primary sq-run">${T("Run query")}</button>
              <span class="hint-line">${T("Ctrl + Enter runs the query. Only SELECT is allowed, your files are never changed.")}</span></div>
            <div class="ik-chips sq-ex"></div>
          </div>
          <p class="sq-status"></p>
          <div class="dv-wrap"><table class="dv-table sq-res"><thead></thead><tbody></tbody></table></div>
          <div class="actions"><button type="button" class="btn ghost sq-csv" hidden>${T("Export as CSV")}</button></div>
        </div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  let files = [], last = null;
  const dz = K.dropzone($(".sq-drop"), {
    accept: ".csv,.tsv,.txt,.xlsx,.xlsm,.xls", multiple: true, title: T("Drop one or more CSV or Excel files"), button: T("Choose files"),
    onFiles: fs => { files = files.concat([...fs]); query(true); },
  });
  const q = id => `"${String(id).replace(/"/g, '""')}"`;
  const ident = id => /^[A-Za-z_][A-Za-z0-9_]*$/.test(id) ? id : q(id);
  async function query(first) {
    const fd = new FormData();
    files.forEach(f => fd.append("files", f));
    fd.append("query", first ? "" : $(".sq-q").value);
    $(".sq-status").className = "sq-status"; $(".sq-status").textContent = T("Running…");
    const t0 = performance.now();
    const r = await fetch("/api/util/sql", { method: "POST", body: fd });
    const d = await r.json();
    if (!r.ok) { $(".sq-status").className = "sq-status error-line"; $(".sq-status").textContent = d.error; if (first) files = []; return; }
    $(".sq-drop").hidden = true; $(".sq-main").hidden = false;
    $(".sq-tables").innerHTML = `<h3>${T("Tables")}</h3>` + d.tables.map(t => `<details open><summary><code class="sq-ins" data-v="${K.esc(ident(t.table))}">${K.esc(t.table)}</code> <small>${t.rows} ${T("rows")}</small></summary>
        <ul>${t.columns.map(c => `<li><code class="sq-ins" data-v="${K.esc(ident(c))}">${K.esc(c)}</code></li>`).join("")}</ul></details>`).join("") +
      `<button type="button" class="btn small ghost sq-add">${T("Add files")}</button>`;
    root.querySelectorAll(".sq-ins").forEach(c => c.addEventListener("click", () => insert(c.dataset.v)));
    $(".sq-add").addEventListener("click", () => dz.open());
    if (first) {
      const t = d.tables[0], n = ident(t.table), c = t.columns;
      if (!$(".sq-q").value) $(".sq-q").value = `SELECT *\nFROM ${n}\nLIMIT 100`;
      const ex = [[T("All rows"), `SELECT *\nFROM ${n}\nLIMIT 100`], [T("Count rows"), `SELECT COUNT(*) AS rows\nFROM ${n}`]];
      if (c.length > 1) ex.push([T("Group & count"), `SELECT ${ident(c[0])}, COUNT(*) AS n\nFROM ${n}\nGROUP BY ${ident(c[0])}\nORDER BY n DESC`]);
      if (d.tables.length > 1) {
        const t2 = d.tables[1], shared = t.columns.find(x => t2.columns.includes(x)) || c[0];
        ex.push([T("Join two files"), `SELECT a.*, b.*\nFROM ${n} a\nJOIN ${ident(t2.table)} b ON a.${ident(shared)} = b.${ident(shared)}\nLIMIT 100`]);
      }
      $(".sq-ex").innerHTML = ex.map(([l, s]) => `<button type="button" class="tab-btn" data-s="${K.esc(s)}">${l}</button>`).join("");
      root.querySelectorAll(".sq-ex .tab-btn").forEach(b => b.addEventListener("click", () => { $(".sq-q").value = b.dataset.s; query(); }));
      return query();
    }
    last = d;
    const ms = Math.round(performance.now() - t0);
    $(".sq-status").textContent = T("{n} rows in {ms} ms", { n: d.rows.length.toLocaleString(), ms }) + (d.truncated ? " · " + T("Showing the first {n} rows.", { n: d.rows.length }) : "");
    $(".sq-res thead").innerHTML = `<tr>${d.columns.map(c => `<th>${K.esc(c)}</th>`).join("")}</tr>`;
    $(".sq-res tbody").innerHTML = d.rows.slice(0, 2000).map(r => `<tr>${r.map(v => `<td${typeof v === "number" ? ' class="num"' : ""}>${v === null ? '<i class="sq-null">NULL</i>' : K.esc(v)}</td>`).join("")}</tr>`).join("");
    $(".sq-csv").hidden = !d.columns.length;
  }
  function insert(s) {
    const ta = $(".sq-q"), a = ta.selectionStart, b = ta.selectionEnd;
    ta.value = ta.value.slice(0, a) + s + ta.value.slice(b); ta.focus(); ta.selectionStart = ta.selectionEnd = a + s.length;
  }
  $(".sq-run").addEventListener("click", () => query());
  $(".sq-q").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); query(); } });
  $(".sq-csv").addEventListener("click", () => {
    if (!last) return;
    const csv = [last.columns, ...last.rows].map(r => r.map(v => { v = v === null ? "" : String(v); return /[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(",")).join("\r\n");
    window.Color.download("query-result.csv", "\ufeff" + csv);
  });
})();
