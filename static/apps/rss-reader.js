// RSS reader: feeds in folders, unread/starred, reading pane. The server fetches feeds every 30 minutes.
(() => {
  const { T, esc, get, post, poll, ago } = window.LWX;
  const root = document.getElementById("app-root");
  let feeds = [], items = [], sel = { feed: "", folder: "" }, show = "unread", open = null;
  root.innerHTML = `<div class="rs-app"><div class="card-panel x-stack rs-side">
      <div class="x-row"><input type="text" class="rs-url" placeholder="${T("Site or feed address")}" style="flex:1"><button type="button" class="btn primary small rs-add">+</button></div>
      <div class="rs-feeds"></div>
      <div class="x-row"><button type="button" class="btn ghost small rs-refresh">↻ ${T("Refresh")}</button><button type="button" class="btn ghost small rs-imp">${T("Import OPML")}</button><input type="file" class="rs-file" accept=".opml,.xml" hidden><a class="btn ghost small" href="/api/x/rss-reader/opml">${T("Export")}</a></div></div>
    <div class="card-panel x-stack rs-mid"><div class="x-row"><div class="x-tabs rs-show"><button type="button" data-s="unread" class="active">${T("Unread")}</button><button type="button" data-s="all">${T("All")}</button><button type="button" data-s="starred">★</button></div>
      <input type="search" class="rs-q" placeholder="${T("Search")}" style="flex:1;min-width:80px"><button type="button" class="x-icon-btn rs-allread" title="${T("Mark all as read")}">✓✓</button></div><div class="rs-items"></div></div>
    <div class="card-panel rs-read"><div class="x-empty">${T("Choose an article.")}<br><span class="x-faint">${T("Keys: j / k next and previous, s star, o open the site.")}</span></div></div></div>`;
  const $ = s => root.querySelector(s);
  const ico = u => { try { return new URL(u).origin + "/favicon.ico"; } catch { return ""; } };
  async function loadFeeds() {
    feeds = (await get("/api/x/rss-reader/feeds")).feeds;
    const folders = {}; feeds.forEach(f => (folders[f.folder || ""] ||= []).push(f));
    const total = feeds.reduce((a, f) => a + f.unread, 0);
    const row = (f) => `<button type="button" class="rs-feed ${sel.feed === f.id ? "active" : ""}" data-f="${f.id}" title="${esc(f.error || f.url)}"><img src="${esc(ico(f.site || f.url))}" alt="" onerror="this.style.visibility='hidden'"><span>${esc(f.title)}</span>${f.error ? `<span class="x-bad">⚠</span>` : ""}${f.unread ? `<small>${f.unread}</small>` : ""}</button>`;
    $(".rs-feeds").innerHTML = `<button type="button" class="rs-feed ${!sel.feed && !sel.folder ? "active" : ""}" data-f=""><span>📰</span><span><b>${T("All feeds")}</b></span>${total ? `<small>${total}</small>` : ""}</button>` +
      Object.entries(folders).sort().map(([fo, l]) => (fo ? `<button type="button" class="rs-folder ${sel.folder === fo ? "active" : ""}" data-fo="${esc(fo)}">📁 ${esc(fo)}</button>` : "") + l.map(row).join("")).join("") +
      (feeds.length ? "" : `<p class="x-faint">${T("Add a site, e.g. a blog, news site or YouTube channel. The feed is found automatically.")}</p>`);
  }
  async function loadItems() {
    const q = new URLSearchParams({ feed: sel.feed, folder: sel.folder, show, q: $(".rs-q").value });
    items = (await get("/api/x/rss-reader/items?" + q)).items;
    $(".rs-items").innerHTML = items.map((it, i) => `<button type="button" class="rs-item ${it.read ? "read" : ""} ${open === it.id ? "active" : ""}" data-i="${i}">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" onerror="this.remove()">` : ""}<span><b>${esc(it.title)}</b><small>${esc(it.feed_title)} · ${ago(it.time)}${it.starred ? " · ★" : ""}</small><span class="x-faint">${esc(it.summary.slice(0, 140))}</span></span></button>`).join("") || `<div class="x-empty">${show === "unread" ? T("All read. 🎉") : T("Nothing here yet.")}</div>`;
  }
  async function mark(ids, what, on) { await post("/api/x/rss-reader/mark", { ids: JSON.stringify(ids), what, on: on ? "1" : "0" }); }
  async function read(i) {
    const it = items[i]; if (!it) return; open = it.id;
    root.querySelectorAll(".rs-item").forEach(b => b.classList.toggle("active", +b.dataset.i === i));
    root.querySelector(`.rs-item[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
    const r = $(".rs-read");
    r.innerHTML = `<div class="x-row"><button type="button" class="x-icon-btn rs-star" data-id="${it.id}">${it.starred ? "★" : "☆"}</button><span class="x-faint" style="flex:1">${esc(it.feed_title)} · ${new Date(it.time * 1000).toLocaleString()}${it.author ? " · " + esc(it.author) : ""}</span><a class="btn ghost small" href="${esc(it.link)}" target="_blank" rel="noopener">${T("Open site")} ↗</a></div><h2 class="rs-h">${esc(it.title)}</h2><div class="rs-body"></div>`;
    const host = r.querySelector(".rs-body").attachShadow({ mode: "open" });
    host.innerHTML = `<style>:host{display:block;line-height:1.65;font-size:16px;color:inherit}img,video,iframe{max-width:100%;height:auto;border-radius:8px}a{color:var(--accent)}pre{white-space:pre-wrap;background:rgba(127,127,127,.12);padding:10px;border-radius:8px}blockquote{border-left:3px solid var(--accent);margin:0;padding-left:12px;opacity:.85}</style>${it.content || esc(it.summary)}`;
    host.querySelectorAll("a").forEach(a => { a.target = "_blank"; a.rel = "noopener"; });
    host.querySelectorAll("script,style:not(:first-child)").forEach(s => s.remove());
    if (!it.read) { it.read = true; root.querySelector(`.rs-item[data-i="${i}"]`)?.classList.add("read"); await mark([it.id], "read", true); loadFeeds(); }
  }
  root.addEventListener("click", async e => {
    const t = e.target;
    const f = t.closest("[data-f]"); if (f) { sel = { feed: f.dataset.f, folder: "" }; loadFeeds(); loadItems(); }
    const fo = t.closest("[data-fo]"); if (fo) { sel = { feed: "", folder: fo.dataset.fo }; loadFeeds(); loadItems(); }
    const it = t.closest("[data-i]"); if (it) read(+it.dataset.i);
    const s = t.closest("[data-s]"); if (s) { show = s.dataset.s; root.querySelectorAll(".rs-show button").forEach(b => b.classList.toggle("active", b === s)); loadItems(); }
    const st = t.closest(".rs-star"); if (st) { const x = items.find(i => i.id === st.dataset.id); x.starred = !x.starred; st.textContent = x.starred ? "★" : "☆"; mark([x.id], "star", x.starred); }
    if (t.closest(".rs-allread")) { await mark(items.map(i => i.id), "read", true); loadFeeds(); loadItems(); }
    if (t.closest(".rs-add")) {
      const b = t.closest(".rs-add"); b.disabled = true;
      try { const j = await post("/api/x/rss-reader/add", { url: $(".rs-url").value, folder: "" }); $(".rs-url").value = ""; sel = { feed: j.feed.id, folder: "" }; await loadFeeds(); loadItems(); }
      catch (err) { window.Color.toast(err.message); } b.disabled = false;
    }
    if (t.closest(".rs-refresh")) {
      const b = t.closest(".rs-refresh"); b.disabled = true;
      try { const { job } = await post("/api/x/rss-reader/refresh", {}); await poll(`/api/x/rss-reader/job/${job}`, j => { b.textContent = "↻ " + Math.round((j.progress || 0) * 100) + " %"; }); } catch (err) { window.Color.toast(err.message); }
      b.disabled = false; b.textContent = "↻ " + T("Refresh"); loadFeeds(); loadItems();
    }
    if (t.closest(".rs-imp")) $(".rs-file").click();
  });
  root.addEventListener("contextmenu", async e => {
    const f = e.target.closest("[data-f]"); if (!f || !f.dataset.f) return; e.preventDefault();
    const fd = feeds.find(x => x.id === f.dataset.f), act = prompt(T("Folder for “{x}” (empty = none). Type DELETE to remove the feed.", { x: fd.title }), fd.folder || "");
    if (act === null) return;
    await post("/api/x/rss-reader/edit", act === "DELETE" ? { id: fd.id, remove: "1" } : { id: fd.id, folder: act, title: fd.title }); loadFeeds(); loadItems();
  });
  $(".rs-file").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; try { const j = await post("/api/x/rss-reader/opml", { opml: await f.text() }); window.Color.toast(T("{n} feeds added. Press Refresh to load them.", { n: j.added })); loadFeeds(); } catch (err) { window.Color.toast(err.message); } });
  $(".rs-url").addEventListener("keydown", e => { if (e.key === "Enter") $(".rs-add").click(); });
  let qt; $(".rs-q").addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(loadItems, 250); });
  addEventListener("keydown", e => {
    if (/input|textarea|select/i.test(e.target.tagName)) return;
    const i = items.findIndex(x => x.id === open);
    if (e.key === "j") read(Math.min(items.length - 1, i + 1)); if (e.key === "k") read(Math.max(0, i - 1));
    if (e.key === "s" && open) root.querySelector(".rs-star")?.click(); if (e.key === "o" && open) window.open(items[i].link, "_blank");
  });
  loadFeeds().then(loadItems).catch(e => { $(".rs-feeds").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
})();
