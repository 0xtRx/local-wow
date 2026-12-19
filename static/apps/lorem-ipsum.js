// Lorem Ipsum Generator: classic Latin or readable English/German filler text.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const WORDS = {
    latin: "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum curabitur pretium tincidunt lacus nulla gravida orci a odio nullam varius turpis et commodo pharetra eros bibendum elit nec luctus magna felis sollicitudin mauris integer dignissim".split(" "),
    en: "the quick team builds simple tools that work on every computer without the cloud people want fast answers clear design and honest results so we keep things small local and private every file stays on your machine while the work gets done in seconds good software should feel calm and useful".split(" "),
    de: "das kleine team baut einfache werkzeuge die auf jedem rechner ohne cloud funktionieren menschen wollen schnelle antworten klares design und ehrliche ergebnisse deshalb bleibt alles klein lokal und privat jede datei bleibt auf deinem gerät während die arbeit in sekunden erledigt wird gute software soll ruhig und nützlich wirken".split(" "),
  };
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <div class="ik-fields">
          <div class="opt"><label>${T("Amount")}</label><input type="number" class="li-n" value="3" min="1" max="500"></div>
          <div class="opt"><label>${T("Unit")}</label><select class="li-unit"><option value="p">${T("Paragraphs")}</option><option value="s">${T("Sentences")}</option><option value="w">${T("Words")}</option></select></div>
          <div class="opt"><label>${T("Language")}</label><select class="li-lang"><option value="latin">Lorem Ipsum (Latin)</option><option value="en">English</option><option value="de">Deutsch</option></select></div>
        </div>
        <div class="ik-checks"><label class="check"><input type="checkbox" class="li-start" checked> ${T("Start with 'Lorem ipsum dolor sit amet…'")}</label>
          <label class="check"><input type="checkbox" class="li-html"> ${T("As HTML (<p>)")}</label></div>
        <div class="ik-chips"><button type="button" class="btn primary li-go">${T("Generate new")}</button><button type="button" class="btn ghost li-copy">${T("Copy")}</button></div>
      </div>
      <div class="card-panel"><textarea class="tx-area li-out" readonly></textarea><p class="hint-line li-info"></p></div>
    </div>`;
  const $ = s => root.querySelector(s);
  const r = n => Math.floor(Math.random() * n);
  const lang = () => $(".li-lang").value;
  function sentence() {
    const w = WORDS[lang()], n = 6 + r(10);
    const parts = Array.from({ length: n }, () => w[r(w.length)]);
    if (n > 9) parts[4 + r(3)] += ",";
    let s = parts.join(" ");
    return s[0].toUpperCase() + s.slice(1) + ".";
  }
  const para = () => Array.from({ length: 4 + r(4) }, sentence).join(" ");
  function gen() {
    const n = Math.max(1, Math.min(500, +$(".li-n").value || 1)), unit = $(".li-unit").value;
    let out;
    if (unit === "w") { const w = WORDS[lang()]; out = [Array.from({ length: n }, () => w[r(w.length)]).join(" ")]; }
    else if (unit === "s") out = [Array.from({ length: n }, sentence).join(" ")];
    else out = Array.from({ length: n }, para);
    $(".li-start").closest("label").hidden = lang() !== "latin";
    if ($(".li-start").checked && lang() === "latin") {
      const intro = "Lorem ipsum dolor sit amet, consectetur adipiscing elit";
      if (unit === "w") out[0] = (intro.replace(",", "") + " " + out[0]).split(" ").slice(0, n).join(" ");
      else out[0] = intro + ". " + out[0].split(". ").slice(1).join(". ");
    }
    const text = $(".li-html").checked ? out.map(p => `<p>${p}</p>`).join("\n") : out.join("\n\n");
    $(".li-out").value = text;
    const words = text.replace(/<\/?p>/g, "").split(/\s+/).filter(Boolean).length;
    $(".li-info").textContent = `${words} ${T("Words")} · ${text.length} ${T("characters")}`;
  }
  [".li-n", ".li-unit", ".li-lang", ".li-start", ".li-html"].forEach(s => $(s).addEventListener("input", gen));
  $(".li-go").addEventListener("click", gen);
  $(".li-copy").addEventListener("click", e => window.Color.copy($(".li-out").value, e.target));
  gen();
})();
