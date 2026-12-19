// Log Viewer: tail, search and follow log files and the systemd journal.
(() => {
  const { T, esc, size, ago, get } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-side">
    <div class="card-panel x-stack"><input type="search" class="lv-fq" placeholder="${T("Filter files")}"><div class="lv-files"><p class="hint-line">${T("Loading…")}</p></div></div>
    <div class="card-panel x-stack">
      <div class="x-row"><b class="lv-title x-mono" style="flex:1">${T("Choose a log file on the left.")}</b><span class="x-faint lv-meta"></span></div>
      <div class="x-row"><input type="search" class="lv-q" placeholder="${T("Search")}"><label class="check"><input type="checkbox" class="lv-rx"> Regex</label>
        <select class="lv-lines"><option value="500">500 ${T("lines")}</option><option value="1000" selected>1000 ${T("lines")}</option><option value="5000">5000 ${T("lines")}</option><option value="20000">20000 ${T("lines")}</option></select>
        <select class="lv-level"><option value="">${T("All levels")}</option><option value="err">${T("Errors only")}</option><option value="warn">${T("Warnings and errors")}</option></select></div>
      <div class="x-row"><label class="check"><input type="checkbox" class="lv-follow"> ${T("Follow (live)")}</label><label class="check"><input type="checkbox" class="lv-wrap" checked> ${T("Wrap lines")}</label>
        <span style="flex:1"></span><button type="button" class="btn ghost small lv-reload">${T("Refresh")}</button><button type="button" class="btn ghost small lv-copy">${T("Copy")}</button></div>
      <p class="sn-err lv-err"></p><pre class="x-term lv-term"></pre></div></div>`;
  const $ = s => root.querySelector(s);
  let files = [], cur = null, lines = [], offset = 0, journal = false;
  const ERR = /\b(error|err|fatal|crit(ical)?|emerg|alert|panic|exception|fail(ed|ure)?)\b/i, WARN = /\b(warn(ing)?)\b/i, INFO = /\b(info|notice)\b/i, DBG = /\b(debug|trace)\b/i;
  const level = l => ERR.test(l) ? "err" : WARN.test(l) ? "warn" : INFO.test(l) ? "info" : DBG.test(l) ? "debug" : "";
  function draw(stick = true) {
    const term = $(".lv-term"), atEnd = term.scrollTop + term.clientHeight >= term.scrollHeight - 30;
    const lv = $(".lv-level").value, q = $(".lv-q").value;
    let rx = null;
    if (q) { try { rx = new RegExp($(".lv-rx").checked ? q : q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"); } catch { rx = null; } }
    const shown = lines.filter(l => { const v = level(l); return !lv || v === "err" || (lv === "warn" && v === "warn"); });
    term.innerHTML = shown.map(l => { let h = esc(l); if (rx) h = h.replace(new RegExp(rx.source.replace(/&/g, "&amp;"), "gi"), m => `<mark>${m}</mark>`); const v = level(l); return v ? `<span class="lv-${v}">${h}</span>` : h; }).join("\n") || `<span class="x-faint">${T("No matching lines.")}</span>`;
    $(".lv-meta").textContent = T("{n} lines", { n: shown.length });
    if (stick && atEnd || !stick) term.scrollTop = term.scrollHeight;
  }
  function params() { return `lines=${$(".lv-lines").value}&q=${encodeURIComponent($(".lv-q").value)}&regex=${$(".lv-rx").checked ? 1 : 0}`; }
  async function open(path) {
    cur = path; journal = path === "@journal";
    $(".lv-err").textContent = ""; $(".lv-title").textContent = journal ? T("systemd journal") : path;
    root.querySelectorAll("[data-f]").forEach(b => b.classList.toggle("active", b.dataset.f === path));
    try {
      const j = await get(journal ? `/api/x/log-viewer/journal?${params()}` : `/api/x/log-viewer/read?path=${encodeURIComponent(path)}&${params()}`);
      lines = j.lines; offset = j.offset || 0; draw(false);
    } catch (e) { $(".lv-err").textContent = e.message; lines = []; draw(); }
  }
  function list() {
    const q = $(".lv-fq").value.toLowerCase();
    const groups = {};
    files.filter(f => !q || f.name.toLowerCase().includes(q)).forEach(f => (groups[f.root] = groups[f.root] || []).push(f));
    $(".lv-files").innerHTML = (journal || files.journal ? "" : "") + Object.entries(groups).map(([r, fs]) => `<div class="x-faint">${esc(r)}</div>
      <div class="lv-list">${fs.slice(0, 400).map(f => `<button type="button" data-f="${esc(f.path)}" class="${f.path === cur ? "active" : ""} ${f.readable ? "" : "dim"}" title="${esc(f.path)}">
        <span>${esc(f.name)}</span><small>${size(f.size)} · ${ago(f.mtime)}</small></button>`).join("")}</div>`).join("") || `<p class="x-empty">${T("No log files found.")}</p>`;
    if (files.hasJournal) $(".lv-files").insertAdjacentHTML("afterbegin", `<div class="lv-list"><button type="button" data-f="@journal" class="${cur === "@journal" ? "active" : ""}"><span>${T("systemd journal")}</span><small>journalctl</small></button></div>`);
  }
  get("/api/x/log-viewer/files").then(j => {
    files = j.files; files.hasJournal = j.journal;
    if (!j.roots.length) $(".lv-err").textContent = T("None of the log folders exist: {x}", { x: j.configured.join(", ") });
    list();
  }).catch(e => { $(".lv-files").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
  root.addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) open(b.dataset.f); });
  $(".lv-fq").addEventListener("input", list);
  let t;
  $(".lv-q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => cur && open(cur), 400); });
  [".lv-rx", ".lv-lines"].forEach(s => $(s).addEventListener("change", () => cur && open(cur)));
  $(".lv-level").addEventListener("change", () => draw(false));
  $(".lv-reload").addEventListener("click", () => cur && open(cur));
  $(".lv-wrap").addEventListener("change", () => { $(".lv-term").style.whiteSpace = $(".lv-wrap").checked ? "pre-wrap" : "pre"; });
  $(".lv-copy").addEventListener("click", () => window.Color.copy($(".lv-term").innerText));
  setInterval(async () => {
    if (!$(".lv-follow").checked || !cur || document.hidden) return;
    try {
      if (journal) return open(cur);
      const j = await get(`/api/x/log-viewer/follow?path=${encodeURIComponent(cur)}&offset=${offset}&${params()}`);
      offset = j.offset;
      if (j.lines.length) { lines = lines.concat(j.lines).slice(-20000); draw(true); }
    } catch (e) { $(".lv-err").textContent = e.message; }
  }, 2000);
})();
