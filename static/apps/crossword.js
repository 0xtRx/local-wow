// Crossword maker: lays out your words with clues, play it in the browser or print it.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  const KEY = "lw-crossword";
  const sample = T("PYTHON | Programming language named after a comedy group\nSERVER | Computer that runs LocalWOW\nNETWORK | Connects your devices\nBACKUP | Copy for emergencies\nROUTER | Box that sends packets on their way\nLINUX | Free operating system with a penguin");
  root.innerHTML = `<div class="x-split cw-wrap"><div class="card-panel x-stack"><label>${T("Title")}<input type="text" class="cw-title" value="${esc(T("My crossword"))}"></label>
      <label>${T("One word per line: WORD | clue")}<textarea class="cw-in" rows="12" spellcheck="false"></textarea></label>
      <div class="x-row"><button type="button" class="btn primary cw-make">${T("Create crossword")}</button><button type="button" class="btn ghost cw-again">${T("Try another layout")}</button></div>
      <div class="cw-info x-faint"></div></div>
    <div class="card-panel x-stack"><div class="x-row"><button type="button" class="btn ghost small cw-check">✓ ${T("Check")}</button><button type="button" class="btn ghost small cw-show">${T("Show solution")}</button><button type="button" class="btn ghost small cw-clear">${T("Clear")}</button><button type="button" class="btn ghost small cw-print">🖨 ${T("Print puzzle")}</button><button type="button" class="btn ghost small cw-print2">🖨 ${T("Print with solution")}</button></div>
      <div class="cw-board"></div><div class="cw-clues"></div></div></div>`;
  const $ = s => root.querySelector(s);
  $(".cw-in").value = localStorage.getItem(KEY) || sample;
  let L = null;
  const norm = w => w.toUpperCase().replace(/Ä/g, "AE").replace(/Ö/g, "OE").replace(/Ü/g, "UE").replace(/ß/g, "SS").replace(/[^A-Z0-9]/g, "");
  function parse() { return $(".cw-in").value.split("\n").map(l => { const [w, ...c] = l.split("|"); return { word: norm(w || ""), clue: c.join("|").trim() }; }).filter(x => x.word.length > 1); }
  function layout(words, tries = 40) {
    let best = null;
    for (let t = 0; t < tries; t++) {
      const order = t ? [...words].sort(() => Math.random() - .5).sort((a, b) => b.word.length - a.word.length + (Math.random() - .5) * 4) : [...words].sort((a, b) => b.word.length - a.word.length);
      const cells = new Map(), placed = [], at = (x, y) => cells.get(x + "," + y);
      const fits = (w, x, y, dx, dy) => {
        if (at(x - dx, y - dy) || at(x + dx * w.length, y + dy * w.length)) return -1;
        let cross = 0;
        for (let i = 0; i < w.length; i++) {
          const cx = x + dx * i, cy = y + dy * i, c = at(cx, cy);
          if (c) { if (c.ch !== w[i] || c[dx ? "h" : "v"]) return -1; cross++; }
          else if (at(cx + dy, cy + dx) || at(cx - dy, cy - dx)) return -1;
        }
        return cross;
      };
      const put = (e, x, y, dx, dy) => { for (let i = 0; i < e.word.length; i++) { const k = (x + dx * i) + "," + (y + dy * i), c = cells.get(k) || { ch: e.word[i] }; c[dx ? "h" : "v"] = true; cells.set(k, c); } placed.push({ ...e, x, y, dir: dx ? "a" : "d" }); };
      put(order[0], 0, 0, 1, 0);
      const rest = order.slice(1), skipped = [];
      for (let pass = 0; pass < 2; pass++) {
        for (const e of [...rest]) {
          let opt = null;
          for (const p of placed) for (let i = 0; i < p.word.length; i++) for (let j = 0; j < e.word.length; j++) {
            if (p.word[i] !== e.word[j]) continue;
            const [dx, dy] = p.dir === "a" ? [0, 1] : [1, 0], px = p.x + (p.dir === "a" ? i : 0), py = p.y + (p.dir === "d" ? i : 0);
            const x = px - dx * j, y = py - dy * j, s = fits(e.word, x, y, dx, dy);
            if (s > 0 && (!opt || s > opt.s)) opt = { x, y, dx, dy, s };
          }
          if (opt) { put(e, opt.x, opt.y, opt.dx, opt.dy); rest.splice(rest.indexOf(e), 1); }
        }
      }
      skipped.push(...rest);
      const xs = [...cells.keys()].map(k => +k.split(",")[0]), ys = [...cells.keys()].map(k => +k.split(",")[1]);
      const w = Math.max(...xs) - Math.min(...xs) + 1, h = Math.max(...ys) - Math.min(...ys) + 1;
      const score = placed.length * 1000 - w * h - Math.abs(w - h) * 3;
      if (!best || score > best.score) best = { score, placed: placed.map(p => ({ ...p, x: p.x - Math.min(...xs), y: p.y - Math.min(...ys) })), w, h, skipped };
    }
    // numbering
    const starts = new Map();
    best.placed.sort((a, b) => a.y - b.y || a.x - b.x).forEach(p => { const k = p.x + "," + p.y; if (!starts.has(k)) starts.set(k, starts.size + 1); p.num = starts.get(k); });
    best.grid = [...Array(best.h)].map(() => Array(best.w).fill(null));
    best.placed.forEach(p => { for (let i = 0; i < p.word.length; i++) best.grid[p.y + (p.dir === "d" ? i : 0)][p.x + (p.dir === "a" ? i : 0)] = p.word[i]; });
    return best;
  }
  function render(showSol = false) {
    if (!L) return;
    const nums = new Map(L.placed.map(p => [p.x + "," + p.y, p.num]));
    $(".cw-board").innerHTML = `<div class="cw-grid" style="grid-template-columns:repeat(${L.w},var(--cw))">${L.grid.flatMap((row, y) => row.map((ch, x) => ch ? `<label class="cw-cell">${nums.has(x + "," + y) ? `<small>${nums.get(x + "," + y)}</small>` : ""}<input maxlength="1" data-x="${x}" data-y="${y}" value="${showSol ? ch : ""}" autocomplete="off"></label>` : `<span class="cw-empty"></span>`)).join("")}</div>`;
    const list = d => L.placed.filter(p => p.dir === d).sort((a, b) => a.num - b.num).map(p => `<li><b>${p.num}</b> ${esc(p.clue || "…")} <span class="x-faint">(${p.word.length})</span></li>`).join("");
    $(".cw-clues").innerHTML = `<div><h4>${T("Across")}</h4><ol>${list("a")}</ol></div><div><h4>${T("Down")}</h4><ol>${list("d")}</ol></div>`;
  }
  function make() {
    localStorage.setItem(KEY, $(".cw-in").value);
    const words = parse(); if (words.length < 2) { $(".cw-info").textContent = T("Enter at least 2 words."); return; }
    L = layout(words); render();
    $(".cw-info").textContent = T("{n} of {m} words placed · {w} × {h} squares", { n: L.placed.length, m: words.length, w: L.w, h: L.h }) + (L.skipped.length ? " · " + T("Not placed: {w}", { w: L.skipped.map(s => s.word).join(", ") }) : "");
  }
  let dir = "a";
  root.addEventListener("input", e => {
    const i = e.target.closest(".cw-cell input"); if (!i) return;
    i.value = norm(i.value).slice(-1); i.parentElement.classList.remove("bad", "good");
    if (i.value) { const x = +i.dataset.x + (dir === "a" ? 1 : 0), y = +i.dataset.y + (dir === "d" ? 1 : 0); root.querySelector(`.cw-cell input[data-x="${x}"][data-y="${y}"]`)?.focus(); }
  });
  root.addEventListener("keydown", e => {
    const i = e.target.closest(".cw-cell input"); if (!i) return;
    const m = { ArrowRight: [1, 0, "a"], ArrowLeft: [-1, 0, "a"], ArrowDown: [0, 1, "d"], ArrowUp: [0, -1, "d"] }[e.key];
    if (m) { dir = m[2]; root.querySelector(`.cw-cell input[data-x="${+i.dataset.x + m[0]}"][data-y="${+i.dataset.y + m[1]}"]`)?.focus(); e.preventDefault(); }
    if (e.key === "Backspace" && !i.value) { const x = +i.dataset.x - (dir === "a" ? 1 : 0), y = +i.dataset.y - (dir === "d" ? 1 : 0); root.querySelector(`.cw-cell input[data-x="${x}"][data-y="${y}"]`)?.focus(); }
  });
  root.addEventListener("focusin", e => { const i = e.target.closest(".cw-cell input"); if (!i || !L) return; const x = +i.dataset.x, y = +i.dataset.y; const h = (L.grid[y][x - 1] || L.grid[y][x + 1]), v = ((L.grid[y - 1] || [])[x] || (L.grid[y + 1] || [])[x]); if (h && !v) dir = "a"; else if (v && !h) dir = "d"; });
  function printIt(sol) {
    const nums = new Map(L.placed.map(p => [p.x + "," + p.y, p.num]));
    const grid = L.grid.map((row, y) => `<tr>${row.map((ch, x) => ch ? `<td class="c"><small>${nums.get(x + "," + y) || ""}</small>${sol ? ch : ""}</td>` : `<td></td>`).join("")}</tr>`).join("");
    const list = d => L.placed.filter(p => p.dir === d).sort((a, b) => a.num - b.num).map(p => `<li value="${p.num}">${esc(p.clue || "")} (${p.word.length})</li>`).join("");
    const w = window.open("", "_blank");
    w.document.write(`<title>${esc($(".cw-title").value)}</title><style>body{font-family:sans-serif;margin:24px}table{border-collapse:collapse;margin:16px 0}td{width:30px;height:30px;padding:0}td.c{border:1px solid #000;position:relative;text-align:center;font-size:17px;font-weight:bold}td small{position:absolute;top:1px;left:2px;font-size:9px;font-weight:normal}.cl{display:flex;gap:40px}.cl div{flex:1}</style><h2>${esc($(".cw-title").value)}</h2><table>${grid}</table><div class="cl"><div><h3>${T("Across")}</h3><ol>${list("a")}</ol></div><div><h3>${T("Down")}</h3><ol>${list("d")}</ol></div></div><script>print()<\/script>`);
    w.document.close();
  }
  root.addEventListener("click", e => {
    if (e.target.closest(".cw-make") || e.target.closest(".cw-again")) make();
    if (!L) return;
    if (e.target.closest(".cw-show")) render(true);
    if (e.target.closest(".cw-clear")) render(false);
    if (e.target.closest(".cw-check")) { let wrong = 0, empty = 0; root.querySelectorAll(".cw-cell input").forEach(i => { const ok = i.value === L.grid[+i.dataset.y][+i.dataset.x]; if (!i.value) empty++; else if (!ok) wrong++; i.parentElement.classList.toggle("bad", !!i.value && !ok); i.parentElement.classList.toggle("good", ok); }); $(".cw-info").textContent = wrong || empty ? T("{w} wrong, {e} empty", { w: wrong, e: empty }) : "🎉 " + T("All correct!"); }
    if (e.target.closest(".cw-print")) printIt(false);
    if (e.target.closest(".cw-print2")) printIt(true);
  });
  make();
})();
