// CSV & Excel Viewer: sort, filter and search big tables; export what you see.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const PAGE = 300;
  root.innerHTML = `<div class="card-panel dv-drop"></div>
    <div class="dv-view" hidden>
      <div class="card-panel dv-bar">
        <b class="dv-name"></b>
        <div class="ik-chips dv-sheets"></div>
        <input type="search" class="cp-input dv-search" placeholder="${T("Search all columns…")}">
        <label class="check"><input type="checkbox" class="dv-head" checked> ${T("First row is the header")}</label>
        <button type="button" class="btn small ghost dv-export">${T("Export as CSV")}</button>
        <button type="button" class="btn small ghost dv-new">${T("Open another file")}</button>
      </div>
      <p class="hint-line dv-count"></p>
      <div class="dv-wrap"><table class="dv-table"><thead></thead><tbody></tbody></table></div>
      <div class="actions"><button type="button" class="btn ghost dv-more" hidden>${T("Show more rows")}</button></div>
    </div>`;
  const $ = s => root.querySelector(s);
  let sheets = [], cur = 0, name = "", sort = { col: -1, dir: 1 }, filters = [], shown = PAGE, view = [];

  const dz = K.dropzone($(".dv-drop"), {
    accept: ".csv,.tsv,.txt,.xlsx,.xlsm,.xls", title: T("Drop a CSV or Excel file here"), button: T("Choose file"),
    onFiles: ([f]) => load(f),
  });
  $(".dv-new").addEventListener("click", () => dz.open && root.querySelector(".dv-drop input").click());

  async function load(f) {
    const fd = new FormData(); fd.append("file", f);
    $(".dv-drop .dropzone").classList.add("busy");
    try {
      const r = await fetch("/api/table", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      sheets = d.sheets; name = f.name; cur = 0;
      $(".dv-drop").hidden = true; $(".dv-view").hidden = false;
      $(".dv-name").textContent = name;
      $(".dv-sheets").innerHTML = sheets.length > 1 ? sheets.map((s, i) => `<button type="button" class="tab-btn" data-i="${i}">${K.esc(s.name)}</button>`).join("") : "";
      root.querySelectorAll(".dv-sheets .tab-btn").forEach(b => b.addEventListener("click", () => { cur = +b.dataset.i; reset(); }));
      reset();
    } catch (e) { window.Color.toast(e.message); }
    finally { $(".dv-drop .dropzone").classList.remove("busy"); }
  }
  const head = () => $(".dv-head").checked;
  const sheet = () => sheets[cur];
  function cols() { const rows = sheet().rows; return Math.max(0, ...rows.slice(0, 2000).map(r => r.length)); }
  function headers() {
    const n = cols(), first = sheet().rows[0] || [];
    return Array.from({ length: n }, (_, i) => head() && first[i] != null && first[i] !== "" ? String(first[i]) : colName(i));
  }
  const colName = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  function reset() {
    sort = { col: -1, dir: 1 }; filters = []; shown = PAGE;
    root.querySelectorAll(".dv-sheets .tab-btn").forEach(b => b.classList.toggle("active", +b.dataset.i === cur));
    renderHead(); compute();
  }
  function renderHead() {
    const hs = headers();
    $(".dv-table thead").innerHTML = `<tr><th class="dv-n">#</th>${hs.map((h, i) => `<th data-c="${i}" title="${T("Click to sort")}">${K.esc(h)}<i class="dv-sort"></i></th>`).join("")}</tr>
      <tr class="dv-filters"><th></th>${hs.map((_, i) => `<th><input type="text" data-c="${i}" placeholder="${T("Filter")}"></th>`).join("")}</tr>`;
    root.querySelectorAll(".dv-table thead th[data-c]").forEach(th => th.addEventListener("click", () => {
      const c = +th.dataset.c;
      sort = sort.col === c ? (sort.dir === 1 ? { col: c, dir: -1 } : { col: -1, dir: 1 }) : { col: c, dir: 1 };
      compute();
    }));
    root.querySelectorAll(".dv-filters input").forEach(i => i.addEventListener("input", () => { filters[+i.dataset.c] = i.value.toLowerCase(); shown = PAGE; compute(); }));
  }
  const num = v => typeof v === "number" ? v : (typeof v === "string" && /^-?[\d.,\s]+$/.test(v.trim()) ? parseFloat(v.replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")) : NaN);
  function compute() {
    const rows = sheet().rows.slice(head() ? 1 : 0).map((r, i) => ({ r, i }));
    const q = $(".dv-search").value.trim().toLowerCase();
    view = rows.filter(({ r }) => (!q || r.some(c => c != null && String(c).toLowerCase().includes(q)))
      && filters.every((f, i) => !f || String(r[i] ?? "").toLowerCase().includes(f)));
    if (sort.col >= 0) {
      const c = sort.col;
      view.sort((a, b) => {
        const x = a.r[c], y = b.r[c], nx = num(x), ny = num(y);
        if (x == null || x === "") return 1;
        if (y == null || y === "") return -1;
        if (!Number.isNaN(nx) && !Number.isNaN(ny)) return (nx - ny) * sort.dir;
        return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" }) * sort.dir;
      });
    }
    root.querySelectorAll(".dv-table thead th[data-c]").forEach(th => th.querySelector(".dv-sort").textContent = +th.dataset.c === sort.col ? (sort.dir === 1 ? " ▲" : " ▼") : "");
    body();
  }
  function body() {
    const n = cols(), part = view.slice(0, shown);
    $(".dv-table tbody").innerHTML = part.map(({ r, i }) => `<tr><td class="dv-n">${i + 1}</td>${Array.from({ length: n }, (_, c) => {
      const v = r[c]; return `<td${typeof v === "number" ? ' class="num"' : ""}>${v == null ? "" : K.esc(v)}</td>`;
    }).join("")}</tr>`).join("");
    const total = sheet().rows.length - (head() ? 1 : 0);
    $(".dv-count").textContent = T("{a} of {b} rows", { a: view.length.toLocaleString(), b: total.toLocaleString() }) +
      (sheet().total > sheet().rows.length ? " · " + T("Only the first {n} rows are loaded.", { n: sheet().rows.length.toLocaleString() }) : "");
    $(".dv-more").hidden = view.length <= shown;
  }
  $(".dv-more").addEventListener("click", () => { shown += PAGE * 3; body(); });
  $(".dv-search").addEventListener("input", () => { shown = PAGE; compute(); });
  $(".dv-head").addEventListener("change", () => { renderHead(); compute(); });
  $(".dv-export").addEventListener("click", () => {
    const q = v => { const s = v == null ? "" : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [...(head() ? [headers()] : []), ...view.map(x => x.r)].map(r => r.map(q).join(","));
    window.Color.download(name.replace(/\.[^.]+$/, "") + " (filtered).csv", "\ufeff" + lines.join("\r\n"), "text/csv");
  });
})();
