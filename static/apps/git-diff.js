// Git diff viewer: parses unified diffs (git diff / .patch) into a file list with side-by-side or inline view.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  let files = [], mode = localStorage.getItem("lw-gd-mode") || "split";
  root.innerHTML = `<div class="card-panel x-stack gd-input"><div class="x-row"><b style="flex:1">${T("Paste the output of git diff, git show or a .patch file")}</b><button type="button" class="btn ghost small gd-open">${T("Open file")}</button><input type="file" class="gd-file" accept=".diff,.patch,.txt" hidden><button type="button" class="btn primary small gd-go">${T("Show")}</button></div>
    <textarea class="gd-text mono" rows="8" spellcheck="false"></textarea></div><div class="gd-out x-stack"></div>`;
  const $ = s => root.querySelector(s);
  $(".gd-text").value = `diff --git a/app.py b/app.py
index 3b18e51..a9c2f10 100644
--- a/app.py
+++ b/app.py
@@ -1,7 +1,8 @@
 from flask import Flask
+import os
 
 app = Flask(__name__)
-PORT = 5000
+PORT = int(os.environ.get("PORT", 5000))
 
 @app.get("/")
 def home():
diff --git a/README.md b/README.md
new file mode 100644
--- /dev/null
+++ b/README.md
@@ -0,0 +1,2 @@
+# Demo
+Set PORT to change the port.
`;
  function parse(text) {
    const out = []; let f = null, h = null, ol = 0, nl = 0;
    for (const line of text.replace(/\r/g, "").split("\n")) {
      if (line.startsWith("diff --git ")) { f = { from: "", to: "", hunks: [], add: 0, del: 0, meta: [] }; out.push(f); const m = line.match(/ a\/(.*) b\/(.*)$/); if (m) { f.from = m[1]; f.to = m[2]; } h = null; continue; }
      if (line.startsWith("--- ")) { if (!f || f.hunks.length) { f = { from: "", to: "", hunks: [], add: 0, del: 0, meta: [] }; out.push(f); } f.from = line.slice(4).replace(/^a\//, "").replace(/\t.*$/, ""); continue; }
      if (line.startsWith("+++ ") && f && !h) { f.to = line.slice(4).replace(/^b\//, "").replace(/\t.*$/, ""); continue; }
      const hm = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/);
      if (hm && f) { h = { head: line, ctx: hm[3].trim(), lines: [] }; f.hunks.push(h); ol = +hm[1]; nl = +hm[2]; continue; }
      if (!h) { if (f && line) f.meta.push(line); continue; }
      if (line.startsWith("+")) { h.lines.push({ t: "add", n: nl++, s: line.slice(1) }); f.add++; }
      else if (line.startsWith("-")) { h.lines.push({ t: "del", o: ol++, s: line.slice(1) }); f.del++; }
      else if (line.startsWith("\\")) { /* no newline at end */ }
      else { h.lines.push({ t: "ctx", o: ol++, n: nl++, s: line.slice(1) }); }
    }
    return out.filter(x => x.hunks.length || x.meta.length);
  }
  function wordDiff(a, b) {
    const A = a.split(/(\s+|\b)/), B = b.split(/(\s+|\b)/);
    if (A.length * B.length > 40000) return [esc(a), esc(b)];
    const dp = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0, ra = "", rb = "";
    while (i < A.length && j < B.length) { if (A[i] === B[j]) { ra += esc(A[i]); rb += esc(B[j]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) ra += `<mark>${esc(A[i++])}</mark>`; else rb += `<mark>${esc(B[j++])}</mark>`; }
    while (i < A.length) ra += `<mark>${esc(A[i++])}</mark>`; while (j < B.length) rb += `<mark>${esc(B[j++])}</mark>`;
    return [ra, rb];
  }
  function hunkRows(h) {
    const rows = []; let i = 0;
    while (i < h.lines.length) {
      const l = h.lines[i];
      if (l.t === "ctx") { rows.push([l, l]); i++; continue; }
      const dels = [], adds = [];
      while (i < h.lines.length && h.lines[i].t === "del") dels.push(h.lines[i++]);
      while (i < h.lines.length && h.lines[i].t === "add") adds.push(h.lines[i++]);
      for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push([dels[k] || null, adds[k] || null]);
    }
    return rows;
  }
  function render() {
    const tot = files.reduce((a, f) => [a[0] + f.add, a[1] + f.del], [0, 0]);
    $(".gd-out").innerHTML = files.length ? `<div class="card-panel x-row"><b>${T("{n} files changed", { n: files.length })}</b><span class="x-ok">+${tot[0]}</span><span class="x-bad">−${tot[1]}</span><span style="flex:1"></span>
        <div class="x-tabs gd-mode"><button type="button" data-m="split" class="${mode === "split" ? "active" : ""}">${T("Side by side")}</button><button type="button" data-m="inline" class="${mode === "inline" ? "active" : ""}">${T("Inline")}</button></div></div>
      <div class="card-panel gd-toc">${files.map((f, i) => `<a href="#gd-f${i}"><span class="gd-st">${f.from === "/dev/null" ? "A" : f.to === "/dev/null" ? "D" : f.from !== f.to ? "R" : "M"}</span>${esc(f.to === "/dev/null" ? f.from : f.to)} <span class="x-ok">+${f.add}</span> <span class="x-bad">−${f.del}</span></a>`).join("")}</div>
      ${files.map((f, i) => `<div class="card-panel gd-file" id="gd-f${i}"><details open><summary><b class="mono">${esc(f.from !== f.to && f.from !== "/dev/null" && f.to !== "/dev/null" ? f.from + " → " + f.to : f.to === "/dev/null" ? f.from : f.to)}</b> <span class="x-ok">+${f.add}</span> <span class="x-bad">−${f.del}</span></summary>
        <div class="x-scroll"><table class="gd-t gd-${mode}">${f.hunks.map(h => `<tr class="gd-h"><td colspan="${mode === "split" ? 4 : 3}">${esc(h.head)}</td></tr>` + (mode === "split" ? hunkRows(h).map(([a, b]) => {
          let sa = a ? esc(a.s) : "", sb = b ? esc(b.s) : ""; if (a && b && a.t === "del" && b.t === "add") [sa, sb] = wordDiff(a.s, b.s);
          return `<tr><td class="gd-n">${a ? a.o : ""}</td><td class="gd-c ${a ? a.t : "empty"}">${sa}</td><td class="gd-n">${b ? b.n : ""}</td><td class="gd-c ${b ? b.t : "empty"}">${sb}</td></tr>`;
        }).join("") : h.lines.map(l => `<tr><td class="gd-n">${l.o ?? ""}</td><td class="gd-n">${l.n ?? ""}</td><td class="gd-c ${l.t}">${l.t === "add" ? "+" : l.t === "del" ? "−" : " "} ${esc(l.s)}</td></tr>`).join(""))).join("")}</table></div></details></div>`).join("")}`
      : `<div class="card-panel x-empty">${T("No diff found in this text.")}</div>`;
  }
  const go = () => { files = parse($(".gd-text").value); render(); };
  $(".gd-go").addEventListener("click", go);
  $(".gd-open").addEventListener("click", () => $(".gd-file").click());
  $(".gd-file").addEventListener("change", async e => { const f = e.target.files[0]; if (f) { $(".gd-text").value = await f.text(); go(); } });
  root.addEventListener("click", e => { const m = e.target.closest("[data-m]"); if (m) { mode = m.dataset.m; localStorage.setItem("lw-gd-mode", mode); render(); } });
  $(".gd-text").addEventListener("paste", () => setTimeout(go, 0));
  go();
})();
