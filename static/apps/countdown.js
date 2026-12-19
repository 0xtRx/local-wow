// Countdown pages: create, preview and share public countdown links.
(() => {
  const { T, esc, get, post } = window.LWX;
  const root = document.getElementById("app-root");
  const THEMES = { night: T("Night"), party: T("Party"), ocean: T("Ocean"), forest: T("Forest"), sunset: T("Sunset"), mono: T("Light") };
  let list = [], cur = null;
  const blank = () => { const d = new Date(Date.now() + 7 * 864e5); d.setHours(18, 0, 0, 0); return { title: T("Holiday!"), when: local(d), emoji: "🎉", subtitle: "", done: "", theme: "night", units: "days" }; };
  function local(d) { const p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }
  root.innerHTML = `<div class="x-side"><div class="card-panel x-stack"><button type="button" class="btn primary small cd-new">+ ${T("New countdown")}</button><div class="cd-list"></div></div><div class="x-stack cd-edit"></div></div>`;
  const $ = s => root.querySelector(s);
  async function load(id) { list = (await get("/api/x/countdown/list")).items; if (id) cur = { ...list.find(c => c.id === id) }; if (!cur) cur = list[0] ? { ...list[0] } : blank(); side(); edit(); }
  function side() { $(".cd-list").innerHTML = list.map(c => `<button type="button" class="vc-item ${cur && c.id === cur.id ? "active" : ""}" data-id="${c.id}"><span class="vc-av">${esc(c.emoji || "⏳")}</span><span><b>${esc(c.title)}</b><small>${new Date(c.when).toLocaleDateString()}</small></span></button>`).join(""); }
  function edit() {
    const c = cur, url = c.id ? `${location.origin}/c/${c.id}` : "";
    $(".cd-edit").innerHTML = `<div class="card-panel x-stack"><div class="x-fields">
        <label>${T("Title")}<input type="text" data-k="title" value="${esc(c.title)}"></label><label>${T("Emoji")}<input type="text" data-k="emoji" value="${esc(c.emoji)}" maxlength="8"></label>
        <label>${T("Date and time")}<input type="datetime-local" data-k="when" value="${esc(/[Z+]|-\d\d:\d\d$/.test(c.when) ? local(new Date(c.when)) : c.when.slice(0, 16))}"></label><label>${T("Look")}<select data-k="theme">${Object.entries(THEMES).map(([k, l]) => `<option value="${k}" ${c.theme === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="wide">${T("Line below the title (optional)")}<input type="text" data-k="subtitle" value="${esc(c.subtitle)}"></label>
        <label class="wide">${T("Text when the time is up")}<input type="text" data-k="done" value="${esc(c.done)}" placeholder="${T("It's here!")}"></label>
        <label class="check"><input type="checkbox" data-k="units" ${c.units === "weeks" ? "checked" : ""}> ${T("Show weeks too")}</label></div>
      <div class="x-row"><button type="button" class="btn primary cd-save">${c.id ? T("Save") : T("Create page")}</button>${c.id ? `<button type="button" class="btn ghost cd-del">${T("Delete")}</button>` : ""}</div>
      ${url ? `<div class="x-row"><code class="mk-base">${esc(url)}</code><button type="button" class="btn ghost small" data-copy="${esc(url)}">${T("Copy")}</button><a class="btn ghost small" href="${esc(url)}" target="_blank">${T("Open")} ↗</a></div><div class="x-row"><div class="cd-qr"></div><p class="x-faint">${T("Anyone with the link can see the page, without signing in. Open it on a TV or tablet and press Full screen.")}</p></div>` : ""}</div>
      <div class="card-panel cd-prev">${url ? `<iframe src="${esc(url)}" title="preview"></iframe>` : `<div class="x-empty">${T("Create the page to see the preview.")}</div>`}</div>`;
    if (url) { const fd = new FormData(); fd.append("data", url); fd.append("kind", "svg"); fd.append("scale", "4"); fd.append("border", "1"); fetch("/api/qr", { method: "POST", body: fd }).then(r => r.ok ? r.text() : "").then(s => { const q = $(".cd-qr"); if (q) q.innerHTML = s; }); }
  }
  root.addEventListener("input", e => { const k = e.target.dataset.k; if (k) cur[k] = k === "units" ? (e.target.checked ? "weeks" : "days") : e.target.value; });
  root.addEventListener("click", async e => {
    const t = e.target, it = t.closest("[data-id]");
    if (it) { cur = { ...list.find(c => c.id === it.dataset.id) }; side(); edit(); }
    if (t.closest(".cd-new")) { cur = blank(); side(); edit(); }
    const cp = t.closest("[data-copy]"); if (cp) window.Color.copy(cp.dataset.copy);
    if (t.closest(".cd-save")) { try { const j = await post("/api/x/countdown/save", { item: JSON.stringify({ ...cur, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, when: new Date(/[Z+]|-\d\d:\d\d$/.test(cur.when) ? cur.when : cur.when).toISOString().replace("Z", "+00:00") }) }); load(j.item.id); window.Color.toast(T("Saved.")); } catch (err) { window.Color.toast(err.message); } }
    if (t.closest(".cd-del") && confirm(T("Delete this countdown page?"))) { await post("/api/x/countdown/delete", { id: cur.id }); cur = null; load(); }
  });
  load().catch(e => { $(".cd-edit").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
