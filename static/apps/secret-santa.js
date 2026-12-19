// Secret Santa: names, couples to keep apart, then one private link per person.
(() => {
  const { T, esc, get, post, when } = window.LWX;
  const root = document.getElementById("app-root");
  let draws = [], ex = [];
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack"><h3 style="margin:0">${T("New draw")}</h3><div class="x-fields">
      <label class="wide">${T("Title")}<input type="text" class="ss-title" value="${T("Secret Santa")} ${new Date().getFullYear()}"></label>
      <label class="wide">${T("Names, one per line")}<textarea class="ss-names" rows="7" placeholder="Anna\nBen\nCara\nDavid"></textarea></label>
      <label>${T("Budget (optional)")}<input type="text" class="ss-budget" placeholder="25 €"></label><label>${T("Date (optional)")}<input type="text" class="ss-date" placeholder="24.12."></label>
      <label class="wide">${T("Note for everyone (optional)")}<input type="text" class="ss-note"></label></div>
      <h4 style="margin:0">${T("Keep apart (e.g. couples)")}</h4><div class="ss-ex"></div><div class="x-row"><select class="ss-a"></select><span>↔</span><select class="ss-b"></select><button type="button" class="btn ghost small ss-addex">+ ${T("Add")}</button></div>
      <button type="button" class="btn primary ss-go">🎁 ${T("Draw names")}</button>
      <p class="x-faint" style="margin:0">${T("Everyone gets a private link. Nobody draws themselves, and you as the organizer can't see who drew whom.")}</p></div>
    <div class="x-stack ss-list"></div></div>`;
  const $ = s => root.querySelector(s);
  const names = () => $(".ss-names").value.split("\n").map(s => s.trim()).filter(Boolean);
  function exUI() {
    const n = names(), opts = n.map(x => `<option>${esc(x)}</option>`).join("");
    $(".ss-a").innerHTML = opts; $(".ss-b").innerHTML = opts; if (n[1]) $(".ss-b").value = n[1];
    ex = ex.filter(([a, b]) => n.includes(a) && n.includes(b));
    $(".ss-ex").innerHTML = ex.map(([a, b], i) => `<span class="x-badge">${esc(a)} ↔ ${esc(b)} <button type="button" class="x-icon-btn" data-rmex="${i}">✕</button></span>`).join(" ");
  }
  async function load() {
    draws = (await get("/api/x/secret-santa/list")).draws;
    $(".ss-list").innerHTML = draws.slice().reverse().map(d => `<div class="card-panel x-stack"><div class="x-row"><b style="flex:1">🎁 ${esc(d.title)}</b><span class="x-faint">${when(d.created)}</span><button type="button" class="x-icon-btn danger" data-del="${d.id}">✕</button></div>
      <p class="x-faint" style="margin:0">${T("Send each person their own link (e.g. by chat). ✓ means they have opened it.")}</p>
      <table class="x-table">${d.participants.map(p => { const u = `${location.origin}/s/${p.token}`; return `<tr><td><b>${esc(p.name)}</b></td><td>${p.seen ? `<span class="x-badge ok">✓ ${T("opened")}</span>` : `<span class="x-badge">${T("not opened yet")}</span>`}${p.wish ? ` <span class="x-badge new">${T("wish added")}</span>` : ""}</td>
        <td style="white-space:nowrap"><button type="button" class="btn ghost small" data-copy="${esc(u)}">${T("Copy link")}</button><a class="btn ghost small" href="mailto:?subject=${encodeURIComponent(d.title)}&body=${encodeURIComponent(T("Hi {x}, here is your secret link: {u}", { x: p.name, u }))}">✉</a></td></tr>`; }).join("")}</table>
      <button type="button" class="btn ghost small" data-copyall="${d.id}">${T("Copy all links as text")}</button></div>`).join("") || `<div class="card-panel x-empty">${T("Your draws will show up here.")}</div>`;
  }
  root.addEventListener("input", e => { if (e.target.classList.contains("ss-names")) exUI(); });
  root.addEventListener("click", async e => {
    const t = e.target;
    if (t.closest(".ss-addex")) { const a = $(".ss-a").value, b = $(".ss-b").value; if (a && b && a !== b) { ex.push([a, b]); exUI(); } }
    if (t.dataset.rmex) { ex.splice(+t.dataset.rmex, 1); exUI(); }
    const cp = t.closest("[data-copy]"); if (cp) window.Color.copy(cp.dataset.copy);
    const ca = t.closest("[data-copyall]"); if (ca) { const d = draws.find(x => x.id === ca.dataset.copyall); window.Color.copy(d.participants.map(p => `${p.name}: ${location.origin}/s/${p.token}`).join("\n")); }
    const dl = t.closest("[data-del]"); if (dl && confirm(T("Delete this draw? The links stop working."))) { await post("/api/x/secret-santa/delete", { id: dl.dataset.del }); load(); }
    if (t.closest(".ss-go")) {
      try { await post("/api/x/secret-santa/create", { draw: JSON.stringify({ title: $(".ss-title").value, names: names(), exclude: ex, budget: $(".ss-budget").value, date: $(".ss-date").value, note: $(".ss-note").value }) }); window.Color.toast(T("Names drawn! Now send everyone their link.")); load(); }
      catch (err) { window.Color.toast(err.message); }
    }
  });
  exUI(); load().catch(e => { $(".ss-list").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
