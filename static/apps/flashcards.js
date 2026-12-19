// Flashcards: decks with a Leitner box (5 levels), CSV import, saved in the browser.
(() => {
  const { T, esc, save } = window.LWX;
  const root = document.getElementById("app-root");
  const DAYS = [0, 1, 3, 7, 16];  // review interval per box
  let decks = JSON.parse(localStorage.getItem("lw-flash") || "null") || [{ name: T("Example: German–English"), cards: [["der Hund", "the dog"], ["die Katze", "the cat"], ["das Haus", "the house"], ["lernen", "to learn"], ["schnell", "fast"]].map(([f, b]) => ({ f, b, box: 0, due: 0 })) }];
  let di = 0, queue = [], card = null, flipped = false, reverse = false;
  const persist = () => localStorage.setItem("lw-flash", JSON.stringify(decks));
  root.innerHTML = `<div class="x-side"><div class="card-panel x-stack"><div class="x-row"><button type="button" class="btn primary small fc-new">+ ${T("New deck")}</button></div><div class="fc-decks"></div></div>
    <div class="x-stack"><div class="card-panel x-stack fc-learn"></div><div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1;margin:0">${T("Cards")}</h3>
      <button type="button" class="btn ghost small fc-import">${T("Import CSV")}</button><input type="file" class="fc-file" accept=".csv,.txt,.tsv" hidden><button type="button" class="btn ghost small fc-export">${T("Export CSV")}</button></div>
      <div class="x-row"><input type="text" class="fc-f" placeholder="${T("Front")}"><input type="text" class="fc-b" placeholder="${T("Back")}"><button type="button" class="btn ghost fc-add">${T("Add")}</button></div>
      <div class="x-scroll fc-cards"></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  const now = () => Date.now();
  function deckList() {
    $(".fc-decks").innerHTML = decks.map((d, i) => { const due = d.cards.filter(c => c.due <= now()).length; return `<button type="button" class="vc-item ${i === di ? "active" : ""}" data-d="${i}"><span class="vc-av">${d.cards.length}</span><span><b>${esc(d.name)}</b><small>${T("{n} due", { n: due })}</small></span></button>`; }).join("");
  }
  function start() {
    const d = decks[di];
    queue = d.cards.filter(c => c.due <= now()).sort(() => Math.random() - 0.5);
    next();
  }
  function next() {
    card = queue.shift() || null; flipped = false;
    const d = decks[di], boxes = DAYS.map((_, b) => d.cards.filter(c => c.box === b).length);
    $(".fc-learn").innerHTML = `<div class="x-row"><b style="flex:1;font-size:18px">${esc(d.name)}</b><label class="check"><input type="checkbox" class="fc-rev" ${reverse ? "checked" : ""}> ${T("Back to front")}</label>
        <button type="button" class="x-icon-btn fc-rename">${T("Rename")}</button><button type="button" class="x-icon-btn danger fc-deldeck">${T("Delete deck")}</button></div>
      <div class="fc-boxes">${boxes.map((n, b) => `<div><b>${n}</b><span>${T("Box {n}", { n: b + 1 })}</span></div>`).join("")}</div>
      ${card ? `<button type="button" class="fc-card"><span class="fc-side">${esc(reverse ? card.b : card.f)}</span><span class="fc-back" hidden>${esc(reverse ? card.f : card.b)}</span><small class="x-faint">${T("Click or press space to turn")}</small></button>
        <div class="x-row fc-answer" hidden><button type="button" class="btn ghost fc-no">✗ ${T("Didn't know")} (1)</button><button type="button" class="btn primary fc-yes">✓ ${T("Knew it")} (2)</button><span class="x-faint">${T("{n} left", { n: queue.length })}</span></div>`
      : `<div class="x-empty">${d.cards.length ? T("All done for now! Come back later, or practice everything.") : T("Add some cards below.")}<br><br>${d.cards.length ? `<button type="button" class="btn ghost fc-all">${T("Practice all cards")}</button>` : ""}</div>`}`;
  }
  function flip() { if (!card || flipped) return; flipped = true; $(".fc-back").hidden = false; $(".fc-answer").hidden = false; $(".fc-card").classList.add("open"); }
  function answer(ok) {
    if (!card || !flipped) return;
    card.box = ok ? Math.min(card.box + 1, DAYS.length - 1) : 0;
    card.due = now() + DAYS[card.box] * 86400000;
    if (!ok) queue.push(card);
    persist(); deckList(); next();
  }
  function cards() {
    $(".fc-cards").innerHTML = `<table class="x-table">${decks[di].cards.map((c, i) => `<tr><td>${esc(c.f)}</td><td>${esc(c.b)}</td><td class="x-faint">${T("Box {n}", { n: c.box + 1 })}</td><td><button class="x-icon-btn danger" data-rm="${i}">✕</button></td></tr>`).join("")}</table>`;
  }
  const all = () => { deckList(); start(); cards(); };
  root.addEventListener("click", e => {
    const t = e.target, dd = t.closest("[data-d]");
    if (dd) { di = +dd.dataset.d; all(); }
    if (t.closest(".fc-card")) flip();
    if (t.closest(".fc-yes")) answer(true); if (t.closest(".fc-no")) answer(false);
    if (t.closest(".fc-all")) { queue = [...decks[di].cards].sort(() => Math.random() - 0.5); next(); }
    if (t.dataset.rm) { decks[di].cards.splice(+t.dataset.rm, 1); persist(); all(); }
    if (t.closest(".fc-rename")) { const n = prompt(T("Name of the deck"), decks[di].name); if (n) { decks[di].name = n; persist(); all(); } }
    if (t.closest(".fc-deldeck") && confirm(T("Delete this deck and all its cards?"))) { decks.splice(di, 1); if (!decks.length) decks.push({ name: T("My deck"), cards: [] }); di = 0; persist(); all(); }
  });
  root.addEventListener("change", e => { if (e.target.classList.contains("fc-rev")) { reverse = e.target.checked; next(); } });
  addEventListener("keydown", e => { if (/input|textarea|select/i.test(e.target.tagName)) return; if (e.key === " ") { e.preventDefault(); flip(); } if (e.key === "1") answer(false); if (e.key === "2") answer(true); });
  $(".fc-new").addEventListener("click", () => { const n = prompt(T("Name of the deck"), T("My deck")); if (!n) return; decks.push({ name: n, cards: [] }); di = decks.length - 1; persist(); all(); });
  const addCard = () => { const f = $(".fc-f").value.trim(), b = $(".fc-b").value.trim(); if (!f || !b) return; decks[di].cards.push({ f, b, box: 0, due: 0 }); $(".fc-f").value = $(".fc-b").value = ""; $(".fc-f").focus(); persist(); all(); };
  $(".fc-add").addEventListener("click", addCard);
  $(".fc-b").addEventListener("keydown", e => { if (e.key === "Enter") addCard(); });
  $(".fc-import").addEventListener("click", () => $(".fc-file").click());
  $(".fc-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    const text = (await f.text()).replace(/^\uFEFF/, ""), sep = text.includes("\t") ? "\t" : (text.split(";").length > text.split(",").length ? ";" : ",");
    const rows = text.split(/\r?\n/).map(l => l.split(sep).map(x => x.trim().replace(/^"|"$/g, "").replace(/""/g, '"'))).filter(r => r.length >= 2 && r[0] && r[1]);
    rows.forEach(r => decks[di].cards.push({ f: r[0], b: r[1], box: 0, due: 0 }));
    persist(); all(); window.Color.toast(T("{n} cards imported.", { n: rows.length }));
  });
  $(".fc-export").addEventListener("click", () => save(`${decks[di].name.replace(/[^\w-]+/g, "_")}.csv`, new Blob(["\ufeff" + decks[di].cards.map(c => [c.f, c.b].map(x => `"${x.replace(/"/g, '""')}"`).join(";")).join("\r\n")], { type: "text/csv" })));
  all();
})();
