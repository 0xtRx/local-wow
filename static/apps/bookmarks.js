// Bookmark manager: stored on the server per person, with tags, folders, search, dead-link check and HTML import/export.
(() => {
  const { T, esc, get, post, poll, ago } = window.LWX;
  const root = document.getElementById("app-root");
  let items = [], q = "", tag = "", folder = "", view = localStorage.getItem("lw-bm-view") || "cards", saveT;
  root.innerHTML = `<div class="card-panel x-stack"><div class="x-row"><input type="url" class="bm-url" placeholder="${T("Paste a link to save it")}" style="flex:1"><button type="button" class="btn primary bm-add">+ ${T("Save link")}</button></div></div>
    <div class="x-side"><div class="card-panel x-stack bm-nav"></div><div class="x-stack"><div class="x-row"><input type="search" class="bm-q" placeholder="${T("Search titles, links, tags")}" style="flex:1">
      <div class="x-tabs bm-view"><button type="button" data-v="cards">▦</button><button type="button" data-v="list">☰</button></div>
      <button type="button" class="btn ghost small bm-check">${T("Find dead links")}</button><button type="button" class="btn ghost small bm-imp">${T("Import")}</button><input type="file" class="bm-file" accept=".html,.htm" hidden><button type="button" class="btn ghost small bm-exp">${T("Export")}</button></div>
      <div class="bm-grid"></div></div></div>
    <dialog class="bm-dlg"></dialog>`;
  const $ = s => root.querySelector(s);
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => post("/api/x/bookmarks/save", { items: JSON.stringify(items) }).catch(e => window.Color.toast(e.message)), 400); };
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
  function nav() {
    const tags = {}, folders = {}; items.forEach(b => { b.tags.forEach(t => tags[t] = (tags[t] || 0) + 1); if (b.folder) folders[b.folder] = (folders[b.folder] || 0) + 1; });
    $(".bm-nav").innerHTML = `<button type="button" class="rs-feed ${!tag && !folder ? "active" : ""}" data-all><span>🔖</span><span>${T("All")}</span><small>${items.length}</small></button>
      <button type="button" class="rs-feed ${tag === "★" ? "active" : ""}" data-tag="★"><span>📌</span><span>${T("Pinned")}</span><small>${items.filter(b => b.pinned).length}</small></button>
      ${Object.keys(folders).length ? `<h4 style="margin:8px 0 0">${T("Folders")}</h4>` + Object.entries(folders).sort().map(([f, n]) => `<button type="button" class="rs-feed ${folder === f ? "active" : ""}" data-folder="${esc(f)}"><span>📁</span><span>${esc(f)}</span><small>${n}</small></button>`).join("") : ""}
      ${Object.keys(tags).length ? `<h4 style="margin:8px 0 0">${T("Tags")}</h4><div class="bm-tags">` + Object.entries(tags).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<button type="button" class="x-badge ${tag === t ? "new" : ""}" data-tag="${esc(t)}">#${esc(t)} ${n}</button>`).join(" ") + "</div>" : ""}`;
  }
  function grid() {
    const ql = q.toLowerCase();
    const list = items.filter(b => (!tag || (tag === "★" ? b.pinned : b.tags.includes(tag))) && (!folder || b.folder === folder) && (!ql || `${b.title} ${b.url} ${b.description} ${b.tags.join(" ")}`.toLowerCase().includes(ql)))
      .sort((a, b) => (b.pinned - a.pinned) || (b.visits - a.visits) || (b.created - a.created));
    root.querySelectorAll(".bm-view button").forEach(b => b.classList.toggle("active", b.dataset.v === view));
    $(".bm-grid").className = "bm-grid bm-" + view;
    $(".bm-grid").innerHTML = list.map(b => `<div class="bm-card ${b.dead ? "dead" : ""}" data-id="${b.id}"><a href="${esc(b.url)}" target="_blank" rel="noopener" class="bm-link" data-visit="${b.id}">
        <img class="bm-ico" src="${esc(b.icon || (() => { try { return new URL(b.url).origin + "/favicon.ico"; } catch { return ""; } })())}" alt="" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 16%22><text y=%2213%22 font-size=%2213%22>🔗</text></svg>'">
        <span class="bm-t"><b>${b.pinned ? "📌 " : ""}${esc(b.title || host(b.url))}</b><small>${esc(host(b.url))}${b.dead ? ` · <span class="x-bad">${T("dead link")} (${b.dead})</span>` : ""}</small>${view === "cards" && b.description ? `<span class="x-faint">${esc(b.description.slice(0, 120))}</span>` : ""}</span></a>
      <div class="bm-meta">${b.tags.map(t => `<span class="x-badge" data-tag="${esc(t)}">#${esc(t)}</span>`).join(" ")}<span style="flex:1"></span><button type="button" class="x-icon-btn" data-edit="${b.id}">✎</button></div></div>`).join("") || `<div class="card-panel x-empty">${items.length ? T("Nothing found.") : T("No bookmarks yet. Paste a link above.")}</div>`;
  }
  const all = () => { nav(); grid(); };
  function editor(b) {
    const d = $(".bm-dlg");
    d.innerHTML = `<form method="dialog" class="x-stack" style="min-width:min(520px,85vw)"><h3 style="margin:0">${T("Bookmark")}</h3><div class="x-fields">
      <label class="wide">${T("Address")}<input type="url" name="url" value="${esc(b.url)}"></label><label class="wide">${T("Title")}<input type="text" name="title" value="${esc(b.title)}"></label>
      <label class="wide">${T("Description")}<textarea name="description" rows="2">${esc(b.description)}</textarea></label>
      <label>${T("Tags (comma separated)")}<input type="text" name="tags" value="${esc(b.tags.join(", "))}"></label><label>${T("Folder")}<input type="text" name="folder" value="${esc(b.folder)}" list="bm-folders"></label>
      <label class="check"><input type="checkbox" name="pinned" ${b.pinned ? "checked" : ""}> ${T("Pin to the top")}</label></div>
      <datalist id="bm-folders">${[...new Set(items.map(x => x.folder).filter(Boolean))].map(f => `<option value="${esc(f)}">`).join("")}</datalist>
      <div class="x-row"><button value="save" class="btn primary">${T("Save")}</button><button value="cancel" class="btn ghost">${T("Cancel")}</button><span style="flex:1"></span><button value="delete" class="btn ghost x-bad">${T("Delete")}</button></div></form>`;
    d.showModal();
    d.onclose = () => {
      const f = d.querySelector("form");
      if (d.returnValue === "save") { Object.assign(b, { url: f.url.value, title: f.title.value, description: f.description.value, tags: f.tags.value.split(",").map(x => x.trim().replace(/^#/, "")).filter(Boolean), folder: f.folder.value.trim(), pinned: f.pinned.checked }); if (!items.includes(b)) items.unshift(b); save(); all(); }
      if (d.returnValue === "delete") { items = items.filter(x => x !== b); save(); all(); }
    };
  }
  async function add() {
    let url = $(".bm-url").value.trim(); if (!url) return;
    if (!/^https?:\/\//.test(url)) url = "https://" + url;
    if (items.some(b => b.url === url)) { window.Color.toast(T("This link is already saved.")); return; }
    const btn = $(".bm-add"); btn.disabled = true;
    const m = await post("/api/x/bookmarks/meta", { url }).catch(() => ({}));
    btn.disabled = false; $(".bm-url").value = "";
    editor({ id: Math.random().toString(36).slice(2, 12), url: m.url || url, title: m.title || "", description: m.description || "", icon: m.icon || "", tags: [], folder, pinned: false, visits: 0, created: Math.floor(Date.now() / 1000) });
  }
  root.addEventListener("click", async e => {
    const t = e.target;
    if (t.closest("[data-all]")) { tag = ""; folder = ""; all(); }
    const tg = t.closest("[data-tag]"); if (tg) { e.preventDefault(); tag = tag === tg.dataset.tag ? "" : tg.dataset.tag; folder = ""; all(); }
    const fo = t.closest("[data-folder]"); if (fo) { folder = fo.dataset.folder; tag = ""; all(); }
    const ed = t.closest("[data-edit]"); if (ed) editor(items.find(b => b.id === ed.dataset.edit));
    const vi = t.closest("[data-visit]"); if (vi) { const b = items.find(x => x.id === vi.dataset.visit); b.visits++; save(); }
    const v = t.closest("[data-v]"); if (v) { view = v.dataset.v; localStorage.setItem("lw-bm-view", view); grid(); }
    if (t.closest(".bm-add")) add();
    if (t.closest(".bm-imp")) $(".bm-file").click();
    if (t.closest(".bm-exp")) {
      const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n` +
        Object.entries(items.reduce((a, b) => ((a[b.folder] ||= []).push(b), a), {})).map(([f, l]) => (f ? `<DT><H3>${esc(f)}</H3>\n<DL><p>\n` : "") + l.map(b => `<DT><A HREF="${esc(b.url)}" ADD_DATE="${b.created}" TAGS="${esc(b.tags.join(","))}">${esc(b.title || b.url)}</A>\n${b.description ? `<DD>${esc(b.description)}\n` : ""}`).join("") + (f ? "</DL><p>\n" : "")).join("") + "</DL><p>\n";
      window.Color.download("bookmarks.html", html, "text/html");
    }
    if (t.closest(".bm-check")) {
      const b = t.closest(".bm-check"); b.disabled = true;
      try {
        const { job } = await post("/api/x/bookmarks/check", { urls: JSON.stringify(items.map(x => x.url)) });
        const r = await poll(`/api/x/bookmarks/job/${job}`, j => { b.textContent = Math.round((j.progress || 0) * 100) + " %"; });
        let dead = 0; items.forEach(x => { const s = r.status[x.url]; x.dead = s && s < 400 || s === 401 || s === 403 || s === 405 || s === 429 ? null : (s || T("no answer")); if (x.dead) dead++; });
        save(); all(); window.Color.toast(T("{n} dead links found.", { n: dead }));
      } catch (err) { window.Color.toast(err.message); }
      b.disabled = false; b.textContent = T("Find dead links");
    }
  });
  $(".bm-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    const doc = new DOMParser().parseFromString(await f.text(), "text/html"); let n = 0;
    doc.querySelectorAll("a[href]").forEach(a => {
      const url = a.getAttribute("href"); if (!/^https?:/.test(url) || items.some(b => b.url === url)) return;
      const h3 = a.closest("dl")?.previousElementSibling; const fold = h3 && h3.tagName === "H3" && !/^(Bookmarks bar|Lesezeichenleiste|Bookmarks Toolbar|Lesezeichen-Symbolleiste)$/i.test(h3.textContent) ? h3.textContent.trim() : "";
      items.push({ id: Math.random().toString(36).slice(2, 12), url, title: a.textContent.trim(), description: "", icon: a.getAttribute("icon") || "", tags: (a.getAttribute("tags") || "").split(",").filter(Boolean), folder: fold, pinned: false, visits: 0, created: +a.getAttribute("add_date") || Math.floor(Date.now() / 1000) }); n++;
    });
    save(); all(); window.Color.toast(T("{n} bookmarks imported.", { n }));
  });
  $(".bm-url").addEventListener("keydown", e => { if (e.key === "Enter") add(); });
  $(".bm-q").addEventListener("input", e => { q = e.target.value; grid(); });
  get("/api/x/bookmarks/list").then(j => { items = j.items; all(); }).catch(e => { $(".bm-grid").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
