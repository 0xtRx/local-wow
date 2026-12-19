// E-Book Reader: opens EPUB files in the browser (nothing is uploaded) and remembers the position.
(() => {
  const { T, esc, unzip, size } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack eb-start"><div class="card-panel"><div class="eb-dz"></div></div><div class="card-panel eb-lib" hidden><h3>${T("Recently read")}</h3><div class="eb-books"></div></div></div>
    <div class="eb-reader" hidden><div class="eb-bar card-panel"><button type="button" class="btn ghost small eb-toc-btn">☰ ${T("Contents")}</button><b class="eb-title"></b>
      <span class="x-faint eb-pos"></span><span style="flex:1"></span>
      <select class="eb-theme"><option value="light">${T("Light")}</option><option value="sepia">${T("Sepia")}</option><option value="dark">${T("Dark")}</option></select>
      <select class="eb-font"><option value="serif">Serif</option><option value="sans">Sans</option></select>
      <button type="button" class="btn ghost small" data-fs="-1">A−</button><button type="button" class="btn ghost small" data-fs="1">A+</button>
      <button type="button" class="btn ghost small eb-close">${T("Close")}</button></div>
      <div class="eb-body"><nav class="eb-toc card-panel" hidden></nav><div class="eb-page"></div></div>
      <div class="x-row eb-nav"><button type="button" class="btn ghost eb-prev">← ${T("Previous chapter")}</button><div class="x-bar" style="flex:1"><i class="eb-prog"></i></div><button type="button" class="btn ghost eb-next">${T("Next chapter")} →</button></div></div>`;
  const $ = s => root.querySelector(s);
  const prefs = JSON.parse(localStorage.getItem("lw-ebook-prefs") || '{"theme":"sepia","font":"serif","fs":19}');
  let book = null, cur = 0, host = null, shadow = null, urls = [];
  // ---- small IndexedDB library ----
  const db = () => new Promise((ok, no) => { const r = indexedDB.open("lw-ebooks", 1); r.onupgradeneeded = () => r.result.createObjectStore("books", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  async function store(op, val) { const d = await db(); return new Promise((ok, no) => { const tx = d.transaction("books", op === "get" || op === "all" ? "readonly" : "readwrite").objectStore("books");
    const r = op === "all" ? tx.getAll() : op === "get" ? tx.get(val) : op === "del" ? tx.delete(val) : tx.put(val); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
  async function library() {
    try {
      const all = (await store("all")).sort((a, b) => b.opened - a.opened);
      $(".eb-lib").hidden = !all.length;
      $(".eb-books").innerHTML = all.map(b => `<div class="eb-book"><button type="button" class="eb-open" data-id="${esc(b.id)}">${b.cover ? `<img src="${b.cover}" alt="">` : `<span class="eb-nocover">📖</span>`}<b>${esc(b.title)}</b><small>${esc(b.author || "")}</small><small>${b.pct || 0} %</small></button>
        <button type="button" class="x-icon-btn danger" data-rm="${esc(b.id)}">${T("Remove")}</button></div>`).join("");
    } catch { $(".eb-lib").hidden = true; }
  }
  const dir = p => p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "";
  function resolve(base, href) {
    const parts = (dir(base) + decodeURIComponent(href.split("#")[0])).split("/"), out = [];
    parts.forEach(p => { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); });
    return out.join("/");
  }
  const xml = s => new DOMParser().parseFromString(s, "application/xml");
  async function open(blob, id) {
    try {
      const z = await unzip(blob);
      const container = xml(await z.text("META-INF/container.xml"));
      const opfPath = container.querySelector("rootfile").getAttribute("full-path"), opf = xml(await z.text(opfPath));
      const manifest = {};
      opf.querySelectorAll("manifest > item").forEach(i => { manifest[i.getAttribute("id")] = { href: resolve(opfPath, i.getAttribute("href")), type: i.getAttribute("media-type"), props: i.getAttribute("properties") || "" }; });
      const spine = [...opf.querySelectorAll("spine > itemref")].map(r => manifest[r.getAttribute("idref")]).filter(Boolean);
      const meta = n => opf.getElementsByTagNameNS("*", n)[0]?.textContent?.trim() || "";
      let toc = [];
      const nav = Object.values(manifest).find(m => m.props.includes("nav"));
      if (nav) { const d = new DOMParser().parseFromString(await z.text(nav.href), "application/xhtml+xml"); toc = [...d.querySelectorAll("nav a, nav li > span")].filter(a => a.closest("nav")?.getAttribute("epub:type") !== "landmarks" && a.getAttribute("href")).map(a => ({ label: a.textContent.trim(), href: resolve(nav.href, a.getAttribute("href")), depth: a.closest("ol")?.parentElement?.closest("ol") ? 1 : 0 })); }
      if (!toc.length) { const ncx = Object.values(manifest).find(m => m.type === "application/x-dtbncx+xml"); if (ncx) { const d = xml(await z.text(ncx.href)); toc = [...d.querySelectorAll("navPoint")].map(p => ({ label: p.querySelector("navLabel text")?.textContent.trim(), href: resolve(ncx.href, p.querySelector("content").getAttribute("src")), depth: p.parentElement.tagName === "navPoint" ? 1 : 0 })); } }
      if (!toc.length) toc = spine.map((s, i) => ({ label: T("Chapter {n}", { n: i + 1 }), href: s.href, depth: 0 }));
      book = { z, spine, toc, title: meta("title") || T("Book"), author: meta("creator"), id: id || `${meta("title")}|${blob.size}` };
      const coverItem = Object.values(manifest).find(m => m.props.includes("cover-image")) || manifest[opf.querySelector('meta[name="cover"]')?.getAttribute("content")];
      let cover = "";
      if (coverItem) { try { const raw = await z.read(coverItem.href); const im = await createImageBitmap(new Blob([raw])); const c = document.createElement("canvas"); c.width = 120; c.height = Math.round(120 * im.height / im.width); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); cover = c.toDataURL("image/jpeg", .7); } catch { cover = ""; } }
      const saved = await store("get", book.id).catch(() => null);
      await store("put", { id: book.id, title: book.title, author: book.author, cover, blob, opened: Date.now(), chapter: saved?.chapter || 0, scroll: saved?.scroll || 0, pct: saved?.pct || 0 }).catch(() => null);
      $(".eb-start").hidden = true; $(".eb-reader").hidden = false; $(".eb-title").textContent = book.title;
      $(".eb-toc").innerHTML = book.toc.map(t => `<a href="#" data-href="${esc(t.href)}" style="padding-left:${8 + t.depth * 14}px">${esc(t.label)}</a>`).join("");
      await show(saved?.chapter || 0, saved?.scroll || 0);
    } catch (e) { window.Color.toast(T("This EPUB could not be opened: {e}", { e: e.message })); }
  }
  const BAD = "script,iframe,object,embed,form,input,button,textarea,select,meta,base,link[rel=import]";
  async function show(i, scroll = 0, anchor = "") {
    cur = Math.max(0, Math.min(i, book.spine.length - 1));
    urls.forEach(URL.revokeObjectURL); urls = [];
    const item = book.spine[cur], raw = await book.z.text(item.href);
    let d = new DOMParser().parseFromString(raw, "application/xhtml+xml");
    if (d.querySelector("parsererror")) d = new DOMParser().parseFromString(raw, "text/html");
    const blobUrl = async (path, type) => { const b = await book.z.read(path); if (!b) return ""; const u = URL.createObjectURL(new Blob([b], { type: type || "" })); urls.push(u); return u; };
    let css = "";
    for (const l of [...d.querySelectorAll('link[rel~="stylesheet"]')]) {
      const p = resolve(item.href, l.getAttribute("href") || ""); let text = (await book.z.text(p)) || "";
      for (const m of [...text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)]) { if (!/^(data|https?):/.test(m[1])) text = text.replace(m[0], `url("${await blobUrl(resolve(p, m[1]))}")`); }
      css += text.replace(/@import[^;]+;/g, "") + "\n";
    }
    d.querySelectorAll("style").forEach(s => { css += s.textContent + "\n"; });
    const body = d.body || d.querySelector("body") || d.documentElement;
    body.querySelectorAll(BAD).forEach(n => n.remove());
    for (const el of body.querySelectorAll("*")) {
      for (const a of [...el.attributes]) if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
      const src = el.getAttribute("src") || (el.tagName.toLowerCase() === "image" && (el.getAttribute("xlink:href") || el.getAttribute("href")));
      if (src && !/^(data|https?):/.test(src)) { const u = await blobUrl(resolve(item.href, src)); el.tagName.toLowerCase() === "image" ? el.setAttributeNS("http://www.w3.org/1999/xlink", "href", u) : el.setAttribute("src", u); }
      if (el.tagName.toLowerCase() === "a" && el.getAttribute("href")) { const h = el.getAttribute("href"); if (/^https?:/.test(h)) { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); } else el.setAttribute("data-internal", resolve(item.href, h) + (h.includes("#") ? "#" + h.split("#")[1] : "")); }
    }
    if (!host) { host = document.createElement("div"); host.className = "eb-host"; $(".eb-page").appendChild(host); shadow = host.attachShadow({ mode: "open" }); shadow.addEventListener("click", link); }
    shadow.innerHTML = `<style>${css}</style><style>${readerCss()}</style><article class="book">${new XMLSerializer().serializeToString(body).replace(/^<body[^>]*>|<\/body>$/g, "")}</article>`;
    $(".eb-pos").textContent = `${cur + 1} / ${book.spine.length}`;
    $(".eb-prog").style.width = ((cur + 1) / book.spine.length * 100) + "%";
    $(".eb-prev").disabled = cur === 0; $(".eb-next").disabled = cur === book.spine.length - 1;
    requestAnimationFrame(() => {
      if (anchor) { const t = shadow.getElementById(anchor) || shadow.querySelector(`[name="${CSS.escape(anchor)}"]`); if (t) { t.scrollIntoView(); return; } }
      window.scrollTo(0, host.getBoundingClientRect().top + scrollY - 90 + scroll * host.scrollHeight);
    });
  }
  function readerCss() {
    const th = { light: ["#ffffff", "#1d1d1b", "#2b6cb0"], sepia: ["#f6efdf", "#3b3226", "#8a5a14"], dark: ["#1b1b1b", "#dddcd6", "#8fb8ff"] }[prefs.theme];
    host.style.setProperty("--eb-bg", th[0]);
    return `:host { display: block; } .book { background: ${th[0]}; color: ${th[1]}; font-family: ${prefs.font === "serif" ? 'Georgia, "Iowan Old Style", "Palatino Linotype", serif' : 'Inter, "Segoe UI", system-ui, sans-serif'};
      font-size: ${prefs.fs}px; line-height: 1.65; max-width: 44em; margin: 0 auto; padding: 2.2em 2em 3em; border-radius: 14px; overflow-wrap: break-word; }
      .book * { color: inherit !important; background-color: transparent !important; font-family: inherit !important; max-width: 100%; }
      .book p, .book li, .book div { font-size: 1em !important; line-height: 1.65 !important; } .book a { color: ${th[2]} !important; }
      .book img, .book svg { max-width: 100% !important; height: auto !important; } .book h1, .book h2, .book h3 { line-height: 1.25 !important; }`;
  }
  function link(e) {
    const a = e.composedPath().find(n => n.getAttribute && n.getAttribute("data-internal"));
    if (!a) return;
    e.preventDefault();
    go(a.getAttribute("data-internal"));
  }
  function go(target) {
    const [path, anchor] = target.split("#"), i = book.spine.findIndex(s => s.href === path);
    if (i >= 0) show(i, 0, anchor || "");
    $(".eb-toc").hidden = true;
  }
  let t;
  addEventListener("scroll", () => {
    if (!book || !host) return;
    clearTimeout(t);
    t = setTimeout(async () => {
      const r = host.getBoundingClientRect(), s = Math.max(0, Math.min(1, (90 - r.top) / Math.max(1, host.scrollHeight)));
      const rec = await store("get", book.id).catch(() => null);
      if (rec) { rec.chapter = cur; rec.scroll = s; rec.pct = Math.round((cur + s) / book.spine.length * 100); rec.opened = Date.now(); store("put", rec).catch(() => null); }
    }, 400);
  }, { passive: true });
  window.ImgKit.dropzone($(".eb-dz"), { accept: ".epub", title: T("Drop an EPUB e-book"), button: T("Choose file"), onFiles: f => open(f[0]) });
  root.addEventListener("click", async e => {
    const t2 = e.target.closest("[data-href]");
    if (t2) { e.preventDefault(); go(t2.dataset.href); }
    const o = e.target.closest(".eb-open");
    if (o) { const rec = await store("get", o.dataset.id); if (rec) open(rec.blob, rec.id); }
    if (e.target.dataset.rm) { await store("del", e.target.dataset.rm); library(); }
    if (e.target.dataset.fs) { prefs.fs = Math.max(12, Math.min(32, prefs.fs + +e.target.dataset.fs)); savePrefs(); }
  });
  function savePrefs() { localStorage.setItem("lw-ebook-prefs", JSON.stringify(prefs)); if (shadow) shadow.querySelectorAll("style")[1].textContent = readerCss(); }
  $(".eb-theme").value = prefs.theme; $(".eb-font").value = prefs.font;
  $(".eb-theme").addEventListener("change", e => { prefs.theme = e.target.value; savePrefs(); });
  $(".eb-font").addEventListener("change", e => { prefs.font = e.target.value; savePrefs(); });
  $(".eb-toc-btn").addEventListener("click", () => { $(".eb-toc").hidden = !$(".eb-toc").hidden; });
  $(".eb-prev").addEventListener("click", () => show(cur - 1));
  $(".eb-next").addEventListener("click", () => show(cur + 1));
  $(".eb-close").addEventListener("click", () => { book = null; $(".eb-reader").hidden = true; $(".eb-start").hidden = false; library(); });
  addEventListener("keydown", e => { if (!book || /input|select|textarea/i.test(e.target.tagName)) return; if (e.key === "ArrowRight" && e.altKey) show(cur + 1); if (e.key === "ArrowLeft" && e.altKey) show(cur - 1); });
  library();
})();
