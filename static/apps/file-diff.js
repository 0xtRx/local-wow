// Text & File Diff: Myers line diff with word-level highlights, side by side or inline.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="fd-in">
      ${["a", "b"].map(s => `<div class="card-panel">
        <div class="fd-head"><b>${s === "a" ? T("Original") : T("Changed")}</b> <span class="fd-fname" data-s="${s}"></span>
          <button type="button" class="btn small ghost fd-open" data-s="${s}">${T("Open file")}</button><input type="file" hidden data-s="${s}"></div>
        <textarea class="fd-ta" data-s="${s}" spellcheck="false" rows="12" placeholder="${T("Paste text or drop a file here…")}"></textarea></div>`).join("")}
    </div>
    <div class="card-panel fd-bar">
      <button type="button" class="btn primary fd-go">${T("Compare")}</button>
      <div class="ik-chips"><button type="button" class="tab-btn active" data-m="side">${T("Side by side")}</button><button type="button" class="tab-btn" data-m="inline">${T("Inline")}</button></div>
      <label class="check"><input type="checkbox" class="fd-ws"> ${T("Ignore whitespace")}</label>
      <label class="check"><input type="checkbox" class="fd-case"> ${T("Ignore case")}</label>
      <label class="check"><input type="checkbox" class="fd-only"> ${T("Only show changes")}</label>
      <button type="button" class="btn small ghost fd-swap">⇄ ${T("Swap")}</button>
      <span class="fd-stats"></span>
    </div>
    <div class="fd-out"></div>`;
  const $ = s => root.querySelector(s);
  let mode = "side";
  ["a", "b"].forEach(s => {
    const ta = root.querySelector(`.fd-ta[data-s="${s}"]`), inp = root.querySelector(`input[type=file][data-s="${s}"]`);
    const load = async f => { ta.value = await f.text(); root.querySelector(`.fd-fname[data-s="${s}"]`).textContent = f.name; };
    root.querySelector(`.fd-open[data-s="${s}"]`).addEventListener("click", () => inp.click());
    inp.addEventListener("change", async () => { if (inp.files[0]) await load(inp.files[0]); inp.value = ""; });
    ta.addEventListener("dragover", e => e.preventDefault());
    ta.addEventListener("drop", async e => { if (e.dataTransfer.files[0]) { e.preventDefault(); await load(e.dataTransfer.files[0]); } });
  });

  // Myers O(ND) diff on two arrays of keys. Returns [op, aIndex, bIndex] with op = "=", "-", "+".
  function diff(a, b) {
    const n = a.length, m = b.length, max = n + m, off = max + 1;
    const v = new Int32Array(2 * max + 3), trace = [];
    for (let d = 0; d <= max; d++) {
      trace.push(v.slice());
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
        let y = x - k;
        while (x < n && y < m && a[x] === b[y]) { x++; y++; }
        v[off + k] = x;
        if (x >= n && y >= m) return backtrack(trace, a, b, off, d);
      }
      if (d > 4000) break; // very different inputs: fall back to "all removed, all added"
    }
    return [...a.map((_, i) => ["-", i, -1]), ...b.map((_, j) => ["+", -1, j])];
  }
  function backtrack(trace, a, b, off, dEnd) {
    let x = a.length, y = b.length;
    const out = [];
    for (let d = dEnd; d > 0; d--) {
      const v = trace[d], k = x - y;
      const prevK = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? k + 1 : k - 1;
      const px = v[off + prevK], py = px - prevK;
      while (x > px && y > py) { out.push(["=", --x, --y]); }
      if (x === px) out.push(["+", -1, --y]); else out.push(["-", --x, -1]);
    }
    while (x > 0 && y > 0) out.push(["=", --x, --y]);
    return out.reverse();
  }
  function words(a, b) { // word-level highlight for a changed line pair
    const ta = a.match(/\s+|[\w\u00C0-\u024F]+|[^\s\w]/g) || [], tb = b.match(/\s+|[\w\u00C0-\u024F]+|[^\s\w]/g) || [];
    if (ta.length * tb.length > 250000) return [K.esc(a), K.esc(b)];
    let ra = "", rb = "";
    diff(ta, tb).forEach(([op, i, j]) => {
      if (op === "=") { ra += K.esc(ta[i]); rb += K.esc(tb[j]); }
      else if (op === "-") ra += `<del>${K.esc(ta[i])}</del>`;
      else rb += `<ins>${K.esc(tb[j])}</ins>`;
    });
    return [ra, rb];
  }
  function run() {
    const A = $('.fd-ta[data-s="a"]').value.replace(/\r\n?/g, "\n").split("\n"), B = $('.fd-ta[data-s="b"]').value.replace(/\r\n?/g, "\n").split("\n");
    const key = s => { if ($(".fd-ws").checked) s = s.replace(/\s+/g, " ").trim(); if ($(".fd-case").checked) s = s.toLowerCase(); return s; };
    const ops = diff(A.map(key), B.map(key));
    // pair up "-" followed by "+" runs as changed lines
    const rows = [];
    for (let i = 0; i < ops.length;) {
      if (ops[i][0] === "=") { rows.push({ t: "=", a: ops[i][1], b: ops[i][2] }); i++; continue; }
      const del = [], add = [];
      while (i < ops.length && ops[i][0] === "-") del.push(ops[i++][1]);
      while (i < ops.length && ops[i][0] === "+") add.push(ops[i++][2]);
      for (let k = 0; k < Math.max(del.length, add.length); k++) rows.push({ t: del[k] != null && add[k] != null ? "~" : del[k] != null ? "-" : "+", a: del[k] ?? -1, b: add[k] ?? -1 });
    }
    const added = rows.filter(r => r.t === "+" || r.t === "~").length, removed = rows.filter(r => r.t === "-" || r.t === "~").length;
    $(".fd-stats").innerHTML = rows.every(r => r.t === "=") ? `<b class="ok">${T("No differences")}</b>` :
      `<span class="fd-add">+${added}</span> <span class="fd-del">−${removed}</span> ${T("lines")}`;
    const only = $(".fd-only").checked;
    const ctx = new Set();
    if (only) rows.forEach((r, i) => { if (r.t !== "=") for (let j = i - 2; j <= i + 2; j++) ctx.add(j); });
    let html = "", gap = false;
    rows.forEach((r, i) => {
      if (only && !ctx.has(i)) { if (!gap) html += `<tr class="fd-gap"><td colspan="${mode === "side" ? 4 : 3}">⋯</td></tr>`; gap = true; return; }
      gap = false;
      const la = r.a >= 0 ? A[r.a] : "", lb = r.b >= 0 ? B[r.b] : "";
      let ha = K.esc(la), hb = K.esc(lb);
      if (r.t === "~") [ha, hb] = words(la, lb);
      if (mode === "side") {
        html += `<tr class="t${r.t === "~" ? "c" : r.t === "=" ? "e" : r.t === "-" ? "d" : "a"}">
          <td class="ln">${r.a >= 0 ? r.a + 1 : ""}</td><td class="sa">${r.a >= 0 ? ha : ""}</td>
          <td class="ln">${r.b >= 0 ? r.b + 1 : ""}</td><td class="sb">${r.b >= 0 ? hb : ""}</td></tr>`;
      } else {
        if (r.t === "=") html += `<tr class="te"><td class="ln">${r.a + 1}</td><td class="ln">${r.b + 1}</td><td>${ha}</td></tr>`;
        if (r.t === "-" || r.t === "~") html += `<tr class="td"><td class="ln">${r.a + 1}</td><td class="ln"></td><td>${ha}</td></tr>`;
        if (r.t === "+" || r.t === "~") html += `<tr class="ta"><td class="ln"></td><td class="ln">${r.b + 1}</td><td>${hb}</td></tr>`;
      }
    });
    $(".fd-out").innerHTML = `<div class="card-panel fd-res"><table class="fd-table ${mode}">${html}</table></div>`;
  }
  $(".fd-go").addEventListener("click", run);
  [".fd-ws", ".fd-case", ".fd-only"].forEach(s => $(s).addEventListener("change", () => $(".fd-out").innerHTML && run()));
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => {
    mode = b.dataset.m; root.querySelectorAll("[data-m]").forEach(x => x.classList.toggle("active", x === b));
    if ($(".fd-out").innerHTML) run();
  }));
  $(".fd-swap").addEventListener("click", () => {
    const a = $('.fd-ta[data-s="a"]'), b = $('.fd-ta[data-s="b"]'); [a.value, b.value] = [b.value, a.value];
    const fa = $('.fd-fname[data-s="a"]'), fb = $('.fd-fname[data-s="b"]'); [fa.textContent, fb.textContent] = [fb.textContent, fa.textContent];
    if ($(".fd-out").innerHTML) run();
  });
})();
