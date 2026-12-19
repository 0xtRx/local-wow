// Shade Generator: 50–950 scale from one color, exported as CSS, SCSS, Tailwind or JSON.
(() => {
  const T = window.T || (s => s);
  const C = window.Color;
  const root = document.getElementById("app-root");
  let base = C.parse(localStorage.getItem("lw-shade") || "#1abc9c");
  let name = localStorage.getItem("lw-shade-name") || "primary";
  let fmt = "css";
  root.innerHTML = `
    <div class="card-panel sg-top">
      <div class="cp-row">
        <label class="cc-chip big"><input type="color"></label>
        <div class="opt"><label>${T("Base color")}</label><input type="text" class="cp-input sg-hex" spellcheck="false"></div>
        <div class="opt"><label>${T("Name")}</label><input type="text" class="cp-input sg-name" spellcheck="false"></div>
      </div>
    </div>
    <div class="sg-scale"></div>
    <div class="card-panel">
      <div class="tabs-row wrap">${[["css", "CSS variables"], ["scss", "SCSS"], ["tailwind", "Tailwind"], ["json", "JSON"]].map(([v, l]) => `<button type="button" class="tab-btn" data-f="${v}">${T(l)}</button>`).join("")}</div>
      <textarea class="code-out" readonly rows="8"></textarea>
      <div class="actions left"><button type="button" class="btn small primary sg-copy">${T("Copy")}</button></div>
    </div>`;
  const $ = s => root.querySelector(s);
  const safe = () => (name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "color");
  function render(from) {
    const hex = C.toHex(base);
    localStorage.setItem("lw-shade", hex); localStorage.setItem("lw-shade-name", name);
    if (from !== "native") $(".cc-chip input").value = hex;
    if (from !== "text") $(".sg-hex").value = hex.toUpperCase();
    $(".sg-name").value = name;
    const sh = C.shades(base);
    $(".sg-scale").innerHTML = sh.map(s => `<button type="button" class="sg-step" data-hex="${s.hex}" style="background:${s.hex};color:${C.textOn(C.parse(s.hex))}">
      <b>${s.step}</b><span>${s.hex.toUpperCase()}</span></button>`).join("");
    const n = safe();
    const out = {
      css: `:root {\n${sh.map(s => `  --${n}-${s.step}: ${s.hex};`).join("\n")}\n}`,
      scss: sh.map(s => `$${n}-${s.step}: ${s.hex};`).join("\n"),
      tailwind: `// tailwind.config.js -> theme.extend.colors\n${n}: {\n${sh.map(s => `  ${s.step}: "${s.hex}",`).join("\n")}\n},`,
      json: JSON.stringify({ [n]: Object.fromEntries(sh.map(s => [s.step, s.hex])) }, null, 2),
    }[fmt];
    $(".code-out").value = out;
    root.querySelectorAll("[data-f]").forEach(b => b.classList.toggle("active", b.dataset.f === fmt));
  }
  $(".cc-chip input").addEventListener("input", e => { base = C.parse(e.target.value); render("native"); });
  $(".sg-hex").addEventListener("input", e => { const c = C.parse(e.target.value); if (c) { base = c; render("text"); } });
  $(".sg-name").addEventListener("input", e => { name = e.target.value; render("text"); $(".sg-hex").value = C.toHex(base).toUpperCase(); });
  root.addEventListener("click", e => {
    const f = e.target.closest("[data-f]");
    if (f) { fmt = f.dataset.f; render(); }
    const s = e.target.closest(".sg-step");
    if (s) C.copy(s.dataset.hex.toUpperCase(), s);
  });
  $(".sg-copy").addEventListener("click", () => C.copy($(".code-out").value));
  render();
})();
