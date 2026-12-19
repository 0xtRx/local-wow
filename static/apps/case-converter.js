// Case Converter: every common text case, live; click to copy.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const words = s => (s.replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2").replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2").match(/[\p{L}\p{N}]+/gu) || []);
  const cap = w => w ? w[0].toLocaleUpperCase() + w.slice(1).toLocaleLowerCase() : w;
  const SMALL = new Set("a an and as at but by for in nor of on or so the to up yet vs via der die das und oder von zu im am mit".split(" "));
  const CASES = [
    ["upper", "UPPER CASE", s => s.toLocaleUpperCase()],
    ["lower", "lower case", s => s.toLocaleLowerCase()],
    ["title", "Title Case", s => s.toLocaleLowerCase().replace(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (w, i) => i > 0 && SMALL.has(w) ? w : cap(w))],
    ["sentence", "Sentence case", s => s.toLocaleLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase())],
    ["camel", "camelCase", s => words(s).map((w, i) => i ? cap(w) : w.toLocaleLowerCase()).join("")],
    ["pascal", "PascalCase", s => words(s).map(cap).join("")],
    ["snake", "snake_case", s => words(s).map(w => w.toLocaleLowerCase()).join("_")],
    ["const", "CONSTANT_CASE", s => words(s).map(w => w.toLocaleUpperCase()).join("_")],
    ["kebab", "kebab-case", s => words(s).map(w => w.toLocaleLowerCase()).join("-")],
    ["dot", "dot.case", s => words(s).map(w => w.toLocaleLowerCase()).join(".")],
    ["alt", "aLtErNaTiNg", s => [...s].map((c, i) => i % 2 ? c.toLocaleUpperCase() : c.toLocaleLowerCase()).join("")],
    ["invert", "iNVERT cASE", s => [...s].map(c => c === c.toLocaleUpperCase() ? c.toLocaleLowerCase() : c.toLocaleUpperCase()).join("")],
  ];
  root.innerHTML = `<div class="card-panel"><textarea class="tx-area cc-in" rows="6" placeholder="${T("Type or paste your text here…")}"></textarea></div>
    <div class="cc-list">${CASES.map(([k, l]) => `<button type="button" class="cc-item" data-k="${k}"><b>${l}</b><span></span></button>`).join("")}</div>`;
  const ta = root.querySelector(".cc-in");
  ta.value = localStorage.getItem("lw-cc") || "LocalWOW converts text cases";
  function update() {
    localStorage.setItem("lw-cc", ta.value.slice(0, 200000));
    CASES.forEach(([k, , fn]) => { root.querySelector(`[data-k="${k}"] span`).textContent = fn(ta.value).slice(0, 400) || "–"; });
  }
  root.querySelectorAll(".cc-item").forEach(b => b.addEventListener("click", () => {
    const fn = CASES.find(c => c[0] === b.dataset.k)[2];
    window.Color.copy(fn(ta.value), b);
  }));
  ta.addEventListener("input", update);
  update();
  void K;
})();
