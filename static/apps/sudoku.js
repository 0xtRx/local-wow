// Sudoku: generator with a unique solution, notes, hints, undo, timer, solver and print.
(() => {
  const { T } = window.LWX;
  const root = document.getElementById("app-root");
  const LEVELS = { easy: 40, medium: 32, hard: 27, expert: 23 };
  let puzzle, solution, grid, notes, given, sel = -1, noteMode = false, hist = [], start = 0, timer, solving = false, hints = 0;
  root.innerHTML = `<div class="su-wrap"><div class="su-board card-panel"><div class="su-grid"></div></div>
    <div class="card-panel x-stack su-side"><div class="x-row"><select class="su-lv"><option value="easy">${T("Easy")}</option><option value="medium" selected>${T("Medium")}</option><option value="hard">${T("Hard")}</option><option value="expert">${T("Expert")}</option></select><button type="button" class="btn primary su-new">${T("New game")}</button></div>
    <div class="su-time">0:00</div>
    <div class="su-pad">${[1,2,3,4,5,6,7,8,9].map(n => `<button type="button" class="btn ghost" data-n="${n}">${n}</button>`).join("")}<button type="button" class="btn ghost" data-n="0">⌫</button></div>
    <div class="x-row"><button type="button" class="btn ghost su-note">✎ ${T("Notes")}: <b>${T("off")}</b></button><button type="button" class="btn ghost su-undo">↶ ${T("Undo")}</button></div>
    <div class="x-row"><button type="button" class="btn ghost su-hint">💡 ${T("Hint")}</button><button type="button" class="btn ghost su-check">✓ ${T("Check")}</button><button type="button" class="btn ghost su-solve">${T("Show solution")}</button></div>
    <div class="x-row"><button type="button" class="btn ghost su-input">${T("Enter a puzzle")}</button><button type="button" class="btn ghost su-print">🖨 ${T("Print")}</button></div>
    <div class="su-msg x-faint"></div><p class="x-faint">${T("Keyboard: arrows, 1-9, Backspace, N for notes.")}</p></div></div>`;
  const $ = s => root.querySelector(s);
  const rowOf = i => Math.floor(i / 9), colOf = i => i % 9, boxOf = i => Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);
  const peers = [...Array(81)].map((_, i) => [...Array(81).keys()].filter(j => j !== i && (rowOf(j) === rowOf(i) || colOf(j) === colOf(i) || boxOf(j) === boxOf(i))));
  const ok = (g, i, n) => peers[i].every(j => g[j] !== n);
  function solve(g, limit = 2) { // returns count of solutions (up to limit), fills first one into out
    let count = 0, out = null; const a = g.slice();
    (function rec() {
      let best = -1, bc = null;
      for (let i = 0; i < 81; i++) if (!a[i]) { const c = []; for (let n = 1; n <= 9; n++) if (ok(a, i, n)) c.push(n); if (!c.length) return; if (!bc || c.length < bc.length) { best = i; bc = c; if (c.length === 1) break; } }
      if (best < 0) { count++; if (!out) out = a.slice(); return; }
      for (const n of bc) { a[best] = n; rec(); if (count >= limit) return; } a[best] = 0;
    })();
    return { count, out };
  }
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function generate(level) {
    const g = Array(81).fill(0);
    for (let b = 0; b < 9; b += 4) { const ns = shuffle([1,2,3,4,5,6,7,8,9]); let k = 0; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g[(Math.floor(b / 3) * 3 + r) * 9 + (b % 3) * 3 + c] = ns[k++]; }
    const full = solve(g, 1).out, p = full.slice();
    let filled = 81;
    for (const i of shuffle([...Array(81).keys()])) { if (filled <= LEVELS[level]) break; const v = p[i]; p[i] = 0; if (solve(p, 2).count !== 1) p[i] = v; else filled--; }
    return { p, full };
  }
  function newGame(p, full) {
    puzzle = p; solution = full; grid = p.slice(); given = p.map(Boolean); notes = [...Array(81)].map(() => new Set()); hist = []; sel = -1; hints = 0; solving = false;
    start = Date.now(); clearInterval(timer); timer = setInterval(tick, 1000); tick(); $(".su-msg").textContent = ""; draw();
  }
  function tick() { const s = Math.floor((Date.now() - start) / 1000); $(".su-time").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
  function draw(bad = new Set()) {
    const v = sel >= 0 ? grid[sel] : 0;
    $(".su-grid").innerHTML = grid.map((n, i) => {
      const cls = ["su-c", given[i] && "g", i === sel && "sel", sel >= 0 && i !== sel && (rowOf(i) === rowOf(sel) || colOf(i) === colOf(sel) || boxOf(i) === boxOf(sel)) && "rel", v && n === v && "same", bad.has(i) && "bad", n && !given[i] && !peers[i].every(j => grid[j] !== n) && "clash"].filter(Boolean).join(" ");
      const inner = n ? n : notes[i].size ? `<span class="su-n">${[1,2,3,4,5,6,7,8,9].map(k => `<i>${notes[i].has(k) ? k : ""}</i>`).join("")}</span>` : "";
      return `<button type="button" class="${cls}" data-i="${i}">${inner}</button>`;
    }).join("");
  }
  function put(n) {
    if (sel < 0 || (given[sel] && !solving)) return;
    hist.push({ i: sel, v: grid[sel], nt: new Set(notes[sel]) });
    if (noteMode && n && !solving) { notes[sel].has(n) ? notes[sel].delete(n) : notes[sel].add(n); }
    else { grid[sel] = n; notes[sel].clear(); if (n) peers[sel].forEach(j => notes[j].delete(n)); }
    draw(); if (!solving && grid.every((x, i) => x === solution[i])) { clearInterval(timer); $(".su-msg").textContent = "🎉 " + T("Solved in {t}!", { t: $(".su-time").textContent }) + (hints ? " " + T("({n} hints)", { n: hints }) : ""); }
  }
  root.addEventListener("click", e => {
    const c = e.target.closest(".su-c"); if (c) { sel = +c.dataset.i; draw(); return; }
    const n = e.target.closest("[data-n]"); if (n) return put(+n.dataset.n);
    if (e.target.closest(".su-new")) { $(".su-msg").textContent = T("Creating…"); setTimeout(() => { const { p, full } = generate($(".su-lv").value); newGame(p, full); }, 20); }
    if (e.target.closest(".su-note")) { noteMode = !noteMode; $(".su-note b").textContent = T(noteMode ? "on" : "off"); }
    if (e.target.closest(".su-undo")) { const h = hist.pop(); if (h) { grid[h.i] = h.v; notes[h.i] = h.nt; draw(); } }
    if (e.target.closest(".su-hint")) { const empty = grid.map((x, i) => x !== solution[i] ? i : -1).filter(i => i >= 0); if (empty.length) { sel = sel >= 0 && grid[sel] !== solution[sel] ? sel : empty[Math.floor(Math.random() * empty.length)]; hints++; put(solution[sel]); } }
    if (e.target.closest(".su-check")) { const bad = new Set(grid.map((x, i) => x && x !== solution[i] ? i : -1).filter(i => i >= 0)); draw(bad); $(".su-msg").textContent = bad.size ? T("{n} wrong numbers marked.", { n: bad.size }) : T("Everything correct so far."); }
    if (e.target.closest(".su-solve")) { grid = solution.slice(); draw(); clearInterval(timer); }
    if (e.target.closest(".su-input")) {
      if (!solving) { solving = true; grid = Array(81).fill(0); given = Array(81).fill(false); notes = [...Array(81)].map(() => new Set()); clearInterval(timer); draw(); e.target.closest(".su-input").textContent = T("Solve this puzzle"); $(".su-msg").textContent = T("Type the numbers of your puzzle, then press Solve."); }
      else {
        const r = solve(grid, 2); e.target.closest(".su-input").textContent = T("Enter a puzzle");
        if (!r.count) { $(".su-msg").textContent = T("This puzzle has no solution."); return; }
        $(".su-msg").textContent = r.count > 1 ? T("Several solutions exist. This is one of them.") : T("Unique solution found.");
        solving = false; const p = grid.slice(); newGame(p, r.out); grid = r.out.slice(); clearInterval(timer); draw();
      }
    }
    if (e.target.closest(".su-print")) {
      const cells = puzzle.map((n, i) => `<td style="${colOf(i) % 3 === 2 && colOf(i) < 8 ? "border-right:3px solid #000;" : ""}${rowOf(i) % 3 === 2 && rowOf(i) < 8 ? "border-bottom:3px solid #000;" : ""}">${n || ""}</td>`);
      const w = window.open("", "_blank"); w.document.write(`<title>Sudoku</title><style>body{font-family:sans-serif;text-align:center}table{border-collapse:collapse;margin:30px auto;border:3px solid #000}td{width:52px;height:52px;border:1px solid #888;font-size:28px;text-align:center}</style><h2>Sudoku · ${T($(".su-lv").selectedOptions[0].text)}</h2><table>${[...Array(9)].map((_, r) => `<tr>${cells.slice(r * 9, r * 9 + 9).join("")}</tr>`).join("")}</table><script>print()<\/script>`); w.document.close();
    }
  });
  document.addEventListener("keydown", e => {
    if (e.target.closest("input,select,textarea") || sel < 0) return;
    const k = e.key;
    if (/^[1-9]$/.test(k)) put(+k); else if (k === "Backspace" || k === "Delete" || k === "0") put(0);
    else if (k === "n" || k === "N") $(".su-note").click();
    else if (k.startsWith("Arrow")) { const d = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[k]; sel = (sel + d + 81) % 81; draw(); e.preventDefault(); }
  });
  const { p, full } = generate("medium"); newGame(p, full);
})();
