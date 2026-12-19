// Percentage Calculator: the common percentage questions, each answered live.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const inp = (c, v) => `<input type="text" inputmode="decimal" class="pc-in ${c}" value="${v}">`;
  const CARDS = [
    ["of", T("What is {a} % of {b}?"), ["10", "250"]],
    ["is", T("{a} is what percent of {b}?"), ["30", "120"]],
    ["change", T("Change from {a} to {b}"), ["80", "100"]],
    ["plus", T("{a} plus {b} %"), ["100", "19"]],
    ["minus", T("{a} minus {b} %"), ["100", "25"]],
    ["base", T("{a} is {b} % of what?"), ["50", "20"]],
  ];
  root.innerHTML = `<div class="pc-grid">${CARDS.map(([k, label, [a, b]]) => `<div class="card-panel pc-card" data-k="${k}">
      <p class="pc-q">${label.replace("{a}", inp("pc-a", a)).replace("{b}", inp("pc-b", b))}</p>
      <div class="pc-res"><b></b><button type="button" class="fn-copy" aria-label="${T("Copy")}">⧉</button></div><small class="pc-how"></small></div>`).join("")}</div>`;
  const num = s => { s = String(s).trim().replace(/\s|%/g, ""); if (/,/.test(s) && (lang === "de" || !/\./.test(s))) s = s.replace(/\./g, "").replace(",", "."); else s = s.replace(/,/g, ""); return s === "" ? NaN : Number(s); };
  const f = (v, d = 4) => Number.isFinite(v) ? new Intl.NumberFormat(lang, { maximumFractionDigits: d }).format(v) : "–";
  function calc(card) {
    const a = num(card.querySelector(".pc-a").value), b = num(card.querySelector(".pc-b").value);
    let r, how, unit = "";
    switch (card.dataset.k) {
      case "of": r = a / 100 * b; how = `${f(a)} ÷ 100 × ${f(b)}`; break;
      case "is": r = a / b * 100; unit = " %"; how = `${f(a)} ÷ ${f(b)} × 100`; break;
      case "change": r = (b - a) / Math.abs(a) * 100; unit = " %"; how = `(${f(b)} − ${f(a)}) ÷ ${f(Math.abs(a))} × 100 · ${T("difference")}: ${f(b - a)}`; break;
      case "plus": r = a * (1 + b / 100); how = `${f(a)} × ${f(1 + b / 100)} · ${T("added")}: ${f(a * b / 100)}`; break;
      case "minus": r = a * (1 - b / 100); how = `${f(a)} × ${f(1 - b / 100)} · ${T("removed")}: ${f(a * b / 100)}`; break;
      case "base": r = a / b * 100; how = `${f(a)} ÷ ${f(b)} × 100`; break;
    }
    const ok = Number.isFinite(r);
    const sign = card.dataset.k === "change" && ok && r > 0 ? "+" : "";
    card.querySelector(".pc-res b").textContent = ok ? sign + f(r) + unit : "–";
    card.querySelector(".pc-res b").dataset.v = ok ? f(r) : "";
    card.querySelector(".pc-res b").className = card.dataset.k === "change" && ok ? (r > 0 ? "up" : r < 0 ? "down" : "") : "";
    card.querySelector(".pc-how").textContent = ok ? how : "";
  }
  root.querySelectorAll(".pc-card").forEach(c => {
    c.querySelectorAll("input").forEach(i => i.addEventListener("input", () => calc(c)));
    c.querySelector(".fn-copy").addEventListener("click", e => window.Color.copy(c.querySelector(".pc-res b").dataset.v, e.target));
    calc(c);
  });
})();
