// Dockerfile linter: the rules run on the server, results are shown next to the file.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  const EX = `FROM node:latest\nMAINTAINER someone@example.com\nRUN apt-get update && apt-get install curl\nWORKDIR app\nCOPY . .\nRUN cd /app && npm install\nENV API_TOKEN=secret123\nEXPOSE 3000\nCMD npm start\n`;
  root.innerHTML = `<div class="x-split dl-split"><div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1">Dockerfile</h3><button type="button" class="btn ghost small dl-ex">${T("Example")}</button><label class="btn ghost small">${T("Open file")}<input type="file" class="dl-f" hidden></label></div>
      <div class="dl-ed"><pre class="dl-gut x-mono"></pre><textarea class="x-mono dl-in" spellcheck="false" wrap="off"></textarea></div></div>
    <div class="card-panel x-stack"><div class="x-stats dl-stats"></div><div class="x-row"><label class="check"><input type="checkbox" class="dl-info" checked> ${T("Show tips")}</label></div><div class="dl-list"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let res = null, timer;
  const SEV = { error: ["bad", T("Error")], warning: ["warn", T("Warning")], info: ["", T("Tip")] };
  function gutter() {
    const n = $(".dl-in").value.split("\n").length, marks = {};
    (res ? res.issues : []).forEach(i => { if (!marks[i.line] || i.severity === "error") marks[i.line] = i.severity; });
    $(".dl-gut").innerHTML = Array.from({ length: n }, (_, i) => `<span class="${marks[i + 1] ? "dl-" + marks[i + 1] : ""}">${i + 1}</span>`).join("\n");
  }
  function render() {
    gutter();
    if (!res) return;
    const c = res.counts;
    $(".dl-stats").innerHTML = `<div class="x-stat"><b>${c.error}</b><span>${T("Errors")}</span></div><div class="x-stat"><b>${c.warning}</b><span>${T("Warnings")}</span></div><div class="x-stat"><b>${c.info}</b><span>${T("Tips")}</span></div><div class="x-stat"><b>${res.stages}</b><span>${T("Stages")}</span></div>`;
    const list = res.issues.filter(i => $(".dl-info").checked || i.severity !== "info");
    $(".dl-list").innerHTML = list.length ? list.map(i => `<div class="dl-item" data-line="${i.line}"><span class="x-badge ${SEV[i.severity][0]}">${SEV[i.severity][1]}</span><span class="x-mono x-faint">${T("Line {n}", {n: i.line})} · ${esc(i.rule)}</span><div>${esc(i.msg)}</div></div>`).join("")
      : `<p class="x-note"><span class="x-badge ok">✓</span> ${T("No problems found.")}</p>`;
  }
  async function lint() {
    const text = $(".dl-in").value;
    if (!text.trim()) { res = null; $(".dl-list").innerHTML = ""; $(".dl-stats").innerHTML = ""; gutter(); return; }
    try { res = await post("/api/x/dockerfile-linter/lint", { text }); render(); }
    catch (e) { $(".dl-list").innerHTML = `<p class="x-note bad">${esc(e.message)}</p>`; }
  }
  $(".dl-in").addEventListener("input", () => { gutter(); clearTimeout(timer); timer = setTimeout(lint, 350); });
  $(".dl-in").addEventListener("scroll", () => { $(".dl-gut").scrollTop = $(".dl-in").scrollTop; });
  $(".dl-info").addEventListener("change", render);
  $(".dl-ex").addEventListener("click", () => { $(".dl-in").value = EX; lint(); });
  $(".dl-f").addEventListener("change", async e => { if (e.target.files[0]) { $(".dl-in").value = await e.target.files[0].text(); lint(); } e.target.value = ""; });
  $(".dl-list").addEventListener("click", e => {
    const it = e.target.closest("[data-line]"); if (!it) return;
    const ta = $(".dl-in"), lines = ta.value.split("\n"), n = +it.dataset.line - 1, start = lines.slice(0, n).reduce((s, l) => s + l.length + 1, 0);
    ta.focus(); ta.setSelectionRange(start, start + (lines[n] || "").length); ta.scrollTop = Math.max(0, n * 20 - 60);
  });
  $(".dl-in").value = EX; lint();
})();
