// Bingo cards: 75-ball, 90-ball or word bingo; unique numbered cards from a game seed, printing and a caller screen.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack">
    <div class="x-tabs bg-tabs"><button type="button" class="tab-btn active" data-v="cards">🎟 ${T("Cards")}</button><button type="button" class="tab-btn" data-v="call">📣 ${T("Caller")}</button></div>
    <div class="bg-view" data-v="cards"><div class="lp-main"><div class="card-panel x-stack"><div class="bg-prev"></div></div>
      <div class="card-panel x-stack lp-side">
        <label>${T("Kind")} <select class="bg-kind"><option value="75">${T("75 numbers (B-I-N-G-O)")}</option><option value="90">${T("90 numbers (3×9 tickets)")}</option><option value="words">${T("Own words")}</option></select></label>
        <label class="bg-wl" hidden>${T("Words (one per line)")} <textarea class="bg-words" rows="8"></textarea></label>
        <label class="bg-sl" hidden>${T("Grid")} <select class="bg-size"><option value="3">3×3</option><option value="4">4×4</option><option value="5" selected>5×5</option></select></label>
        <label class="x-check bg-fl"><input type="checkbox" class="bg-free" checked> ${T("Free field in the middle")}</label>
        <label>${T("Title")} <input type="text" class="bg-title" value="BINGO"></label>
        <div class="x-fields"><label>${T("Number of cards")} <input type="number" class="bg-n" min="1" max="300" value="12"></label><label>${T("Cards per page")} <select class="bg-pp"><option value="1">1</option><option value="2">2</option><option value="4" selected>4</option><option value="6">6</option></select></label></div>
        <label>${T("Color")} <input type="color" class="bg-color" value="#9bc139"></label>
        <label>${T("Game number")} <span class="x-row"><input type="text" class="bg-seed x-mono" style="flex:1"><button type="button" class="btn ghost small bg-reseed">${T("New")}</button></span></label>
        <p class="x-faint">${T("The game number makes the cards reproducible: the caller screen can check any card by its number.")}</p>
        <button type="button" class="btn primary bg-print">🖨 ${T("Print cards")}</button>
      </div></div></div>
    <div class="bg-view" data-v="call" hidden><div class="lp-main"><div class="card-panel x-stack bg-caller">
        <div class="bg-ball">–</div><div class="x-row" style="justify-content:center"><button type="button" class="btn primary bg-draw">${T("Draw next")} (Space)</button><button type="button" class="btn ghost bg-undo">↶ ${T("Undo")}</button><button type="button" class="btn ghost bg-restart">${T("New round")}</button></div>
        <p class="x-faint bg-count" style="text-align:center"></p><div class="bg-board"></div></div>
      <div class="card-panel x-stack lp-side"><h3>${T("Check a card")}</h3><div class="x-row"><input type="number" class="bg-chk" min="1" placeholder="${T("Card number")}" style="flex:1"><button type="button" class="btn ghost bg-check">${T("Check")}</button></div><div class="bg-res"></div>
        <label class="x-check"><input type="checkbox" class="bg-speak"> ${T("Read the numbers aloud")}</label></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  const st = JSON.parse(localStorage.getItem("lw-bingo") || "{}");
  const newSeed = () => Math.random().toString(36).slice(2, 8).toUpperCase();
  $(".bg-seed").value = st.seed || newSeed(); $(".bg-kind").value = st.kind || "75"; $(".bg-words").value = st.words || "";
  let drawn = st.drawn || [];
  function persist() { localStorage.setItem("lw-bingo", JSON.stringify({ seed: $(".bg-seed").value, kind: $(".bg-kind").value, words: $(".bg-words").value, drawn })); }
  // seeded random (mulberry32 over a string hash)
  function rng(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } let a = h >>> 0;
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const shuffle = (arr, r) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  const words = () => [...new Set($(".bg-words").value.split("\n").map(w => w.trim()).filter(Boolean))];
  const size = () => $(".bg-kind").value === "75" ? 5 : +$(".bg-size").value;
  const hasFree = () => $(".bg-kind").value !== "90" && size() % 2 === 1 && $(".bg-free").checked;
  // A card is rows of cells; a cell is a number, a word, "" (empty, 90-ball) or null (free field).
  function card(n) {
    const r = rng($(".bg-seed").value + ":" + $(".bg-kind").value + ":" + n), kind = $(".bg-kind").value;
    if (kind === "75") {
      const cols = [0, 1, 2, 3, 4].map(c => shuffle([...Array(15)].map((_, i) => c * 15 + i + 1), r).slice(0, 5));
      return [0, 1, 2, 3, 4].map(y => cols.map((col, x) => hasFree() && x === 2 && y === 2 ? null : col[y]));
    }
    if (kind === "90") {
      for (let tries = 0; tries < 200; tries++) {
        const counts = Array(9).fill(1); let left = 6;
        while (left) { const c = Math.floor(r() * 9); if (counts[c] < 3) { counts[c]++; left--; } }
        const grid = [[], [], []].map(() => Array(9).fill("")), rowN = [0, 0, 0];
        let ok = true;
        const order = [...counts.keys()].sort((a, b) => counts[b] - counts[a]);
        for (const c of order) {
          const rows = shuffle([0, 1, 2], r).sort((a, b) => rowN[a] - rowN[b]).slice(0, counts[c]);
          if (rows.some(y => rowN[y] >= 5)) { ok = false; break; }
          const lo = c === 0 ? 1 : c * 10, hi = c === 8 ? 90 : c * 10 + 9;
          const nums = shuffle([...Array(hi - lo + 1)].map((_, i) => lo + i), r).slice(0, counts[c]).sort((a, b) => a - b);
          rows.sort((a, b) => a - b).forEach((y, i) => { grid[y][c] = nums[i]; rowN[y]++; });
        }
        if (ok && rowN.every(v => v === 5)) return grid;
      }
    }
    const S = size(), list = shuffle(words().slice(), r), cells = S * S - (hasFree() ? 1 : 0);
    const pick = list.length >= cells ? list.slice(0, cells) : [...list, ...Array(cells - list.length).fill("?")];
    const out = []; let k = 0;
    for (let y = 0; y < S; y++) { const row = []; for (let x = 0; x < S; x++) row.push(hasFree() && x === (S - 1) / 2 && y === (S - 1) / 2 ? null : pick[k++]); out.push(row); }
    return out;
  }
  function cardHtml(n, marks) {
    const g = card(n), kind = $(".bg-kind").value, title = $(".bg-title").value;
    const head = kind === "75" ? `<tr>${"BINGO".split("").map(c => `<th>${c}</th>`).join("")}</tr>` : "";
    const isM = v => marks && v != null && v !== "" && marks.has(String(v));
    return `<div class="bg-card bg-k${kind}" style="--bc:${$(".bg-color").value}"><div class="bg-ct">${esc(title)}<span>#${n}</span></div><table>${head}${g.map(row => `<tr>${row.map(v => `<td class="${v === null ? "free" : v === "" ? "empty" : ""}${isM(v) || (marks && v === null) ? " hit" : ""}">${v === null ? "★" : esc(String(v))}</td>`).join("")}</tr>`).join("")}</table><div class="bg-cf">${T("Game")} ${esc($(".bg-seed").value)}</div></div>`;
  }
  function preview() {
    const kind = $(".bg-kind").value;
    $(".bg-wl").hidden = $(".bg-sl").hidden = kind !== "words"; $(".bg-fl").hidden = kind === "90";
    if (kind === "words" && words().length < size() * size() - (hasFree() ? 1 : 0)) {
      $(".bg-prev").innerHTML = `<div class="x-note warn">${T("Add at least {n} different words for a {s}×{s} grid (you have {m}).", { n: size() * size() - (hasFree() ? 1 : 0), s: size(), m: words().length })}</div>` + cardHtml(1);
    } else $(".bg-prev").innerHTML = `<div class="bg-grid">${[1, 2].map(n => cardHtml(n)).join("")}</div>`;
    persist();
  }
  root.querySelectorAll(".bg-view[data-v=cards] input, .bg-view[data-v=cards] select, .bg-view[data-v=cards] textarea").forEach(el => el.addEventListener("input", () => { if (el.matches(".bg-seed,.bg-kind,.bg-words")) { drawn = []; } preview(); }));
  $(".bg-reseed").addEventListener("click", () => { $(".bg-seed").value = newSeed(); drawn = []; preview(); });
  $(".bg-print").addEventListener("click", () => {
    const n = Math.max(1, Math.min(300, +$(".bg-n").value || 1)), pp = +$(".bg-pp").value, pages = [];
    for (let i = 1; i <= n; i += pp) pages.push(`<div class="pr-page bg-pp${pp}">${[...Array(Math.min(pp, n - i + 1))].map((_, k) => cardHtml(i + k)).join("")}</div>`);
    const el = document.createElement("div"); el.className = "pr-root"; el.innerHTML = pages.join("");
    document.body.appendChild(el); document.body.classList.add("pr-printing");
    const done = () => { el.remove(); document.body.classList.remove("pr-printing"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done); setTimeout(() => window.print(), 150);
  });
  // ---- caller ----
  function pool() { const k = $(".bg-kind").value; return k === "75" ? [...Array(75)].map((_, i) => String(i + 1)) : k === "90" ? [...Array(90)].map((_, i) => String(i + 1)) : words(); }
  const letter = v => $(".bg-kind").value === "75" ? "BINGO"[Math.floor((+v - 1) / 15)] + " " : "";
  function board() {
    const p = pool(), set = new Set(drawn), last = drawn[drawn.length - 1];
    $(".bg-ball").textContent = last ? letter(last) + last : "–";
    $(".bg-count").textContent = T("{n} of {m} drawn", { n: drawn.length, m: p.length });
    $(".bg-board").innerHTML = `<div class="bg-cells${$(".bg-kind").value === "words" ? " words" : ""}">${p.map(v => `<span class="${set.has(v) ? "on" : ""}${v === last ? " last" : ""}">${esc(v)}</span>`).join("")}</div>`;
    persist();
  }
  function draw() {
    const left = pool().filter(v => !drawn.includes(v)); if (!left.length) { window.Color.toast(T("All numbers are drawn.")); return; }
    const v = left[Math.floor(Math.random() * left.length)]; drawn.push(v); board();
    const b = $(".bg-ball"); b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
    if ($(".bg-speak").checked && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(letter(v) + v); u.lang = document.documentElement.lang === "de" ? "de-DE" : "en-US"; speechSynthesis.speak(u); }
  }
  function lines(g, hit) {
    const k = $(".bg-kind").value, H = (y, x) => hit(g[y][x]);
    if (k === "90") return g.map((row, y) => row.every((v, x) => v === "" || H(y, x)) ? 1 : 0).reduce((a, b) => a + b, 0);
    const S = g.length; let n = 0;
    for (let i = 0; i < S; i++) { if (g[i].every((_, x) => H(i, x))) n++; if (g.every((_, y) => H(y, i))) n++; }
    if (g.every((_, i) => H(i, i))) n++; if (g.every((_, i) => H(i, S - 1 - i))) n++;
    return n;
  }
  $(".bg-check").addEventListener("click", () => {
    const n = +$(".bg-chk").value; if (!n) return;
    const set = new Set(drawn), g = card(n), hit = v => v === null || v === "" || set.has(String(v)), L = lines(g, v => v === null || (v !== "" && set.has(String(v))));
    const full = g.flat().every(hit), k = $(".bg-kind").value;
    const msg = k === "90" ? (L === 3 ? T("Full house! 🎉") : L ? T("{n} complete rows", { n: L }) : T("No complete row yet.")) : full ? T("Full card! 🎉") : L ? T("BINGO! {n} complete lines 🎉", { n: L }) : T("No bingo yet.");
    $(".bg-res").innerHTML = `<div class="x-note ${L ? "" : "warn"}"><b>${msg}</b></div>${cardHtml(n, set)}`;
  });
  $(".bg-draw").addEventListener("click", draw);
  $(".bg-undo").addEventListener("click", () => { drawn.pop(); board(); });
  $(".bg-restart").addEventListener("click", () => { if (!drawn.length || confirm(T("Start a new round? The drawn numbers are cleared."))) { drawn = []; board(); $(".bg-res").innerHTML = ""; } });
  document.addEventListener("keydown", e => { if (e.code === "Space" && !$(".bg-view[data-v=call]").hidden && !e.target.matches("input,textarea,select,button")) { e.preventDefault(); draw(); } });
  $(".bg-tabs").addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (!b) return; root.querySelectorAll(".bg-tabs .tab-btn").forEach(x => x.classList.toggle("active", x === b)); root.querySelectorAll(".bg-view").forEach(v => { v.hidden = v.dataset.v !== b.dataset.v; }); if (b.dataset.v === "call") board(); });
  preview();
})();
