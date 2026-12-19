// Excel / CSV Compare: two tables side by side, by row position or by a key column.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const ACC = ".csv,.tsv,.txt,.xlsx,.xlsm,.xls";
  root.innerHTML = `
    <div class="ec-files">
      <div class="card-panel"><h3>${T("Old file (A)")}</h3><div class="ec-dz" data-i="0"></div><div class="ec-info" data-i="0"></div></div>
      <div class="card-panel"><h3>${T("New file (B)")}</h3><div class="ec-dz" data-i="1"></div><div class="ec-info" data-i="1"></div></div>
    </div>
    <div class="card-panel ec-opts" hidden>
      <div class="ik-fields">
        <div class="opt"><label>${T("Match rows")}</label><select class="ec-mode"><option value="key">${T("By key column")}</option><option value="pos">${T("By row number")}</option></select></div>
        <div class="opt ec-keyopt"><label>${T("Key column")}</label><select class="ec-key"></select></div>
      </div>
      <div class="ik-checks"><label class="check"><input type="checkbox" class="ec-case"> ${T("Ignore upper/lower case")}</label>
        <label class="check"><input type="checkbox" class="ec-space" checked> ${T("Ignore spaces at start/end")}</label>
        <label class="check"><input type="checkbox" class="ec-only" checked> ${T("Only show differences")}</label></div>
    </div>
    <div class="ec-result" hidden>
      <div class="card-panel ec-sum"></div>
      <div class="dv-wrap"><table class="dv-table ec-table"><thead></thead><tbody></tbody></table></div>
      <div class="actions"><button type="button" class="btn ghost ec-export">${T("Export report as CSV")}</button></div>
    </div>`;
  const $ = s => root.querySelector(s);
  const data = [null, null];
  const sel = [0, 0];
  let report = [];

  root.querySelectorAll(".ec-dz").forEach(el => {
    const i = +el.dataset.i;
    K.dropzone(el, { accept: ACC, compact: true, title: T("Drop a CSV or Excel file"), button: T("Choose file"), onFiles: ([f]) => load(i, f) });
  });

  async function load(i, f) {
    const info = root.querySelector(`.ec-info[data-i="${i}"]`);
    info.textContent = T("Reading…");
    const fd = new FormData(); fd.append("file", f);
    const r = await fetch("/api/table", { method: "POST", body: fd });
    const d = await r.json();
    if (!r.ok) { info.innerHTML = `<p class="error-line">${K.esc(d.error)}</p>`; return; }
    data[i] = { name: f.name, sheets: d.sheets }; sel[i] = 0;
    info.innerHTML = `<b>${K.esc(f.name)}</b>` + (d.sheets.length > 1 ? `<select class="ec-sheet">${d.sheets.map((s, j) => `<option value="${j}">${K.esc(s.name)}</option>`).join("")}</select>` : "");
    const s = info.querySelector(".ec-sheet");
    if (s) s.addEventListener("change", () => { sel[i] = +s.value; keys(); run(); });
    keys(); run();
  }
  const rows = i => data[i].sheets[sel[i]].rows;
  function keys() {
    if (!data[0] || !data[1]) return;
    const h = rows(0)[0] || [], hb = rows(1)[0] || [];
    const prev = $(".ec-key").value;
    $(".ec-key").innerHTML = h.map((c, j) => `<option value="${j}">${K.esc(c === "" ? T("Column {n}", { n: j + 1 }) : c)}</option>`).join("");
    // guess: first column whose values are unique in A and that also exists in B
    let guess = h.findIndex((c, j) => hb.includes(c) && new Set(rows(0).slice(1).map(r => r[j])).size === rows(0).length - 1);
    $(".ec-key").value = prev && +prev < h.length ? prev : String(Math.max(0, guess));
  }
  function norm(v) {
    let s = v == null ? "" : String(v);
    if ($(".ec-space").checked) s = s.trim();
    if ($(".ec-case").checked) s = s.toLowerCase();
    return s;
  }
  function run() {
    if (!data[0] || !data[1]) return;
    $(".ec-opts").hidden = false; $(".ec-result").hidden = false;
    const byKey = $(".ec-mode").value === "key";
    $(".ec-keyopt").hidden = !byKey;
    const A = rows(0), B = rows(1);
    const ha = A[0] || [], hb = B[0] || [];
    const cols = [...ha]; hb.forEach(c => { if (!cols.includes(c)) cols.push(c); });
    const ia = cols.map(c => ha.indexOf(c)), ib = cols.map(c => hb.indexOf(c));
    const pairs = [];
    if (byKey) {
      const k = +$(".ec-key").value, kb = hb.indexOf(ha[k]);
      if (kb < 0) { $(".ec-sum").innerHTML = `<p class="error-line">${T("The key column is missing in file B.")}</p>`; $(".ec-table thead").innerHTML = $(".ec-table tbody").innerHTML = ""; return; }
      const mb = new Map();
      B.slice(1).forEach((r, j) => { const key = norm(r[kb]); if (!mb.has(key)) mb.set(key, { r, j }); });
      const seen = new Set();
      A.slice(1).forEach((r, j) => { const key = norm(r[k]); seen.add(key); const m = mb.get(key); pairs.push([r, m ? m.r : null, j + 2, m ? m.j + 2 : null]); });
      B.slice(1).forEach((r, j) => { if (!seen.has(norm(r[kb]))) pairs.push([null, r, null, j + 2]); });
    } else {
      for (let j = 1; j < Math.max(A.length, B.length); j++) pairs.push([A[j] || null, B[j] || null, A[j] ? j + 1 : null, B[j] ? j + 1 : null]);
    }
    let added = 0, removed = 0, changed = 0, cells = 0, same = 0;
    report = [];
    const body = [];
    const only = $(".ec-only").checked;
    for (const [a, b, ra, rb] of pairs) {
      let status, tds;
      if (!b) { removed++; status = "removed"; tds = cols.map((c, j) => `<td>${K.esc(ia[j] >= 0 ? a[ia[j]] ?? "" : "")}</td>`); report.push([T("Removed"), ra, "", ...cols.map((c, j) => ia[j] >= 0 ? a[ia[j]] ?? "" : "")]); }
      else if (!a) { added++; status = "added"; tds = cols.map((c, j) => `<td>${K.esc(ib[j] >= 0 ? b[ib[j]] ?? "" : "")}</td>`); report.push([T("Added"), "", rb, ...cols.map((c, j) => ib[j] >= 0 ? b[ib[j]] ?? "" : "")]); }
      else {
        let diff = 0;
        const vals = [];
        tds = cols.map((c, j) => {
          const va = ia[j] >= 0 ? a[ia[j]] ?? "" : "", vb = ib[j] >= 0 ? b[ib[j]] ?? "" : "";
          if (norm(va) === norm(vb)) { vals.push(vb); return `<td>${K.esc(vb)}</td>`; }
          diff++; vals.push(`${va} → ${vb}`);
          return `<td class="ec-cell"><del>${K.esc(va)}</del><ins>${K.esc(vb)}</ins></td>`;
        });
        if (diff) { changed++; cells += diff; status = "changed"; report.push([T("Changed"), ra, rb, ...vals]); } else { same++; status = "same"; }
      }
      if (only && status === "same") continue;
      if (body.length < 3000) body.push(`<tr class="ec-${status}"><td class="ec-n">${ra ?? "–"}</td><td class="ec-n">${rb ?? "–"}</td>${tds.join("")}</tr>`);
    }
    const missA = cols.filter((c, j) => ia[j] < 0), missB = cols.filter((c, j) => ib[j] < 0);
    $(".ec-sum").innerHTML = `<div class="ec-stats">
        <span class="ec-chip same">${T("{n} identical", { n: same })}</span><span class="ec-chip changed">${T("{n} changed rows ({x} cells)", { n: changed, x: cells })}</span>
        <span class="ec-chip added">${T("{n} added", { n: added })}</span><span class="ec-chip removed">${T("{n} removed", { n: removed })}</span></div>` +
      (missA.length ? `<p class="hint-line">${T("Only in B: {x}", { x: K.esc(missA.join(", ")) })}</p>` : "") +
      (missB.length ? `<p class="hint-line">${T("Only in A: {x}", { x: K.esc(missB.join(", ")) })}</p>` : "") +
      (!changed && !added && !removed ? `<p class="ok">${T("✓ The tables are identical.")}</p>` : "");
    $(".ec-table thead").innerHTML = `<tr><th>A #</th><th>B #</th>${cols.map(c => `<th>${K.esc(c)}</th>`).join("")}</tr>`;
    $(".ec-table tbody").innerHTML = body.join("");
    report.unshift([T("Status"), T("Row in A"), T("Row in B"), ...cols]);
  }
  [".ec-mode", ".ec-key", ".ec-case", ".ec-space", ".ec-only"].forEach(s => $(s).addEventListener("change", run));
  $(".ec-export").addEventListener("click", () => {
    const csv = report.map(r => r.map(v => { v = String(v ?? ""); return /[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(",")).join("\r\n");
    window.Color.download("comparison.csv", "\ufeff" + csv);
  });
})();
