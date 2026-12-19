// Homepage: sections (Documents, Media, ...) > categories > groups, search, favorites, recent tools,
// popular picks, card/list view and "show all" for long groups. Visible cards glide to their new
// place when the filter changes (FLIP animation); new ones fade in.
(() => {
  const T = window.T || (s => s);
  const input = document.getElementById("search");
  const catalog = document.getElementById("catalog");
  const cards = [...catalog.querySelectorAll(".sec .card")];
  const groups = [...catalog.querySelectorAll(".group")];
  const cats = [...catalog.querySelectorAll(".category")];
  const secs = [...catalog.querySelectorAll(".sec")];
  const links = [...document.querySelectorAll("[data-target]")];
  const empty = document.getElementById("empty");
  const label = document.getElementById("filter-label");
  const clearBtn = document.getElementById("filter-clear");
  const shelf = document.getElementById("shelf");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = window.LW || {};
  let filter = "all";
  const expanded = new Set();

  const groupOf = card => card.closest(".group").dataset.key;
  const catOf = card => card.closest(".category").dataset.key;
  const secOf = card => card.closest(".sec").dataset.sec;
  const keys = new Set(["all", ...secs.map(s => s.dataset.sec), ...cats.map(c => c.dataset.key), ...groups.map(g => g.dataset.key)]);
  const nameOf = key => document.querySelector(`.sidebar [data-target="${key}"]`)?.dataset.name || key;
  const secOfKey = key => key.startsWith("s-") ? key : (document.querySelector(`.sidebar [data-target="${key}"]`)?.closest(".side-sec")?.dataset.sec || "all");
  const catOfKey = key => document.querySelector(`.sidebar [data-target="${key}"]`)?.closest(".side-cat")?.dataset.cat || null;

  function matches(card, words) {
    if (filter !== "all" && secOf(card) !== filter && catOf(card) !== filter && groupOf(card) !== filter) return false;
    // Every search word must start a word in the tool's text ("word" finds Word, not password).
    const tokens = card.dataset.search.split(/[^a-z0-9äöüß]+/);
    return words.every(w => tokens.some(t => t.startsWith(w)));
  }

  function apply(animate = true) {
    const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const before = new Map();
    if (animate && !reduceMotion) catalog.querySelectorAll(".card").forEach(c => { if (c.offsetParent) before.set(c, c.getBoundingClientRect()); });

    let shown = 0;
    cards.forEach(c => { c.hidden = !matches(c, words); if (!c.hidden) shown++; });
    // Long groups show 8 tools until "Show all" - unless the visitor searches or picked that group/category.
    const narrow = words.length || (!filter.startsWith("s-") && filter !== "all");
    groups.forEach(g => {
      g.hidden = !g.querySelector(".card:not([hidden])");
      const btn = g.querySelector(".more-btn");
      const collapse = !!btn && !narrow && !expanded.has(g.dataset.key);
      g.classList.toggle("collapsed", collapse);
      if (btn) btn.hidden = !collapse;
    });
    cats.forEach(c => c.hidden = !c.querySelector(".card:not([hidden])"));
    secs.forEach(s => s.hidden = !s.querySelector(".card:not([hidden])"));
    empty.hidden = shown > 0;
    document.getElementById("empty-q").textContent = input.value || nameOf(filter);

    // Navigation state: tab of the section, sidebar opens only the active section's category.
    const sec = filter === "all" ? "all" : secOfKey(filter), cat = catOfKey(filter);
    links.forEach(l => l.classList.toggle("active", l.dataset.target === filter || (l.classList.contains("sec-tab") && l.dataset.target === sec)));
    document.querySelectorAll(".side-sec").forEach(s => s.classList.toggle("open", sec === "all" || s.dataset.sec === sec));
    document.querySelectorAll(".side-cat").forEach(c => c.classList.toggle("open", c.dataset.cat === cat));
    secs.forEach(s => s.classList.toggle("solo", filter !== "all"));

    const parts = [];
    if (filter !== "all") parts.push(`<b>${esc(nameOf(filter))}</b>`);
    if (words.length) parts.push(esc(T("matching “{q}”", { q: input.value.trim() })));
    label.innerHTML = `${shown === 1 ? T("1 tool") : T("{n} tools", { n: shown })} ${parts.length ? "· " + parts.join(" ") : ""}`;
    clearBtn.hidden = filter === "all" && !words.length;
    shelf.hidden = filter !== "all" || words.length > 0;

    if (!animate || reduceMotion) return;
    let i = 0;
    catalog.querySelectorAll(".card").forEach(c => {
      if (!c.offsetParent) return;
      const old = before.get(c), now = c.getBoundingClientRect();
      if (old) {
        const dx = old.left - now.left, dy = old.top - now.top;
        if (dx || dy) c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.2, .8, .2, 1)" });
      } else if (now.top < innerHeight + 200) {
        c.animate([{ opacity: 0, transform: "scale(.96) translateY(6px)" }, { opacity: 1, transform: "none" }],
          { duration: 300, delay: Math.min(i++, 24) * 10, easing: "ease-out", fill: "backwards" });
      }
    });
  }

  function setFilter(key, { animate = true, push = true } = {}) {
    filter = keys.has(key) ? key : "all";
    if (push) history.replaceState(null, "", filter === "all" ? location.pathname : `#${filter}`);
    apply(animate);
    // If the list starts above the sticky bars, bring its top back into view.
    const want = catalog.getBoundingClientRect().top + window.scrollY - 140;
    if (window.scrollY > want) window.scrollTo({ top: want, behavior: reduceMotion ? "auto" : "smooth" });
  }

  links.forEach(l => l.addEventListener("click", e => {
    e.preventDefault();
    const k = l.dataset.target;
    setFilter(k === filter && k !== "all" ? (k.startsWith("s-") ? "all" : secOfKey(k)) : k);
  }));
  clearBtn.addEventListener("click", () => { input.value = ""; setFilter("all"); });
  catalog.querySelectorAll(".more-btn").forEach(b => b.addEventListener("click", () => {
    expanded.add(b.closest(".group").dataset.key); apply(true);
  }));

  input.addEventListener("input", () => apply(true));
  document.getElementById("search-form").addEventListener("submit", e => {
    e.preventDefault();
    const first = cards.find(c => !c.hidden);
    if (first) location.href = first.href;
  });
  document.addEventListener("keydown", e => {
    if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); }
    if (e.key === "Escape" && document.activeElement === input) { input.value = ""; apply(); }
  });
  window.addEventListener("hashchange", () => setFilter(location.hash.slice(1), { push: false }));

  // ---- view: cards or compact list ----
  function setView(v) {
    document.body.classList.toggle("view-list", v === "list");
    document.querySelectorAll("[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === v));
    try { localStorage.setItem("lw-view", v); } catch (_) {}
  }
  document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));
  setView(localStorage.getItem("lw-view") || "cards");

  // ---- favorites, recent, popular ----
  const bySlug = slug => cards.find(c => c.dataset.slug === slug);
  function fillRow(id, slugs) {
    const row = document.getElementById(id), grid = row.querySelector(".grid");
    const list = slugs.map(bySlug).filter(Boolean);
    grid.innerHTML = "";
    list.forEach(c => { const n = c.cloneNode(true); n.hidden = false; grid.appendChild(n); });
    row.hidden = !list.length;
    return list.length;
  }
  function renderShelf() {
    const favs = store.favs ? store.favs() : [], recent = (store.recent ? store.recent() : []).filter(s => !favs.includes(s)).slice(0, 8);
    const nf = fillRow("shelf-fav", favs), nr = fillRow("shelf-recent", recent);
    const pop = document.getElementById("shelf-popular");
    if (nf + nr === 0) fillRow("shelf-popular", pop.dataset.slugs.split(",")); else pop.hidden = true;
    document.querySelectorAll("[data-fav]").forEach(s => {
      const on = favs.includes(s.dataset.fav);
      s.classList.toggle("on", on);
      s.title = s.ariaLabel = on ? T("Remove from favorites") : T("Add to favorites");
    });
  }
  document.addEventListener("lw-favs", renderShelf);
  renderShelf();

  function esc(s) { return s.replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]); }

  // Initial state from the address (#s-media, #pdf, #pdf-organize, #search).
  const hash = location.hash.slice(1);
  if (hash === "search") input.focus();
  filter = keys.has(hash) ? hash : "all";
  apply(false);
})();
