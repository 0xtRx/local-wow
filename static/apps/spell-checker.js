// Spell check (German, English and more) with a highlighted copy of the text and click-to-fix suggestions.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  const own = () => JSON.parse(localStorage.getItem("lw-dict") || "[]");
  let errors = [], timer = null, seq = 0;
  root.innerHTML = `<div class="x-split sc-split">
    <div class="card-panel x-stack"><div class="x-row"><label>${T("Language")} <select class="sc-lang"><option value="de">Deutsch</option><option value="en">English</option><option value="fr">Français</option><option value="es">Español</option><option value="it">Italiano</option><option value="nl">Nederlands</option><option value="pt">Português</option></select></label>
      <span style="flex:1"></span><button type="button" class="btn ghost small sc-copy">${T("Copy text")}</button></div>
      <textarea class="sc-text" rows="16" placeholder="${T("Type or paste your text…")}"></textarea><div class="x-faint sc-status"></div></div>
    <div class="card-panel x-stack"><h3 style="margin:0">${T("Mistakes")}</h3><div class="sc-view"></div><div class="sc-list"></div>
      <details><summary>${T("My dictionary")}</summary><p class="x-faint">${T("Words you add are never marked. One word per line.")}</p><textarea class="sc-dict" rows="5"></textarea></details></div></div>`;
  const $ = s => root.querySelector(s);
  const de = (window.LWX.lang || "").startsWith("de");
  $(".sc-lang").value = de ? "de" : "en";
  $(".sc-text").value = de ? "Das ist ein kurzer Beispieltext mit einigen Fehlrn. Die Rechtschreibprüfung findet sie schnel und schlägt Verbesserungen vor." : "This is a short exampel text with a few mistaks. The spell checker finds them quickly and sugests corrections.";
  $(".sc-dict").value = own().join("\n");
  async function check() {
    const my = ++seq, text = $(".sc-text").value;
    $(".sc-status").textContent = T("Checking…");
    try {
      const j = await post("/api/x/spell-checker/check", { text, lang: $(".sc-lang").value, ignore: own().join("\n") });
      if (my !== seq) return;
      errors = j.errors; show();
      $(".sc-status").textContent = errors.length ? T("{n} possible mistakes", { n: errors.length }) : T("No mistakes found.");
    } catch (e) { $(".sc-status").textContent = e.message; }
  }
  function show() {
    const text = $(".sc-text").value;
    let html = "", at = 0;
    errors.forEach((e, i) => { html += esc(text.slice(at, e.start)) + `<mark data-i="${i}" title="${esc(e.suggestions.join(", "))}">${esc(text.slice(e.start, e.end))}</mark>`; at = e.end; });
    $(".sc-view").innerHTML = errors.length ? `<div class="sc-hl">${html + esc(text.slice(at))}</div>` : `<div class="x-empty">✓ ${T("No mistakes found.")}</div>`;
    const seen = new Set();
    $(".sc-list").innerHTML = errors.map((e, i) => { const k = e.word.toLowerCase(); if (seen.has(k)) return ""; seen.add(k);
      return `<div class="sc-item"><b>${esc(e.word)}</b> → ${e.suggestions.length ? e.suggestions.slice(0, 5).map(s => `<button type="button" class="x-badge sc-fix" data-i="${i}" data-s="${esc(s)}">${esc(s)}</button>`).join(" ") : `<span class="x-faint">${T("no suggestion")}</span>`}
        <button type="button" class="x-icon-btn sc-add" data-w="${esc(e.word)}" title="${T("Add to my dictionary")}">+ ${T("Dictionary")}</button></div>`; }).join("");
  }
  function fix(i, s) {
    const e = errors[i], ta = $(".sc-text"), w = e.word;
    // replace every occurrence of this exact word
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu");
    ta.value = ta.value.replace(re, s); check();
  }
  root.addEventListener("click", e => {
    const f = e.target.closest(".sc-fix"); if (f) fix(+f.dataset.i, f.dataset.s);
    const a = e.target.closest(".sc-add"); if (a) { const d = own(); d.push(a.dataset.w); localStorage.setItem("lw-dict", JSON.stringify([...new Set(d)])); $(".sc-dict").value = own().join("\n"); check(); }
    const m = e.target.closest("mark[data-i]"); if (m) { const er = errors[+m.dataset.i]; if (er.suggestions[0]) fix(+m.dataset.i, er.suggestions[0]); }
  });
  $(".sc-text").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(check, 600); });
  $(".sc-lang").addEventListener("change", check);
  $(".sc-dict").addEventListener("change", () => { localStorage.setItem("lw-dict", JSON.stringify($(".sc-dict").value.split("\n").map(x => x.trim()).filter(Boolean))); check(); });
  $(".sc-copy").addEventListener("click", () => window.Color.copy($(".sc-text").value));
  check();
})();
