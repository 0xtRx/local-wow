// Markdown to Slides: write slides in Markdown (--- between slides), present them and export HTML or PDF.
(() => {
  const { T, save } = window.LWX;
  const esc = window.LWX.esc;
  const root = document.getElementById("app-root");
  const SAMPLE = `# My talk\n\nWritten in **Markdown** with LocalWOW\n\n---\n\n## Why Markdown slides?\n\n- Fast to write\n- Easy to change\n- Works offline\n\nNote: Speaker notes start with "Note:" and are not shown on the slide.\n\n---\n\n## Code works too\n\n\`\`\`bash\ndocker compose up -d\n\`\`\`\n\n---\n\n## A table\n\n| Tool | Time saved |\n|------|-----------:|\n| Slides | 2 h |\n| Diagrams | 1 h |\n\n---\n\n# Thank you!\n`;
  const THEMES = { dark: ["#202020", "#f2f2f0", "#9bc139", "#2b2b2b"], light: ["#ffffff", "#202020", "#1abc9c", "#f2f3ee"], paper: ["#f6efdf", "#3b3226", "#b5651d", "#ece2cc"],
    ocean: ["#0f2537", "#e8f1f8", "#4fc3f7", "#16324a"], bold: ["#9bc139", "#1a1a1a", "#202020", "#b2d45a"] };
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-row">
      <label class="x-lbl">${T("Theme")}</label><select class="ms-theme">${Object.keys(THEMES).map(k => `<option value="${k}">${T(k[0].toUpperCase() + k.slice(1))}</option>`).join("")}</select>
      <label class="x-lbl">${T("Text size")}</label><select class="ms-size"><option value="0.85">S</option><option value="1" selected>M</option><option value="1.2">L</option></select>
      <span style="flex:1"></span><button type="button" class="btn ghost small ms-open">${T("Open .md")}</button><input type="file" accept=".md,.txt" class="ms-file" hidden>
      <button type="button" class="btn ghost small ms-md">${T("Download .md")}</button><button type="button" class="btn ghost small ms-html">${T("Download HTML")}</button>
      <button type="button" class="btn ghost small ms-pdf">${T("Print / PDF")}</button><button type="button" class="btn primary small ms-present">▶ ${T("Present")}</button></div>
    <div class="ms-grid"><textarea class="md-in ms-in" spellcheck="true"></textarea><div class="ms-thumbs"></div></div>
    <p class="hint-line">${T("Separate slides with a line containing only ---. Lines starting with Note: are speaker notes. In the presentation: arrow keys, space, F for full screen, Esc to leave.")}</p></div>`;
  const $ = s => root.querySelector(s);
  const ta = $(".ms-in");
  ta.value = localStorage.getItem("lw-slides") ?? SAMPLE;
  const prefs = JSON.parse(localStorage.getItem("lw-slides-prefs") || '{"theme":"dark","size":"1"}');
  $(".ms-theme").value = prefs.theme; $(".ms-size").value = prefs.size;
  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
    s = esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, a, u) => safe(u) ? `<img src="${u}" alt="${a}">` : a)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => safe(u) ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : t)
      .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "<strong>$2</strong>")
      .replace(/(\*|_)(?=\S)(.+?)(?<=\S)\1/g, "<em>$2</em>")
      .replace(/~~(.+?)~~/g, "<del>$1</del>")
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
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
        html += `<pre><code${m[1] ? ` class="lang-${esc(m[1])}"` : ""}>${esc(code.join("\n"))}</code></pre>\n`; i++; continue;
      }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { flush(); const id = m[2].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-"); html += `<h${m[1].length} id="${esc(id)}">${inline(m[2])}</h${m[1].length}>\n`; i++; continue; }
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

  function slides() {
    return ta.value.replace(/\r\n?/g, "\n").split(/\n---+\s*\n/).map(s => {
      const notes = [], body = s.split("\n").filter(l => { if (/^Note:/i.test(l)) { notes.push(l.replace(/^Note:\s*/i, "")); return false; } return true; }).join("\n");
      return { html: render(body), notes: notes.join(" "), center: /^\s*#\s/.test(body.trim()) && body.trim().split("\n").filter(x => x.trim()).length <= 3 };
    }).filter(s => s.html.trim());
  }
  function css(scope) {
    const [bg, fg, ac, alt] = THEMES[$(".ms-theme").value], k = +$(".ms-size").value;
    return `${scope} .slide { width: 1280px; height: 720px; box-sizing: border-box; padding: 70px 90px; background: ${bg}; color: ${fg}; font: ${30 * k}px/1.45 Inter, "Segoe UI", system-ui, sans-serif; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-start; position: relative; }
      ${scope} .slide.center { justify-content: center; text-align: center; }
      ${scope} .slide h1 { font-size: ${76 * k}px; line-height: 1.1; margin: 0 0 24px; color: ${fg}; } ${scope} .slide h2 { font-size: ${52 * k}px; margin: 0 0 30px; color: ${ac}; } ${scope} .slide h3 { font-size: ${38 * k}px; margin: 0 0 18px; }
      ${scope} .slide p { margin: 0 0 18px; } ${scope} .slide ul, ${scope} .slide ol { margin: 0 0 18px; padding-left: 1.2em; } ${scope} .slide li { margin: 6px 0; } ${scope} .slide li::marker { color: ${ac}; }
      ${scope} .slide a { color: ${ac}; } ${scope} .slide strong { color: ${ac}; } ${scope} .slide img { max-width: 100%; max-height: 420px; border-radius: 10px; }
      ${scope} .slide pre { background: ${alt}; padding: 22px 26px; border-radius: 14px; font-size: ${22 * k}px; overflow: hidden; } ${scope} .slide code { font-family: "JetBrains Mono", Consolas, monospace; background: ${alt}; padding: 2px 8px; border-radius: 6px; font-size: .85em; } ${scope} .slide pre code { background: none; padding: 0; }
      ${scope} .slide blockquote { border-left: 6px solid ${ac}; margin: 0 0 18px; padding: 6px 26px; font-style: italic; opacity: .9; }
      ${scope} .slide table { border-collapse: collapse; font-size: ${24 * k}px; } ${scope} .slide th, ${scope} .slide td { border-bottom: 2px solid ${alt}; padding: 10px 22px; text-align: left; } ${scope} .slide th { color: ${ac}; }
      ${scope} .slide .num { position: absolute; right: 40px; bottom: 26px; font-size: 18px; opacity: .45; }`;
  }
  let style = document.createElement("style"); document.head.appendChild(style);
  function update() {
    localStorage.setItem("lw-slides", ta.value.slice(0, 1e6));
    localStorage.setItem("lw-slides-prefs", JSON.stringify({ theme: $(".ms-theme").value, size: $(".ms-size").value }));
    style.textContent = css(".ms-scope");
    const s = slides();
    $(".ms-thumbs").innerHTML = s.map((x, i) => `<div class="ms-thumb ms-scope" data-i="${i}"><div class="slide${x.center ? " center" : ""}">${x.html}<span class="num">${i + 1}</span></div></div>`).join("");
    fit();
  }
  function fit() { root.querySelectorAll(".ms-thumb").forEach(t => { const sc = t.clientWidth / 1280; t.style.height = 720 * sc + "px"; t.firstElementChild.style.transform = `scale(${sc})`; }); }
  function present(start = 0) {
    const s = slides(); let i = start;
    const ov = document.createElement("div"); ov.className = "ms-show ms-scope";
    ov.innerHTML = `<div class="ms-stage"></div><div class="ms-notes"></div>`;
    document.body.appendChild(ov);
    const stage = ov.querySelector(".ms-stage");
    const draw = () => { stage.innerHTML = `<div class="slide${s[i].center ? " center" : ""}">${s[i].html}<span class="num">${i + 1} / ${s.length}</span></div>`; const sc = Math.min(innerWidth / 1280, innerHeight / 720); stage.firstElementChild.style.transform = `scale(${sc})`; ov.querySelector(".ms-notes").textContent = s[i].notes; };
    const key = e => { if (["ArrowRight", "ArrowDown", " ", "PageDown"].includes(e.key)) { i = Math.min(s.length - 1, i + 1); draw(); e.preventDefault(); }
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) { i = Math.max(0, i - 1); draw(); e.preventDefault(); }
      else if (e.key === "Home") { i = 0; draw(); } else if (e.key === "End") { i = s.length - 1; draw(); }
      else if (e.key === "f" || e.key === "F") { document.fullscreenElement ? document.exitFullscreen() : ov.requestFullscreen?.(); }
      else if (e.key === "n" || e.key === "N") ov.classList.toggle("notes"); else if (e.key === "Escape") close(); };
    const close = () => { removeEventListener("keydown", key); removeEventListener("resize", draw); if (document.fullscreenElement) document.exitFullscreen(); ov.remove(); };
    ov.addEventListener("click", e => { if (e.clientX > innerWidth / 2) { i = Math.min(s.length - 1, i + 1); } else { i = Math.max(0, i - 1); } draw(); });
    addEventListener("keydown", key); addEventListener("resize", draw);
    ov.requestFullscreen?.().catch(() => {});
    draw();
  }
  function standalone(print) {
    const s = slides(), title = (ta.value.match(/^#\s+(.*)$/m) || [, "Slides"])[1];
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>
html,body{margin:0;background:#000;height:100%;overflow:hidden}${css("")}
#stage{width:100vw;height:100vh;display:grid;place-items:center} .slide{transform-origin:center;flex:none}
@media print{@page{size:1280px 720px;margin:0} html,body{overflow:visible;height:auto;background:none} #stage{display:block;width:auto;height:auto} .slide{transform:none!important;page-break-after:always;break-after:page}}
</style></head><body><div id="stage">${s.map((x, i) => `<div class="slide${x.center ? " center" : ""}"${i && !print ? ' style="display:none"' : ""}>${x.html}<span class="num">${i + 1} / ${s.length}</span></div>`).join("")}</div>
${print ? "<script>onload=()=>setTimeout(()=>print(),300)<\/script>" : `<script>(()=>{const s=[...document.querySelectorAll('.slide')];let i=0;const d=()=>{s.forEach((x,j)=>{x.style.display=j===i?'flex':'none';x.style.transform='scale('+Math.min(innerWidth/1280,innerHeight/720)+')'})};
addEventListener('keydown',e=>{if(['ArrowRight','ArrowDown',' ','PageDown'].includes(e.key))i=Math.min(s.length-1,i+1);else if(['ArrowLeft','ArrowUp','PageUp'].includes(e.key))i=Math.max(0,i-1);else if(e.key==='f')document.documentElement.requestFullscreen();d()});
addEventListener('click',e=>{i=e.clientX>innerWidth/2?Math.min(s.length-1,i+1):Math.max(0,i-1);d()});addEventListener('resize',d);d()})()<\/script>`}</body></html>`;
  }
  ta.addEventListener("input", update);
  $(".ms-theme").addEventListener("change", update); $(".ms-size").addEventListener("change", update);
  $(".ms-thumbs").addEventListener("dblclick", e => { const t = e.target.closest(".ms-thumb"); if (t) present(+t.dataset.i); });
  $(".ms-present").addEventListener("click", () => present(0));
  $(".ms-md").addEventListener("click", () => save("slides.md", new Blob([ta.value], { type: "text/markdown" })));
  $(".ms-html").addEventListener("click", () => save("slides.html", new Blob([standalone(false)], { type: "text/html" })));
  $(".ms-pdf").addEventListener("click", () => { const w = window.open(URL.createObjectURL(new Blob([standalone(true)], { type: "text/html" })), "_blank"); if (!w) window.Color.toast(T("Allow pop-ups to print.")); });
  $(".ms-open").addEventListener("click", () => $(".ms-file").click());
  $(".ms-file").addEventListener("change", async e => { if (e.target.files[0]) { ta.value = await e.target.files[0].text(); update(); } });
  addEventListener("resize", fit);
  update();
})();
