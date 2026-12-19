// Notes: a scratchpad with several notes, search, pin, export. Stored in this browser only.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  root.innerHTML = `
    <div class="nt">
      <aside class="card-panel nt-side">
        <div class="nt-top"><input type="search" class="cp-input nt-q" placeholder="${T("Search notes…")}"><button type="button" class="btn small primary nt-new">+ ${T("New")}</button></div>
        <ul class="nt-list"></ul>
        <div class="ik-chips"><button type="button" class="btn small ghost nt-exp">${T("Export all")}</button><button type="button" class="btn small ghost nt-imp">${T("Import")}</button>
          <input type="file" hidden accept=".json,.txt,.md" class="nt-file"></div>
      </aside>
      <section class="card-panel nt-ed">
        <input type="text" class="nt-title" placeholder="${T("Title")}">
        <textarea class="nt-body" placeholder="${T("Start typing…")}"></textarea>
        <div class="nt-foot"><span class="nt-info"></span><span class="md-sp"></span>
          <button type="button" class="btn small ghost nt-pin"></button><button type="button" class="btn small ghost nt-copy">${T("Copy")}</button>
          <button type="button" class="btn small ghost nt-dl">${T("Download .txt")}</button><button type="button" class="btn small ghost nt-del">${T("Delete")}</button></div>
      </section>
    </div>
    <p class="hint-line">${T("Notes are saved automatically in this browser. They are not sent to the server.")}</p>`;
  const $ = s => root.querySelector(s);
  let notes = JSON.parse(localStorage.getItem("lw-notes") || "[]"), cur = null, saveT;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => localStorage.setItem("lw-notes", JSON.stringify(notes)), 250); };
  const title = n => n.title || (n.body.trim().split("\n")[0] || T("Untitled")).slice(0, 60);
  function add(body = "", ttl = "") { const n = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: ttl, body, pin: false, t: Date.now() }; notes.unshift(n); open(n.id); save(); $(".nt-body").focus(); }
  function list() {
    const q = $(".nt-q").value.toLowerCase();
    const shown = notes.filter(n => !q || (n.title + " " + n.body).toLowerCase().includes(q)).sort((a, b) => (b.pin - a.pin) || (b.t - a.t));
    $(".nt-list").innerHTML = shown.map(n => `<li class="${n.id === cur ? "on" : ""}" data-id="${n.id}"><b>${n.pin ? "📌 " : ""}${K.esc(title(n))}</b>
      <small>${new Date(n.t).toLocaleString(lang, { dateStyle: "short", timeStyle: "short" })} · ${K.esc(n.body.replace(/\s+/g, " ").slice(0, 60))}</small></li>`).join("") || `<li class="nt-none">${T("No notes yet.")}</li>`;
    root.querySelectorAll(".nt-list li[data-id]").forEach(li => li.addEventListener("click", () => open(li.dataset.id)));
  }
  function open(id) {
    cur = id; const n = notes.find(x => x.id === id);
    $(".nt-ed").hidden = !n;
    if (n) { $(".nt-title").value = n.title; $(".nt-body").value = n.body; info(n); $(".nt-pin").textContent = n.pin ? T("Unpin") : T("Pin"); }
    list();
  }
  function info(n) { const w = (n.body.match(/\S+/g) || []).length; $(".nt-info").textContent = `${w} ${T("Words")} · ${n.body.length} ${T("characters")}`; }
  const curNote = () => notes.find(x => x.id === cur);
  $(".nt-body").addEventListener("input", () => { const n = curNote(); if (!n) return; n.body = $(".nt-body").value; n.t = Date.now(); info(n); save(); list(); });
  $(".nt-title").addEventListener("input", () => { const n = curNote(); if (!n) return; n.title = $(".nt-title").value; n.t = Date.now(); save(); list(); });
  $(".nt-new").addEventListener("click", () => add());
  $(".nt-q").addEventListener("input", list);
  $(".nt-pin").addEventListener("click", () => { const n = curNote(); n.pin = !n.pin; save(); open(n.id); });
  $(".nt-copy").addEventListener("click", e => window.Color.copy($(".nt-body").value, e.target));
  $(".nt-dl").addEventListener("click", () => { const n = curNote(); window.Color.download((title(n).replace(/[\\/:*?"<>|]+/g, "_") || "note") + ".txt", n.body); });
  $(".nt-del").addEventListener("click", () => {
    if (!confirm(T("Delete this note?"))) return;
    notes = notes.filter(x => x.id !== cur); save(); open(notes[0] ? notes[0].id : null);
  });
  $(".nt-exp").addEventListener("click", () => window.Color.download("notes.json", JSON.stringify(notes, null, 1), "application/json"));
  $(".nt-imp").addEventListener("click", () => $(".nt-file").click());
  $(".nt-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    const txt = await f.text();
    try { const arr = JSON.parse(txt); if (!Array.isArray(arr)) throw 0; const ids = new Set(notes.map(n => n.id)); arr.filter(n => n && n.id && !ids.has(n.id)).forEach(n => notes.push({ title: "", body: "", pin: false, t: Date.now(), ...n })); save(); list(); }
    catch (_) { add(txt, f.name.replace(/\.\w+$/, "")); }
    e.target.value = "";
  });
  if (!notes.length) add(T("Welcome! Write anything here. Notes are saved in this browser automatically."), T("My first note"));
  else open(notes.slice().sort((a, b) => (b.pin - a.pin) || (b.t - a.t))[0].id);
})();
