// On every page: favorites & recently used tools and the Ctrl+K quick search.
// Without login they are kept in this browser; when signed in they are saved to the account (all devices).
(() => {
  const T = window.T || (s => s);
  const local = k => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch (_) { return []; } };
  const server = window.LW_PREFS, KEY = { "lw-fav": "favs", "lw-recent": "recent" };
  const push = body => fetch("/api/prefs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
  const read = k => server ? server[KEY[k]].slice() : local(k);
  const write = (k, v) => {
    if (server) { server[KEY[k]] = v; push({ [KEY[k]]: v }); return; }
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {}
  };
  // First sign-in on this browser: bring the favorites kept here into the account once.
  if (server && !localStorage.getItem("lw-merged")) {
    const favs = [...server.favs, ...local("lw-fav").filter(s => !server.favs.includes(s))];
    if (favs.length !== server.favs.length) { server.favs = favs; push({ favs }); }
    try { localStorage.setItem("lw-merged", "1"); } catch (_) {}
  }
  const LW = window.LW = {
    favs: () => read("lw-fav"),
    recent: () => read("lw-recent"),
    toggleFav(slug) {
      const f = read("lw-fav"), i = f.indexOf(slug);
      i >= 0 ? f.splice(i, 1) : f.push(slug);
      write("lw-fav", f); document.dispatchEvent(new CustomEvent("lw-favs")); return i < 0;
    },
  };

  // Record the tool page as recently used.
  const page = document.body.dataset.tool;
  if (page) write("lw-recent", [page, ...read("lw-recent").filter(s => s !== page)].slice(0, 12));

  // Star buttons (cards and the tool page).
  function paintStars() {
    const f = LW.favs();
    document.querySelectorAll("[data-fav]").forEach(s => {
      const on = f.includes(s.dataset.fav);
      s.classList.toggle("on", on);
      s.title = on ? T("Remove from favorites") : T("Add to favorites");
      s.setAttribute("aria-label", s.title); s.setAttribute("aria-pressed", on);
    });
  }
  document.addEventListener("click", e => {
    const s = e.target.closest("[data-fav]");
    if (!s) return;
    e.preventDefault(); e.stopPropagation();
    const on = LW.toggleFav(s.dataset.fav);
    if (window.Color && window.Color.toast) window.Color.toast(on ? T("Added to favorites") : T("Removed from favorites"));
  }, true);
  document.addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("[data-fav]")) { e.preventDefault(); e.target.click(); }
  });
  document.addEventListener("lw-favs", paintStars);
  paintStars();

  // ---------- Ctrl+K quick search ----------
  let tools = null, box = null, sel = 0, results = [];
  async function load() {
    if (tools) return tools;
    const r = await fetch("/api/tools");
    tools = (await r.json()).map(t => ({ ...t, hay: (t.search || "").toLowerCase(), nm: t.name.toLowerCase() }));
    return tools;
  }
  function score(t, words) {
    let s = 0;
    for (const w of words) {
      const i = t.nm.indexOf(w);
      if (i === 0) s += 30; else if (i > 0) s += t.nm[i - 1] === " " ? 20 : 8;
      else if (t.hay.split(/[^a-z0-9äöüß]+/).some(x => x.startsWith(w))) s += 5;
      else return -1;
    }
    return s - t.nm.length / 100;
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function render() {
    const q = box.querySelector("input").value.toLowerCase().trim(), words = q.split(/\s+/).filter(Boolean);
    let head = "";
    if (!words.length) {
      const f = LW.favs(), r = LW.recent().filter(s => !f.includes(s));
      const by = Object.fromEntries(tools.map(t => [t.slug, t]));
      results = [...f, ...r].map(s => by[s]).filter(Boolean).slice(0, 12);
      head = results.length ? T("Favorites and recently used") : "";
      if (!results.length) results = tools.slice(0, 0);
    } else {
      results = tools.map(t => [score(t, words), t]).filter(x => x[0] >= 0).sort((a, b) => b[0] - a[0]).slice(0, 40).map(x => x[1]);
    }
    sel = Math.min(sel, Math.max(0, results.length - 1));
    const list = box.querySelector(".pal-list");
    list.innerHTML = (head ? `<li class="pal-head">${esc(head)}</li>` : "") + (results.length ? results.map((t, i) => `
      <li class="pal-item${i === sel ? " on" : ""}" data-i="${i}" style="--accent:${t.color}"><span class="pal-dot"></span>
        <span class="pal-name">${esc(t.name)}</span><span class="pal-desc">${esc(t.description)}</span><span class="pal-cat">${esc(t.category_name)}</span></li>`).join("")
      : `<li class="pal-empty">${words.length ? esc(T("No tools match “{q}”.", { q })) : esc(T("Type to search all {n} tools.", { n: tools.length }))}</li>`);
    list.querySelectorAll(".pal-item").forEach(li => {
      li.addEventListener("mousemove", () => { if (sel !== +li.dataset.i) { sel = +li.dataset.i; mark(); } });
      li.addEventListener("click", () => go(+li.dataset.i));
    });
  }
  function mark() { box.querySelectorAll(".pal-item").forEach(li => li.classList.toggle("on", +li.dataset.i === sel)); box.querySelector(".pal-item.on")?.scrollIntoView({ block: "nearest" }); }
  function go(i) { const t = results[i]; if (t) location.href = "/tool/" + t.slug; }
  async function open() {
    if (!box) {
      box = document.createElement("div");
      box.className = "pal"; box.hidden = true;
      box.innerHTML = `<div class="pal-back"></div><div class="pal-box" role="dialog" aria-label="${esc(T("Quick search"))}">
        <div class="pal-in"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input type="text" placeholder="${esc(T("Search tools…"))}" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
        <ul class="pal-list"></ul>
        <div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> ${esc(T("select"))}</span><span><kbd>Enter</kbd> ${esc(T("open"))}</span><span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> ${esc(T("new tab"))}</span></div></div>`;
      document.body.appendChild(box);
      const inp = box.querySelector("input");
      inp.addEventListener("input", () => { sel = 0; render(); });
      inp.addEventListener("keydown", e => {
        if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); mark(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
        else if (e.key === "Enter") { e.preventDefault(); const t = results[sel]; if (t) { if (e.ctrlKey || e.metaKey) window.open("/tool/" + t.slug, "_blank"); else go(sel); } }
        else if (e.key === "Escape") close();
      });
      box.querySelector(".pal-back").addEventListener("click", close);
    }
    await load();
    box.hidden = false; document.body.classList.add("pal-open");
    const inp = box.querySelector("input"); inp.value = ""; sel = 0; render(); inp.focus();
  }
  function close() { if (box) { box.hidden = true; document.body.classList.remove("pal-open"); } }
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); box && !box.hidden ? close() : open(); }
  });
  document.querySelectorAll("[data-palette]").forEach(b => b.addEventListener("click", e => { e.preventDefault(); open(); }));
  LW.openSearch = open;
})();
