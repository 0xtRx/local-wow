// QR treasure hunt: plan stations with hints, print QR cards, follow the teams on a live leaderboard.
(() => {
  const { T, esc, get, post, dur } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="qh-list x-stack"></div><div class="qh-ed x-stack" hidden></div></div>`;
  const $ = s => root.querySelector(s);
  let hunts = [], cur = null, boardT = 0;
  const huntUrl = (h, s) => `${location.origin}/h/${h.id}${s ? "/" + s.token : ""}`;
  async function qrSvg(data) { const r = await fetch("/api/qr", { method: "POST", body: new URLSearchParams({ data, kind: "svg", border: "1", ecc: "q" }) }); return r.ok ? r.text() : ""; }

  async function list() {
    clearInterval(boardT);
    hunts = (await get("/api/x/qr-hunt/list")).hunts;
    $(".qh-ed").hidden = true; $(".qh-list").hidden = false;
    $(".qh-list").innerHTML = `<div class="x-row"><button type="button" class="btn primary qh-new">＋ ${T("New treasure hunt")}</button><button type="button" class="btn ghost qh-demo">${T("Example for a kids' party")}</button></div>
      ${hunts.length ? `<div class="wb-grid">${hunts.map(h => `<div class="wb-card"><b>${esc(h.title)}</b><span class="x-faint">${T("{n} stations", { n: h.stations.length })} · ${T("{n} teams", { n: Object.keys(h.teams || {}).length })}</span>
        <div class="x-row"><button type="button" class="btn small primary" data-open="${h.id}">${T("Open")}</button></div></div>`).join("")}</div>`
        : `<div class="card-panel x-empty">${T("Write the stations, print the QR cards, hide them, and let the teams scan them with their phones.")}</div>`}`;
  }
  root.addEventListener("click", e => {
    const o = e.target.closest("[data-open]"); if (o) edit(hunts.find(h => h.id === o.dataset.open));
    if (e.target.closest(".qh-new")) edit({ title: T("Treasure hunt"), intro: "", finish: "", order: "fixed", stations: [{ name: T("Station {n}", { n: 1 }), hint: "" }] });
    if (e.target.closest(".qh-demo")) edit({ title: T("Pirate treasure hunt"), order: "fixed", intro: T("Ahoy pirates! Find all hidden QR codes. The first hint: the captain keeps his boots there."),
      finish: T("You found the treasure! Look under the big plant in the living room."), stations: [
        { name: T("Shoe rack"), hint: T("The captain keeps his boots there."), message: T("Well done!") },
        { name: T("Fridge"), hint: T("Where the cold food sleeps."), question: T("How many legs does a spider have?"), answer: "8" },
        { name: T("Bathtub"), hint: T("Where the rubber duck swims.") },
        { name: T("Bookshelf"), hint: T("Lots of stories stand here in a row."), question: T("What color do you get when you mix blue and yellow?"), answer: T("green") }] });
  });
  function stationRow(s, i, n) {
    return `<div class="card-panel x-stack qh-st" data-i="${i}"><div class="x-row"><b class="qh-num">${i + 1}</b><input type="text" data-f="name" value="${esc(s.name || "")}" placeholder="${T("Name, e.g. Garden shed")}" style="flex:1">
      <button type="button" class="x-icon-btn" data-up ${i ? "" : "disabled"}>↑</button><button type="button" class="x-icon-btn" data-down ${i < n - 1 ? "" : "disabled"}>↓</button><button type="button" class="x-icon-btn" data-rm title="${T("Remove")}">✕</button></div>
      <label>${T("Hint to find this station (players see it before)")} <textarea data-f="hint" rows="2">${esc(s.hint || "")}</textarea></label>
      <div class="x-fields"><label>${T("Question (optional)")} <input type="text" data-f="question" value="${esc(s.question || "")}"></label><label>${T("Answer")} <input type="text" data-f="answer" value="${esc(s.answer || "")}"></label></div>
      <label>${T("Message when found (optional)")} <input type="text" data-f="message" value="${esc(s.message || "")}"></label></div>`;
  }
  function read() {
    cur.title = $(".qh-title").value; cur.intro = $(".qh-intro").value; cur.finish = $(".qh-finish").value; cur.order = $(".qh-order").value;
    root.querySelectorAll(".qh-st").forEach(el => { const s = cur.stations[+el.dataset.i]; el.querySelectorAll("[data-f]").forEach(f => { s[f.dataset.f] = f.value; }); });
  }
  function edit(h) {
    cur = JSON.parse(JSON.stringify(h)); clearInterval(boardT);
    $(".qh-list").hidden = true; $(".qh-ed").hidden = false;
    $(".qh-ed").innerHTML = `<div class="x-row"><button type="button" class="btn ghost small qh-back">‹ ${T("All hunts")}</button><span style="flex:1"></span>
        <button type="button" class="btn primary qh-save">💾 ${T("Save")}</button>${cur.id ? `<button type="button" class="btn ghost qh-print">🖨 ${T("Print QR cards")}</button><button type="button" class="btn ghost qh-reset">${T("Reset teams")}</button><button type="button" class="btn ghost qh-del">${T("Delete")}</button>` : ""}</div>
      <p class="sn-err qh-err"></p>
      <div class="lp-main"><div class="x-stack">
        <div class="card-panel x-stack"><label>${T("Title")} <input type="text" class="qh-title" value="${esc(cur.title)}"></label>
          <label>${T("Welcome text (shown at the start)")} <textarea class="qh-intro" rows="3">${esc(cur.intro || "")}</textarea></label>
          <label>${T("Text at the finish")} <textarea class="qh-finish" rows="2">${esc(cur.finish || "")}</textarea></label>
          <label>${T("Order")} <select class="qh-order"><option value="fixed"${cur.order === "fixed" ? " selected" : ""}>${T("Fixed: each station gives the hint for the next one")}</option><option value="free"${cur.order === "free" ? " selected" : ""}>${T("Free: find all stations in any order")}</option></select></label></div>
        <div class="qh-sts x-stack">${cur.stations.map((s, i) => stationRow(s, i, cur.stations.length)).join("")}</div>
        <button type="button" class="btn ghost qh-add">＋ ${T("Add station")}</button></div>
      <div class="card-panel x-stack lp-side">${cur.id ? `<h3>${T("Start")}</h3><div class="qh-startqr"></div><a class="x-mono qh-url" href="${huntUrl(cur)}" target="_blank">${esc(huntUrl(cur))}</a>
        <p class="x-faint">${T("Teams scan this first and enter their name. Phones must be in the same network as LocalWOW.")}</p>
        <h3>${T("Leaderboard")}</h3><div class="qh-board"></div>` : `<p class="x-faint">${T("Save the hunt to get the QR codes.")}</p>`}</div></div>`;
    if (cur.id) { qrSvg(huntUrl(cur)).then(s => { const el = $(".qh-startqr"); if (el) el.innerHTML = s; }); board(); boardT = setInterval(board, 5000); }
  }
  async function board() {
    if (!cur || !cur.id || !$(".qh-board")) { clearInterval(boardT); return; }
    try {
      const j = await get(`/api/x/qr-hunt/${cur.id}/board`);
      $(".qh-board").innerHTML = j.teams.length ? `<table class="x-table">${j.teams.map((t, i) => `<tr><td>${["🥇", "🥈", "🥉"][i] || i + 1}</td><td><b>${esc(t.name)}</b></td><td>${t.count}/${j.total}</td><td class="x-faint">${t.finished ? "🏁 " : ""}${dur(t.time)}</td></tr>`).join("")}</table>`
        : `<p class="x-faint">${T("No team has started yet.")}</p>`;
    } catch { /* ignore */ }
  }
  $(".qh-ed").addEventListener("click", async e => {
    const st = e.target.closest(".qh-st");
    if (st) {
      const i = +st.dataset.i;
      if (e.target.closest("[data-rm]") && cur.stations.length > 1) { read(); cur.stations.splice(i, 1); edit(cur); }
      if (e.target.closest("[data-up]")) { read(); [cur.stations[i - 1], cur.stations[i]] = [cur.stations[i], cur.stations[i - 1]]; edit(cur); }
      if (e.target.closest("[data-down]")) { read(); [cur.stations[i + 1], cur.stations[i]] = [cur.stations[i], cur.stations[i + 1]]; edit(cur); }
      return;
    }
    if (e.target.closest(".qh-add")) { read(); cur.stations.push({ name: T("Station {n}", { n: cur.stations.length + 1 }), hint: "" }); edit(cur); }
    if (e.target.closest(".qh-back")) list();
    if (e.target.closest(".qh-save")) { read(); try { cur = (await post("/api/x/qr-hunt/save", { hunt: JSON.stringify(cur) })).hunt; edit(cur); window.Color.toast(T("Saved")); } catch (x) { $(".qh-err").textContent = x.message; } }
    if (e.target.closest(".qh-del") && confirm(T("Delete this hunt?"))) { await post("/api/x/qr-hunt/delete", { id: cur.id }); list(); }
    if (e.target.closest(".qh-reset") && confirm(T("Remove all teams and their progress?"))) { await post("/api/x/qr-hunt/reset", { id: cur.id }); board(); }
    if (e.target.closest(".qh-print")) printCards();
  });
  async function printCards() {
    const h = cur, start = await qrSvg(huntUrl(h));
    const cards = await Promise.all(h.stations.map(async (s, i) => `<div class="qh-card"><div class="qh-cq">${await qrSvg(huntUrl(h, s))}</div><div class="qh-cn">${i + 1}</div><div class="qh-ct">${esc(h.title)}</div></div>`));
    const pages = [`<div class="pr-page qh-poster"><h1>${esc(h.title)}</h1><div class="qh-pq">${start}</div><p>${esc(h.intro || T("Scan to start!"))}</p></div>`];
    for (let i = 0; i < cards.length; i += 6) pages.push(`<div class="pr-page qh-cards">${cards.slice(i, i + 6).join("")}</div>`);
    const el = document.createElement("div"); el.className = "pr-root"; el.innerHTML = pages.join("");
    document.body.appendChild(el); document.body.classList.add("pr-printing");
    const done = () => { el.remove(); document.body.classList.remove("pr-printing"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done); setTimeout(() => window.print(), 150);
  }
  list();
})();
