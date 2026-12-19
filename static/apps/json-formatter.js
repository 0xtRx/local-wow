// JSON Formatter: validate with exact error position, format, minify, sort keys, tree view.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel jf-bar">
      <div class="ik-chips">
        <button type="button" class="btn small primary jf-format">${T("Format")}</button>
        <button type="button" class="btn small ghost jf-min">${T("Minify")}</button>
        <button type="button" class="btn small ghost jf-sort">${T("Sort keys")}</button>
        <select class="jf-indent"><option value="2">${T("2 spaces")}</option><option value="4">${T("4 spaces")}</option><option value="tab">${T("Tabs")}</option></select>
      </div>
      <div class="ik-chips">
        <button type="button" class="tab-btn active" data-v="text">${T("Text")}</button><button type="button" class="tab-btn" data-v="tree">${T("Tree")}</button>
        <button type="button" class="btn small ghost jf-open">${T("Open file")}</button><input type="file" accept=".json,.txt,.geojson,application/json" hidden class="jf-file">
        <button type="button" class="btn small ghost jf-copy">${T("Copy")}</button>
        <button type="button" class="btn small ghost jf-dl">${T("Download")}</button>
      </div>
    </div>
    <div class="jf-status"></div>
    <div class="jf-main">
      <div class="jf-edit"><pre class="jf-lines" aria-hidden="true"></pre><textarea class="jf-in" spellcheck="false" placeholder='${T("Paste JSON here…")}'></textarea></div>
      <div class="card-panel jf-tree" hidden></div>
    </div>`;
  const $ = s => root.querySelector(s);
  const ta = $(".jf-in"), lines = $(".jf-lines");
  let fileName = "data";
  ta.value = localStorage.getItem("lw-json") || '{"name":"LocalWOW","tools":["PDF","Image","Video"],"offline":true,"version":2}';

  const indent = () => $(".jf-indent").value === "tab" ? "\t" : +$(".jf-indent").value;
  function parse() {
    const text = ta.value;
    if (!text.trim()) { status("", ""); return undefined; }
    try {
      const v = JSON.parse(text);
      status("ok", T("Valid JSON") + " · " + summary(v));
      return v;
    } catch (e) {
      const pos = errorPos(text);
      let where = "";
      if (pos != null) {
        const before = text.slice(0, pos), line = before.split("\n").length, col = pos - before.lastIndexOf("\n");
        where = " " + T("Line {l}, column {c}.", { l: line, c: col });
        ta.focus(); ta.setSelectionRange(pos, Math.min(text.length, pos + 1));
        markLine(line);
      }
      const why = e.message.replace(/^JSON\.parse: /, "").replace(/, \.\.\..*$/s, "").replace(/, ".*$/s, "").replace(/ in JSON at position \d+.*$/s, "");
      status("err", T("Invalid JSON:") + " " + why + "." + where);
      return null;
    }
  }
  // Where does JSON parsing fail? (browsers don't always say). Small strict scanner.
  function errorPos(t) {
    let i = 0;
    const ws = () => { while (i < t.length && " \t\n\r".includes(t[i])) i++; };
    const fail = () => { throw i; };
    function val() {
      ws();
      const c = t[i];
      if (c === "{") { i++; ws(); if (t[i] === "}") { i++; return; } for (;;) { ws(); if (t[i] !== '"') fail(); str(); ws(); if (t[i] !== ":") fail(); i++; val(); ws(); if (t[i] === ",") { i++; continue; } if (t[i] === "}") { i++; return; } fail(); } }
      if (c === "[") { i++; ws(); if (t[i] === "]") { i++; return; } for (;;) { val(); ws(); if (t[i] === ",") { i++; continue; } if (t[i] === "]") { i++; return; } fail(); } }
      if (c === '"') return str();
      const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(t.slice(i, i + 400));
      if (m && m[0]) { i += m[0].length; return; }
      for (const w of ["true", "false", "null"]) if (t.startsWith(w, i)) { i += w.length; return; }
      fail();
    }
    function str() {
      i++;
      while (i < t.length) {
        const c = t[i];
        if (c === '"') { i++; return; }
        if (c === "\\") { i += 2; continue; }
        if (c < " ") fail();
        i++;
      }
      fail();
    }
    try { val(); ws(); if (i < t.length) fail(); return null; } catch (p) { return typeof p === "number" ? Math.min(p, t.length - 1) : null; }
  }
  function summary(v) {
    let n = 0, depth = 0;
    (function walk(x, d) { n++; depth = Math.max(depth, d); if (x && typeof x === "object") Object.values(x).forEach(y => walk(y, d + 1)); })(v, 0);
    const kind = Array.isArray(v) ? T("array with {n} items", { n: v.length }) : v && typeof v === "object" ? T("object with {n} keys", { n: Object.keys(v).length }) : typeof v;
    return `${kind} · ${T("{n} values", { n })} · ${T("depth {n}", { n: depth })} · ${new Blob([ta.value]).size.toLocaleString()} B`;
  }
  function status(kind, msg) { const s = $(".jf-status"); s.className = "jf-status " + kind; s.textContent = msg; }
  function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort((a, b) => a.localeCompare(b)).map(k => [k, sortKeys(v[k])]));
    return v;
  }
  function set(text) { ta.value = text; save(); numbers(); if (!$(".jf-tree").hidden) tree(); }
  const save = () => { try { localStorage.setItem("lw-json", ta.value.slice(0, 2e6)); } catch (_) { /* quota */ } };
  function numbers(mark) {
    const n = ta.value.split("\n").length;
    lines.innerHTML = Array.from({ length: Math.min(n, 100000) }, (_, i) => i + 1 === mark ? `<b>${i + 1}</b>` : i + 1).join("\n");
    lines.scrollTop = ta.scrollTop;
  }
  const markLine = l => numbers(l);
  ta.addEventListener("scroll", () => { lines.scrollTop = ta.scrollTop; });
  let tmr;
  ta.addEventListener("input", () => { numbers(); save(); clearTimeout(tmr); tmr = setTimeout(parse, 300); });
  $(".jf-format").addEventListener("click", () => { const v = parse(); if (v !== null && v !== undefined) set(JSON.stringify(v, null, indent())); });
  $(".jf-min").addEventListener("click", () => { const v = parse(); if (v !== null && v !== undefined) set(JSON.stringify(v)); });
  $(".jf-sort").addEventListener("click", () => { const v = parse(); if (v !== null && v !== undefined) set(JSON.stringify(sortKeys(v), null, indent())); });
  $(".jf-copy").addEventListener("click", e => window.Color.copy(ta.value, e.target));
  $(".jf-dl").addEventListener("click", () => window.Color.download(`${fileName}.json`, ta.value, "application/json"));
  $(".jf-open").addEventListener("click", () => $(".jf-file").click());
  $(".jf-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    fileName = f.name.replace(/\.[^.]+$/, ""); set(await f.text()); parse(); e.target.value = "";
  });
  ta.addEventListener("dragover", e => e.preventDefault());
  ta.addEventListener("drop", async e => {
    const f = e.dataTransfer.files[0]; if (!f) return;
    e.preventDefault(); fileName = f.name.replace(/\.[^.]+$/, ""); set(await f.text()); parse();
  });
  root.querySelectorAll("[data-v]").forEach(b => b.addEventListener("click", () => {
    root.querySelectorAll("[data-v]").forEach(x => x.classList.toggle("active", x === b));
    const t = b.dataset.v === "tree";
    $(".jf-tree").hidden = !t; $(".jf-edit").hidden = t;
    if (t) tree();
  }));
  function tree() {
    const v = parse();
    const box = $(".jf-tree");
    if (v === null || v === undefined) { box.innerHTML = `<p class="hint-line">${T("Fix the JSON first.")}</p>`; return; }
    const node = (k, x, path, open) => {
      const key = k === null ? "" : `<span class="jt-k">${K.esc(k)}</span>: `;
      if (x && typeof x === "object") {
        const arr = Array.isArray(x), entries = Object.entries(x);
        return `<details ${open ? "open" : ""}><summary>${key}<span class="jt-t">${arr ? `[${entries.length}]` : `{${entries.length}}`}</span> <button type="button" class="jt-path" data-p="${K.esc(path)}" title="${T("Copy path")}">⧉</button></summary>
          <div class="jt-c">${entries.map(([kk, vv]) => node(kk, vv, arr ? `${path}[${kk}]` : /^[A-Za-z_$][\w$]*$/.test(kk) ? `${path}.${kk}` : `${path}[${JSON.stringify(kk)}]`, false)).join("")}</div></details>`;
      }
      const cls = x === null ? "null" : typeof x;
      return `<div class="jt-leaf">${key}<span class="jt-${cls}">${K.esc(JSON.stringify(x))}</span> <button type="button" class="jt-path" data-p="${K.esc(path)}" title="${T("Copy path")}">⧉</button></div>`;
    };
    box.innerHTML = node(null, v, "$", true);
    box.querySelectorAll(".jt-path").forEach(b => b.addEventListener("click", e => { e.preventDefault(); window.Color.copy(b.dataset.p, b); }));
  }
  numbers(); parse();
})();
