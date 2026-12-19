// CSV / Excel to Chart: pick columns from a file, then the Chart Maker draws it.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="card-panel dc-drop"></div>
    <div class="card-panel dc-pick" hidden>
      <div class="dc-row">
        <div class="opt dc-sheet-o"><label>${T("Sheet")}</label><select class="dc-sheet"></select></div>
        <div class="opt"><label>${T("Labels (X axis)")}</label><select class="dc-label"></select></div>
        <div class="opt dc-vals-o"><label>${T("Values")}</label><div class="dc-vals"></div></div>
        <div class="opt"><label>${T("Rows")}</label><select class="dc-agg">
          <option value="rows">${T("One point per row")}</option><option value="sum">${T("Group same labels (sum)")}</option>
          <option value="avg">${T("Group same labels (average)")}</option><option value="count">${T("Count rows per label")}</option></select></div>
        <div class="opt"><label>${T("Max. points")}</label><input type="number" class="dc-max" value="50" min="1"></div>
      </div>
      <label class="check"><input type="checkbox" class="dc-head" checked> ${T("First row is the header")}</label>
      <button type="button" class="btn small ghost dc-new">${T("Open another file")}</button>
    </div>
    <div id="chart-root" hidden></div>`;
  const $ = s => root.querySelector(s);
  let sheets = [], name = "";
  K.dropzone($(".dc-drop"), {
    accept: ".csv,.tsv,.txt,.xlsx,.xlsm,.xls", title: T("Drop a CSV or Excel file here"), button: T("Choose file"), compact: true,
    onFiles: async ([f]) => {
      const fd = new FormData(); fd.append("file", f);
      try {
        const r = await fetch("/api/table", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        sheets = d.sheets; name = f.name.replace(/\.[^.]+$/, "");
        $(".dc-sheet").innerHTML = sheets.map((s, i) => `<option value="${i}">${K.esc(s.name)}</option>`).join("");
        $(".dc-sheet-o").hidden = sheets.length < 2;
        $(".dc-drop").hidden = true; $(".dc-pick").hidden = false; $("#chart-root").hidden = false;
        columns(true);
      } catch (e) { window.Color.toast(e.message); }
    },
  });
  $(".dc-new").addEventListener("click", () => root.querySelector(".dc-drop input").click());
  const rows = () => sheets[+$(".dc-sheet").value].rows;
  const isNum = v => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !Number.isNaN(toNum(v)));
  const toNum = v => typeof v === "number" ? v : parseFloat(String(v).replace(/\s/g, "").replace(/[€$£%]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  function headers() {
    const rs = rows(), n = Math.max(...rs.slice(0, 500).map(r => r.length));
    return Array.from({ length: n }, (_, i) => $(".dc-head").checked && rs[0][i] != null && rs[0][i] !== "" ? String(rs[0][i]) : `${T("Column")} ${i + 1}`);
  }
  function columns(guess) {
    const hs = headers(), body = rows().slice($(".dc-head").checked ? 1 : 0, 300);
    const numeric = hs.map((_, i) => body.filter(r => isNum(r[i])).length > body.length * 0.6);
    $(".dc-label").innerHTML = hs.map((h, i) => `<option value="${i}">${K.esc(h)}</option>`).join("");
    const firstText = numeric.findIndex(x => !x);
    if (guess) $(".dc-label").value = String(firstText >= 0 ? firstText : 0);
    const lab = +$(".dc-label").value;
    $(".dc-vals").innerHTML = hs.map((h, i) => i === lab ? "" : `<label class="check"><input type="checkbox" value="${i}" ${numeric[i] && guess && i !== lab ? "checked" : ""}> ${K.esc(h)}</label>`).join("");
    if (!root.querySelector(".dc-vals input:checked")) {
      const first = root.querySelector(".dc-vals input"); if (first) first.checked = true;
    }
    root.querySelectorAll(".dc-vals input").forEach(i => i.addEventListener("change", build));
    build();
  }
  function build() {
    const hs = headers(), lab = +$(".dc-label").value, agg = $(".dc-agg").value;
    const vals = [...root.querySelectorAll(".dc-vals input:checked")].map(i => +i.value);
    const body = rows().slice($(".dc-head").checked ? 1 : 0);
    const max = Math.max(1, +$(".dc-max").value || 50);
    let out = [];
    if (agg === "rows") out = body.map(r => [String(r[lab] ?? ""), ...vals.map(v => toNum(r[v]) || 0)]);
    else {
      const m = new Map();
      body.forEach(r => {
        const k = String(r[lab] ?? "");
        if (!m.has(k)) m.set(k, { n: 0, s: vals.map(() => 0) });
        const e = m.get(k); e.n++; vals.forEach((v, j) => { e.s[j] += toNum(r[v]) || 0; });
      });
      out = [...m].map(([k, e]) => [k, ...(agg === "count" ? [e.n] : e.s.map(x => agg === "avg" ? Math.round(x / e.n * 100) / 100 : Math.round(x * 100) / 100))]);
    }
    const head = [hs[lab], ...(agg === "count" ? [T("Count")] : vals.map(v => hs[v]))];
    const text = [head, ...out.slice(0, max)].map(r => r.map(c => String(c).replace(/[\t\n]/g, " ")).join("\t")).join("\n");
    window.ChartMaker.setData(text, name);
  }
  $(".dc-sheet").addEventListener("change", () => columns(true));
  $(".dc-label").addEventListener("change", () => columns(false));
  $(".dc-head").addEventListener("change", () => columns(true));
  $(".dc-agg").addEventListener("change", build);
  $(".dc-max").addEventListener("input", build);
})();
