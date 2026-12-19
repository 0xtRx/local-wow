// Markdown Editor: small, safe Markdown renderer (escapes HTML) with live preview and export.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const SAMPLE = `# Hello LocalWOW\n\nWrite **Markdown** on the left and see the *preview* on the right.\n\n## Lists\n\n- Fast\n- Private\n  - Runs offline\n- [x] Task lists\n- [ ] More tools\n\n1. First\n2. Second\n\n## Code\n\n\`\`\`js\nconsole.log("local");\n\`\`\`\n\n> Quotes work too.\n\n| Tool | Category |\n|------|:--------:|\n| Merge PDF | PDF |\n| Trim Video | Video |\n\n[A link](https://github.com/0xtRx) and \`inline code\`.\n`;
  root.innerHTML = `
    <div class="card-panel md-bar ik-chips">
      ${[["**", "B"], ["_", "I"], ["`", "</>"], ["# ", "H1"], ["## ", "H2"], ["- ", "•"], ["1. ", "1."], ["> ", "❝"], ["[](url)", "🔗"]].map(([m, l]) => `<button type="button" class="tab-btn md-f" data-m="${K.esc(m)}">${K.esc(l)}</button>`).join("")}
      <span class="md-sp"></span>
      <button type="button" class="btn small ghost md-open">${T("Open file")}</button><input type="file" accept=".md,.markdown,.txt" hidden class="md-file">
      <button type="button" class="btn small ghost md-html">${T("Copy HTML")}</button>
      <button type="button" class="btn small ghost md-dl-md">${T("Download .md")}</button>
      <button type="button" class="btn small primary md-dl-html">${T("Download HTML")}</button>
    </div>
    <div class="md-grid"><textarea class="md-in" spellcheck="true"></textarea><div class="card-panel md-out"></div></div>
    <p class="hint-line md-info"></p>`;
  const $ = s => root.querySelector(s);
  const ta = $(".md-in");
  ta.value = localStorage.getItem("lw-md") ?? SAMPLE;

  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
    s = K.esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, a, u) => safe(u) ? `<img src="${u}" alt="${a}">` : a)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => safe(u) ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : t)
      .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "<strong>$2</strong>")
      .replace(/(\*|_)(?=\S)(.+?)(?<=\S)\1/g, "<em>$2</em>")
      .replace(/~~(.+?)~~/g, "<del>$1</del>")
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${K.esc(codes[i])}</code>`);
  }
  const safe = u => /^(https?:|mailto:|#|\/|\.\/|data:image\/)/i.test(u.replace(/&amp;/g, "&"));
  function render(md) {
    const lines = md.replace(/\r\n?/g, "\n").split("\n");
    let html = "", i = 0;
    const para = [];
    const flush = () => { if (para.length) { html += `<p>${inline(para.join(" ")).replace(/ ?\u0001 ?/g, "<br>")}</p>\n`; para.length = 0; } };
    while (i < lines.length) {
      const l = lines[i];
      let m;
      if ((m = /^```\s*([\w+-]*)/.exec(l))) {
        flush(); const code = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
        html += `<pre><code${m[1] ? ` class="lang-${K.esc(m[1])}"` : ""}>${K.esc(code.join("\n"))}</code></pre>\n`; i++; continue;
      }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { flush(); const id = m[2].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-"); html += `<h${m[1].length} id="${K.esc(id)}">${inline(m[2])}</h${m[1].length}>\n`; i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); html += "<hr>\n"; i++; continue; }
      if (/^>\s?/.test(l)) { flush(); const q = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, "")); html += `<blockquote>${render(q.join("\n"))}</blockquote>\n`; continue; }
      if (/\|/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
        flush();
        const cells = s => s.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
        const al = cells(lines[i + 1]).map(c => c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "");
        html += `<table><thead><tr>${cells(l).map((c, j) => `<th${al[j] ? ` style="text-align:${al[j]}"` : ""}>${inline(c)}</th>`).join("")}</tr></thead><tbody>`;
        i += 2;
        while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) { html += `<tr>${cells(lines[i]).map((c, j) => `<td${al[j] ? ` style="text-align:${al[j]}"` : ""}>${inline(c)}</td>`).join("")}</tr>`; i++; }
        html += "</tbody></table>\n"; continue;
      }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) { flush(); const r = list(lines, i, 0); html += r.html; i = r.i; continue; }
      if (!l.trim()) { flush(); i++; continue; }
      para.push(l.trim()); if (/ {2}$/.test(l)) para.push("\u0001"); i++;
    }
    flush();
    return html;
  }
  function list(lines, i, indent) {
    const ordered = /^\s*\d+[.)]/.test(lines[i]);
    let html = ordered ? "<ol>" : "<ul>";
    while (i < lines.length) {
      const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
      if (!m) { if (lines[i].trim() && /^\s{2,}/.test(lines[i])) { i++; continue; } break; }
      const ind = m[1].length;
      if (ind < indent) break;
      if (ind > indent) { const r = list(lines, i, ind); html = html.replace(/<\/li>$/, "") + r.html + "</li>"; i = r.i; continue; }
      let text = m[3], box = "";
      const t = /^\[( |x|X)\]\s+(.*)$/.exec(text);
      if (t) { box = `<input type="checkbox" disabled${t[1] !== " " ? " checked" : ""}> `; text = t[2]; }
      html += `<li${box ? ' class="task"' : ""}>${box}${inline(text)}</li>`; i++;
    }
    return { html: html + (ordered ? "</ol>" : "</ul>") + "\n", i };
  }
  function update() {
    localStorage.setItem("lw-md", ta.value.slice(0, 1e6));
    $(".md-out").innerHTML = render(ta.value);
    const words = (ta.value.match(/[\p{L}\p{N}]+/gu) || []).length;
    $(".md-info").textContent = `${words} ${T("Words")} · ${ta.value.length} ${T("characters")}`;
  }
  const page = () => `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${K.esc((ta.value.match(/^#\s+(.*)$/m) || [, "Document"])[1])}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#202020}pre{background:#f4f4f4;padding:12px;border-radius:8px;overflow:auto}code{background:#f4f4f4;padding:1px 4px;border-radius:4px}pre code{padding:0}blockquote{border-left:4px solid #9bc139;margin:0;padding-left:14px;color:#555}table{border-collapse:collapse}th,td{border:1px solid #ddd;padding:6px 10px}img{max-width:100%}li.task{list-style:none}</style>
</head><body>\n${render(ta.value)}</body></html>\n`;
  ta.addEventListener("input", update);
  ta.addEventListener("scroll", () => { const o = $(".md-out"); o.scrollTop = ta.scrollTop / Math.max(1, ta.scrollHeight - ta.clientHeight) * (o.scrollHeight - o.clientHeight); });
  root.querySelectorAll(".md-f").forEach(b => b.addEventListener("click", () => {
    const m = b.dataset.m, s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e);
    let ins;
    if (m.endsWith(" ")) { const ls = ta.value.lastIndexOf("\n", s - 1) + 1; ta.setRangeText(m, ls, ls, "end"); update(); ta.focus(); return; }
    if (m === "[](url)") ins = `[${sel || T("text")}](https://)`; else ins = m + (sel || T("text")) + m;
    ta.setRangeText(ins, s, e, "select"); update(); ta.focus();
  }));
  $(".md-open").addEventListener("click", () => $(".md-file").click());
  $(".md-file").addEventListener("change", async e => { if (e.target.files[0]) { ta.value = await e.target.files[0].text(); update(); } e.target.value = ""; });
  $(".md-html").addEventListener("click", e => window.Color.copy(render(ta.value), e.target));
  $(".md-dl-md").addEventListener("click", () => window.Color.download("document.md", ta.value, "text/markdown"));
  $(".md-dl-html").addEventListener("click", () => window.Color.download("document.html", page(), "text/html"));
  update();
})();
