// Label & sticker printer: sheet templates in mm, CSV merge, QR/barcodes, skip used labels, exact print.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  // name, page w/h, cols, rows, label w/h, left, top, col pitch, row pitch, corner radius (all mm)
  const A4 = [210, 297], LT = [215.9, 279.4];
  const SHEETS = [
    ["Avery Zweckform L7160 · 63.5 × 38.1 (21)", A4, 3, 7, 63.5, 38.1, 7.21, 15.15, 66.04, 38.1, 3],
    ["Avery Zweckform L7159 · 63.5 × 33.9 (24)", A4, 3, 8, 63.5, 33.9, 6.47, 12.9, 66.04, 33.9, 3],
    ["Avery Zweckform L7161 · 63.5 × 46.6 (18)", A4, 3, 6, 63.5, 46.6, 7.21, 8.7, 66.04, 46.6, 3],
    ["Avery Zweckform L7163 · 99.1 × 38.1 (14)", A4, 2, 7, 99.1, 38.1, 4.65, 15.15, 101.6, 38.1, 3],
    ["Avery Zweckform L7165 · 99.1 × 67.7 (8)", A4, 2, 4, 99.1, 67.7, 4.65, 13.1, 101.6, 67.7, 3],
    ["Avery Zweckform L7173 · 99.1 × 57 (10)", A4, 2, 5, 99.1, 57, 4.65, 6, 101.6, 57, 3],
    ["Avery Zweckform L7651 · 38.1 × 21.2 (65)", A4, 5, 13, 38.1, 21.2, 4.75, 10.7, 40.64, 21.2, 2],
    ["Avery Zweckform L4732 · 35.6 × 16.9 (80)", A4, 5, 16, 35.6, 16.9, 11.0, 13.1, 38.1, 16.9, 1.5],
    ["Avery Zweckform 3475 · 70 × 36 (24)", A4, 3, 8, 70, 36, 0, 4.5, 70, 36, 0],
    ["Avery Zweckform 3422 · 70 × 35 (24)", A4, 3, 8, 70, 35, 0, 8.5, 70, 35, 0],
    ["Avery Zweckform 3474 · 70 × 37 (24)", A4, 3, 8, 70, 37, 0, 0.5, 70, 37, 0],
    ["Avery Zweckform 3425 · 105 × 57 (10)", A4, 2, 5, 105, 57, 0, 6, 105, 57, 0],
    ["Avery Zweckform 3483 · 105 × 148 (4)", A4, 2, 2, 105, 148, 0, 0.5, 105, 148, 0],
    ["A4 full sheet · 210 × 297 (1)", A4, 1, 1, 210, 297, 0, 0, 210, 297, 0],
    ["Avery US 5160 · 2⅝ × 1 in (30)", LT, 3, 10, 66.675, 25.4, 4.7625, 12.7, 69.85, 25.4, 2],
    ["Avery US 5163 · 4 × 2 in (10)", LT, 2, 5, 101.6, 50.8, 3.96875, 12.7, 106.3625, 50.8, 2],
    ["Avery US 5164 · 4 × 3⅓ in (6)", LT, 2, 3, 101.6, 84.67, 3.96875, 12.7, 106.3625, 84.67, 2],
    ["Avery US 5167 · 1¾ × ½ in (80)", LT, 4, 20, 44.45, 12.7, 7.62, 12.7, 52.07, 12.7, 1.5],
    ["Avery US 22805 · 1½ in square (24)", LT, 4, 6, 38.1, 38.1, 19.05, 16.51, 50.8, 44.45, 2],
  ];
  const st = Object.assign({ sheet: 0, custom: { page: "a4", cols: 3, rows: 8, w: 70, h: 36, left: 0, top: 4.5, px: 70, py: 36 }, text: "Max Mustermann\nMusterstraße 12\n12345 Musterstadt", csv: "", copies: 0, skip: 0, font: "sans", size: 10, align: "left", valign: "center", bold: true, pad: 3, code: "none", codeVal: "", codePos: "right", outline: true, printOutline: false, dx: 0, dy: 0 }, JSON.parse(localStorage.getItem("lw-labels") || "{}"));
  root.innerHTML = `<div class="lb-wrap"><div class="x-stack">
      <div class="card-panel x-stack"><h3>${T("Sheet")}</h3><select class="lb-sheet">${SHEETS.map((s, i) => `<option value="${i}">${esc(s[0])}</option>`).join("")}<option value="-1">${T("Own size…")}</option></select>
        <div class="x-fields lb-custom" hidden><label>${T("Paper")}<select data-c="page"><option value="a4">A4</option><option value="letter">Letter</option></select></label>
          <label>${T("Columns")}<input type="number" data-c="cols" min="1" max="20"></label><label>${T("Rows")}<input type="number" data-c="rows" min="1" max="40"></label>
          <label>${T("Label width (mm)")}<input type="number" step="0.1" data-c="w"></label><label>${T("Label height (mm)")}<input type="number" step="0.1" data-c="h"></label>
          <label>${T("Left margin (mm)")}<input type="number" step="0.1" data-c="left"></label><label>${T("Top margin (mm)")}<input type="number" step="0.1" data-c="top"></label>
          <label>${T("Horizontal pitch (mm)")}<input type="number" step="0.01" data-c="px"></label><label>${T("Vertical pitch (mm)")}<input type="number" step="0.01" data-c="py"></label></div>
        <div class="x-fields"><label>${T("Skip labels already used")}<input type="number" min="0" class="lb-k" data-k="skip"></label><label>${T("Copies (0 = fill the sheet)")}<input type="number" min="0" class="lb-k" data-k="copies"></label></div></div>
      <div class="card-panel x-stack"><h3>${T("Text")}</h3><textarea class="x-mono lb-k" data-k="text" rows="5" spellcheck="false"></textarea>
        <p class="x-faint">${T("Use {Column} to insert values from a CSV list, e.g. {Name}. Each CSV row becomes one label.")}</p>
        <details class="lb-csvd"><summary>${T("CSV list (mail merge)")}</summary><div class="x-stack"><textarea class="x-mono lb-k" data-k="csv" rows="5" spellcheck="false" placeholder="Name;Street;City&#10;Max;Musterstr. 1;12345 Musterstadt"></textarea><div class="x-row"><label class="btn ghost small">${T("Open CSV")}<input type="file" class="lb-csvf" accept=".csv,.txt,.tsv" hidden></label><span class="x-faint lb-cols"></span></div></div></details>
        <div class="x-fields"><label>${T("Font")}<select class="lb-k" data-k="font"><option value="sans">${T("Sans serif")}</option><option value="serif">${T("Serif")}</option><option value="mono">${T("Monospace")}</option></select></label>
          <label>${T("Size (pt)")}<input type="number" min="4" max="72" step="0.5" class="lb-k" data-k="size"></label>
          <label>${T("Align")}<select class="lb-k" data-k="align"><option value="left">${T("Left")}</option><option value="center">${T("Center")}</option><option value="right">${T("Right")}</option></select></label>
          <label>${T("Vertical")}<select class="lb-k" data-k="valign"><option value="flex-start">${T("Top")}</option><option value="center">${T("Center")}</option><option value="flex-end">${T("Bottom")}</option></select></label>
          <label>${T("Inner margin (mm)")}<input type="number" min="0" max="20" step="0.5" class="lb-k" data-k="pad"></label></div>
        <label class="check"><input type="checkbox" class="lb-k" data-k="bold"> ${T("First line bold")}</label></div>
      <div class="card-panel x-stack"><h3>${T("QR code / barcode")}</h3><div class="x-fields"><label>${T("Code")}<select class="lb-k" data-k="code"><option value="none">${T("None")}</option><option value="qr">QR</option><option value="code128">Code 128</option><option value="ean13">EAN-13</option></select></label>
          <label>${T("Content")}<input type="text" class="x-mono lb-k" data-k="codeVal" placeholder="https://… or {Column}"></label>
          <label>${T("Position")}<select class="lb-k" data-k="codePos"><option value="right">${T("Right")}</option><option value="left">${T("Left")}</option><option value="top">${T("Top")}</option><option value="bottom">${T("Bottom")}</option><option value="only">${T("Only the code")}</option></select></label></div></div>
      <div class="card-panel x-stack"><h3>${T("Printing")}</h3><label class="check"><input type="checkbox" class="lb-k" data-k="outline"> ${T("Show label outlines")}</label><label class="check"><input type="checkbox" class="lb-k" data-k="printOutline"> ${T("Print outlines (for a test on plain paper)")}</label>
        <div class="x-fields"><label>${T("Shift right (mm)")}<input type="number" step="0.5" class="lb-k" data-k="dx"></label><label>${T("Shift down (mm)")}<input type="number" step="0.5" class="lb-k" data-k="dy"></label></div>
        <p class="x-faint">${T("In the print dialog choose scale 100 % (“Actual size”) and no margins.")}</p>
        <button type="button" class="btn primary lb-print">🖨 ${T("Print")}</button></div></div>
    <div class="x-stack lb-right"><div class="x-row"><b class="lb-sum" style="flex:1"></b><button type="button" class="x-icon-btn lb-zo">−</button><button type="button" class="x-icon-btn lb-zi">＋</button></div><div class="lb-pages"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let zoom = 0.6, codes = new Map(), rows = [], cols = [];
  const save = () => localStorage.setItem("lw-labels", JSON.stringify(st));
  function sheet() {
    if (st.sheet >= 0) { const s = SHEETS[st.sheet] || SHEETS[0]; return { page: s[1], cols: s[2], rows: s[3], w: s[4], h: s[5], left: s[6], top: s[7], px: s[8], py: s[9], r: s[10] }; }
    const c = st.custom; return { page: c.page === "letter" ? LT : A4, cols: +c.cols || 1, rows: +c.rows || 1, w: +c.w || 50, h: +c.h || 30, left: +c.left || 0, top: +c.top || 0, px: +c.px || +c.w, py: +c.py || +c.h, r: 2 };
  }
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, "").trim(); if (!text) return [[], []];
    const first = text.split("\n")[0], delim = [";", "\t", ",", "|"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const out = []; let row = [], cur = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === delim) { row.push(cur); cur = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; } else cur += c;
    }
    row.push(cur); out.push(row);
    const head = out.shift().map(h => h.trim());
    return [head, out.filter(r => r.some(x => x.trim())).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])))];
  }
  const fill = (tpl, rec) => tpl.replace(/\{([^{}]+)\}/g, (m, k) => rec && k in rec ? rec[k] : rec ? "" : m);
  async function code(kind, val) {
    const key = kind + "|" + val; if (codes.has(key)) return codes.get(key);
    let url = "";
    try {
      if (kind === "qr") { const r = await fetch("/api/qr", { method: "POST", body: new URLSearchParams({ data: val, kind: "svg", ecc: "m", border: "0" }) }); if (r.ok) url = URL.createObjectURL(await r.blob()); }
      else { const r = await post("/api/util/barcode", { kind, data: val, format: "svg", text: "1", height: 12 }); url = `data:${r.mime};base64,${r.data}`; }
    } catch { url = ""; }
    codes.set(key, url); return url;
  }
  let renderId = 0;
  async function render() {
    const id = ++renderId, s = sheet(), per = s.cols * s.rows;
    [cols, rows] = parseCSV(st.csv || "");
    $(".lb-cols").textContent = cols.length ? T("{n} rows · columns: {c}", { n: rows.length, c: cols.join(", ") }) : "";
    const recs = rows.length ? rows : Array.from({ length: +st.copies > 0 ? +st.copies : per - (+st.skip % per) }, () => null);
    const skip = Math.max(0, +st.skip || 0), total = skip + recs.length, pages = Math.max(1, Math.ceil(total / per));
    const fam = { sans: '"Inter","Segoe UI",Arial,sans-serif', serif: 'Georgia,"Times New Roman",serif', mono: 'ui-monospace,Consolas,monospace' }[st.font];
    const codeUrls = st.code !== "none" ? await Promise.all(recs.map(r => { const v = fill(st.codeVal || "", r).trim(); return v ? code(st.code, v) : ""; })) : [];
    if (id !== renderId) return;
    let html = "";
    for (let p = 0; p < pages; p++) {
      html += `<div class="lb-page" style="width:${s.page[0]}mm;height:${s.page[1]}mm">`;
      for (let i = 0; i < per; i++) {
        const n = p * per + i, ri = n - skip, c = i % s.cols, r = Math.floor(i / s.cols);
        const used = n < skip, rec = ri >= 0 && ri < recs.length ? recs[ri] : undefined;
        const style = `left:${s.left + c * s.px + +st.dx}mm;top:${s.top + r * s.py + +st.dy}mm;width:${s.w}mm;height:${s.h}mm;border-radius:${s.r}mm`;
        if (used) { html += `<div class="lb-l lb-used" style="${style}"></div>`; continue; }
        if (rec === undefined) { html += `<div class="lb-l lb-empty" style="${style}"></div>`; continue; }
        const lines = fill(st.text, rec).split("\n"), cu = codeUrls[ri];
        const txt = st.codePos === "only" && cu ? "" : `<div class="lb-t" style="text-align:${st.align};font-family:${fam};font-size:${st.size}pt">${lines.map((l, k) => `<div${k === 0 && st.bold ? ' style="font-weight:700"' : ""}>${esc(l) || "&nbsp;"}</div>`).join("")}</div>`;
        const img = cu ? `<img class="lb-c lb-c-${st.code === "qr" ? "qr" : "bar"}" src="${cu}" alt="">` : "";
        const dir = { right: "row", left: "row-reverse", top: "column-reverse", bottom: "column", only: "row" }[st.codePos];
        html += `<div class="lb-l" style="${style};padding:${st.pad}mm;flex-direction:${dir};align-items:${dir.startsWith("row") ? st.valign : "stretch"};justify-content:${dir.startsWith("column") ? st.valign : "space-between"}">${txt}${img}</div>`;
      }
      html += "</div>";
    }
    const el = $(".lb-pages"); el.innerHTML = html; el.style.zoom = zoom;
    el.classList.toggle("lb-outline", !!st.outline); el.classList.toggle("lb-print-outline", !!st.printOutline);
    $(".lb-sum").textContent = T("{n} labels on {p} sheets", { n: recs.length, p: pages }) + ` · ${s.cols} × ${s.rows} ${T("per sheet")}`;
    let ps = document.getElementById("lb-page-style"); if (!ps) { ps = document.createElement("style"); ps.id = "lb-page-style"; document.head.appendChild(ps); }
    ps.textContent = `@page { size: ${s.page[0]}mm ${s.page[1]}mm; margin: 0; }`;
  }
  function sync() {
    $(".lb-sheet").value = st.sheet; $(".lb-custom").hidden = st.sheet !== -1;
    root.querySelectorAll("[data-c]").forEach(i => { i.value = st.custom[i.dataset.c]; });
    root.querySelectorAll(".lb-k").forEach(i => { if (i.type === "checkbox") i.checked = !!st[i.dataset.k]; else i.value = st[i.dataset.k]; });
    if (st.csv) $(".lb-csvd").open = true;
  }
  let t;
  const later = () => { save(); clearTimeout(t); t = setTimeout(render, 200); };
  root.addEventListener("input", e => {
    const k = e.target.dataset.k, c = e.target.dataset.c;
    if (k) { st[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; later(); }
    if (c) { st.custom[c] = e.target.value; later(); }
  });
  root.addEventListener("change", async e => {
    if (e.target.closest(".lb-sheet")) {
      st.sheet = +e.target.value;
      if (st.sheet === -1) { const prev = SHEETS[0]; if (!st.custom.w) st.custom = { page: "a4", cols: prev[2], rows: prev[3], w: prev[4], h: prev[5], left: prev[6], top: prev[7], px: prev[8], py: prev[9] }; }
      sync(); later();
    }
    if (e.target.closest(".lb-csvf") && e.target.files[0]) {
      const buf = await e.target.files[0].arrayBuffer(); let text = new TextDecoder("utf-8").decode(buf); if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(buf);
      st.csv = text; e.target.value = ""; sync(); later();
      const [h] = parseCSV(text); if (h.length && !/\{/.test(st.text)) { st.text = h.map(x => `{${x}}`).join("\n"); sync(); later(); }
    }
  });
  $(".lb-pages").addEventListener("click", e => {
    // clicking a label sets how many are already used, like on a half-used sheet
    const l = e.target.closest(".lb-l"); if (!l) return;
    const all = [...$(".lb-pages").querySelector(".lb-page").children], i = all.indexOf(l);
    if (i >= 0) { st.skip = i; sync(); later(); }
  });
  $(".lb-zi").addEventListener("click", () => { zoom = Math.min(1.5, zoom + 0.1); $(".lb-pages").style.zoom = zoom; });
  $(".lb-zo").addEventListener("click", () => { zoom = Math.max(0.2, zoom - 0.1); $(".lb-pages").style.zoom = zoom; });
  $(".lb-print").addEventListener("click", () => {
    const clone = document.createElement("div"); clone.className = "lb-print-root " + $(".lb-pages").className; clone.innerHTML = $(".lb-pages").innerHTML;
    document.body.appendChild(clone); document.body.classList.add("lb-printing");
    const done = () => { clone.remove(); document.body.classList.remove("lb-printing"); removeEventListener("afterprint", done); };
    addEventListener("afterprint", done); setTimeout(() => window.print(), 300);
  });
  sync(); render();
})();
