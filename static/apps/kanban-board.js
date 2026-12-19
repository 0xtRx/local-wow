// Kanban Board: columns with cards, drag and drop, labels, due dates. Several boards, saved in this browser.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const COLORS = ["", "#9bc139", "#1abc9c", "#4c84f0", "#9b8cf2", "#e6b450", "#f2711c", "#e5534b"];
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fresh = name => ({ id: uid(), name, cols: [T("To do"), T("In progress"), T("Done")].map(t => ({ id: uid(), title: t, cards: [] })) });
  let db = JSON.parse(localStorage.getItem("lw-kanban") || "null");
  if (!db || !db.boards || !db.boards.length) {
    const b = fresh(T("My board"));
    b.cols[0].cards.push({ id: uid(), text: T("Drag me to another column"), color: "#4c84f0" }, { id: uid(), text: T("Double-click a card to edit it"), color: "" });
    b.cols[1].cards.push({ id: uid(), text: T("Try LocalWOW's Kanban board"), color: "#9bc139", due: new Date().toISOString().slice(0, 10) });
    db = { cur: b.id, boards: [b] };
  }
  root.innerHTML = `
    <div class="card-panel kb-bar">
      <select class="kb-sel"></select>
      <button type="button" class="btn small ghost kb-newb">+ ${T("Board")}</button><button type="button" class="btn small ghost kb-ren">${T("Rename")}</button>
      <button type="button" class="btn small ghost kb-delb">${T("Delete board")}</button><span class="md-sp"></span>
      <input type="search" class="cp-input kb-q" placeholder="${T("Filter cards…")}">
      <button type="button" class="btn small ghost kb-exp">${T("Export")}</button><button type="button" class="btn small ghost kb-imp">${T("Import")}</button><input type="file" hidden accept=".json" class="kb-file">
    </div>
    <div class="kb-cols"></div>
    <p class="hint-line">${T("Saved automatically in this browser. Export the board to share it or move it to another computer.")}</p>`;
  const $ = s => root.querySelector(s);
  const board = () => db.boards.find(b => b.id === db.cur) || db.boards[0];
  const save = () => localStorage.setItem("lw-kanban", JSON.stringify(db));
  let drag = null;
  function render() {
    const b = board(), q = $(".kb-q").value.toLowerCase(), today = new Date().toISOString().slice(0, 10);
    $(".kb-sel").innerHTML = db.boards.map(x => `<option value="${x.id}"${x.id === b.id ? " selected" : ""}>${K.esc(x.name)}</option>`).join("");
    $(".kb-cols").innerHTML = b.cols.map(c => `
      <section class="kb-col" data-col="${c.id}">
        <header><input class="kb-ct" value="${K.esc(c.title)}"><span class="kb-n">${c.cards.length}</span><button type="button" class="kb-x" data-delcol="${c.id}" title="${T("Delete column")}">✕</button></header>
        <div class="kb-cards">${c.cards.map(k => `
          <article class="kb-card${q && !k.text.toLowerCase().includes(q) ? " dim" : ""}" draggable="true" data-card="${k.id}" style="--lbl:${k.color || "transparent"}">
            <div class="kb-text">${K.esc(k.text).replace(/\n/g, "<br>")}</div>
            ${k.due ? `<span class="kb-due${k.due < today ? " late" : k.due === today ? " today" : ""}">📅 ${new Date(k.due + "T00:00").toLocaleDateString(lang, { day: "numeric", month: "short" })}</span>` : ""}
          </article>`).join("")}</div>
        <button type="button" class="kb-add" data-add="${c.id}">+ ${T("Add a card")}</button>
      </section>`).join("") + `<button type="button" class="kb-addcol">+ ${T("Add column")}</button>`;
    bind();
  }
  function findCard(id) { for (const c of board().cols) { const i = c.cards.findIndex(k => k.id === id); if (i >= 0) return { col: c, i, card: c.cards[i] }; } return null; }
  function bind() {
    root.querySelectorAll(".kb-ct").forEach(inp => inp.addEventListener("change", () => { board().cols.find(c => c.id === inp.closest(".kb-col").dataset.col).title = inp.value; save(); }));
    root.querySelectorAll("[data-delcol]").forEach(b => b.addEventListener("click", () => {
      const c = board().cols.find(x => x.id === b.dataset.delcol);
      if (c.cards.length && !confirm(T("Delete this column and its {n} cards?", { n: c.cards.length }))) return;
      board().cols = board().cols.filter(x => x !== c); save(); render();
    }));
    root.querySelectorAll("[data-add]").forEach(b => b.addEventListener("click", () => {
      const c = board().cols.find(x => x.id === b.dataset.add), k = { id: uid(), text: "", color: "" };
      c.cards.push(k); render(); edit(k.id);
    }));
    $(".kb-addcol").addEventListener("click", () => { board().cols.push({ id: uid(), title: T("New column"), cards: [] }); save(); render(); root.querySelector(".kb-col:last-of-type .kb-ct").select(); });
    root.querySelectorAll(".kb-card").forEach(el => {
      el.addEventListener("dblclick", () => edit(el.dataset.card));
      el.addEventListener("dragstart", e => { drag = el.dataset.card; el.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", drag); });
      el.addEventListener("dragend", () => { drag = null; el.classList.remove("dragging"); root.querySelectorAll(".kb-ph").forEach(p => p.remove()); });
    });
    root.querySelectorAll(".kb-cards").forEach(list => {
      list.addEventListener("dragover", e => {
        if (!drag) return; e.preventDefault();
        let ph = root.querySelector(".kb-ph"); if (!ph) { ph = document.createElement("div"); ph.className = "kb-ph"; }
        const after = [...list.querySelectorAll(".kb-card:not(.dragging)")].find(c => e.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2);
        after ? list.insertBefore(ph, after) : list.appendChild(ph);
      });
      list.addEventListener("drop", e => {
        e.preventDefault(); if (!drag) return;
        const src = findCard(drag), ph = root.querySelector(".kb-ph");
        const dest = board().cols.find(c => c.id === list.closest(".kb-col").dataset.col);
        const idx = ph ? [...list.children].filter(x => x.classList.contains("kb-ph") || !x.classList.contains("dragging")).indexOf(ph) : dest.cards.length;
        src.col.cards.splice(src.i, 1);
        dest.cards.splice(Math.max(0, idx), 0, src.card);
        save(); render();
      });
    });
  }
  function edit(id) {
    const f = findCard(id); if (!f) return;
    const el = root.querySelector(`[data-card="${id}"]`);
    el.draggable = false;
    el.innerHTML = `<textarea class="kb-edit" rows="3">${K.esc(f.card.text)}</textarea>
      <div class="kb-tools"><div class="kb-colors">${COLORS.map(c => `<button type="button" data-c="${c}" class="${(f.card.color || "") === c ? "on" : ""}" style="background:${c || "var(--bg-2)"}" title="${c ? "" : T("No label")}"></button>`).join("")}</div>
      <input type="date" class="kb-date" value="${f.card.due || ""}"><span class="md-sp"></span><button type="button" class="kb-delc">${T("Delete")}</button><button type="button" class="btn small primary kb-ok">${T("Save")}</button></div>`;
    const ta = el.querySelector("textarea"); ta.focus(); ta.select();
    let color = f.card.color || "";
    el.querySelectorAll("[data-c]").forEach(b => b.addEventListener("click", () => { color = b.dataset.c; el.querySelectorAll("[data-c]").forEach(x => x.classList.toggle("on", x === b)); }));
    const commit = () => { f.card.text = ta.value.trim(); f.card.color = color; f.card.due = el.querySelector(".kb-date").value || undefined; if (!f.card.text) f.col.cards.splice(f.col.cards.indexOf(f.card), 1); save(); render(); };
    el.querySelector(".kb-ok").addEventListener("click", commit);
    el.querySelector(".kb-delc").addEventListener("click", () => { f.col.cards.splice(f.col.cards.indexOf(f.card), 1); save(); render(); });
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commit(); } if (e.key === "Escape") { if (!f.card.text) f.col.cards.splice(f.col.cards.indexOf(f.card), 1); render(); } });
  }
  $(".kb-sel").addEventListener("change", () => { db.cur = $(".kb-sel").value; save(); render(); });
  $(".kb-newb").addEventListener("click", () => { const n = prompt(T("Name of the new board"), T("New board")); if (!n) return; const b = fresh(n); db.boards.push(b); db.cur = b.id; save(); render(); });
  $(".kb-ren").addEventListener("click", () => { const n = prompt(T("New name"), board().name); if (n) { board().name = n; save(); render(); } });
  $(".kb-delb").addEventListener("click", () => {
    if (!confirm(T("Delete the board “{x}”?", { x: board().name }))) return;
    db.boards = db.boards.filter(b => b !== board()); if (!db.boards.length) db.boards.push(fresh(T("My board"))); db.cur = db.boards[0].id; save(); render();
  });
  $(".kb-q").addEventListener("input", render);
  $(".kb-exp").addEventListener("click", () => window.Color.download(`${board().name.replace(/[\\/:*?"<>|]+/g, "_")}.kanban.json`, JSON.stringify(board(), null, 1), "application/json"));
  $(".kb-imp").addEventListener("click", () => $(".kb-file").click());
  $(".kb-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const b = JSON.parse(await f.text()); if (!Array.isArray(b.cols)) throw 0; b.id = uid(); b.name = b.name || f.name; db.boards.push(b); db.cur = b.id; save(); render(); }
    catch (_) { window.Color.toast(T("This is not a Kanban board file.")); }
    e.target.value = "";
  });
  render();
})();
