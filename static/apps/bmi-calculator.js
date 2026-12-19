// BMI Calculator: WHO adult categories, metric or imperial, with healthy weight range.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const CATS = [[16, T("Severely underweight"), "#4c84f0"], [18.5, T("Underweight"), "#1abc9c"], [25, T("Normal weight"), "#9bc139"], [30, T("Overweight"), "#e6b450"], [35, T("Obesity class I"), "#f2711c"], [40, T("Obesity class II"), "#e5534b"], [99, T("Obesity class III"), "#c2418f"]];
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <div class="ik-chips"><button type="button" class="tab-btn active" data-u="m">${T("Metric")}</button><button type="button" class="tab-btn" data-u="i">${T("Imperial")}</button></div>
        <div class="ik-fields bm-m">
          <div class="opt"><label>${T("Height")} (cm)</label><input type="number" class="bm-cm" value="178" min="50" max="260"></div>
          <div class="opt"><label>${T("Weight")} (kg)</label><input type="number" class="bm-kg" value="75" min="10" max="400" step="0.1"></div>
        </div>
        <div class="ik-fields bm-i" hidden>
          <div class="opt"><label>${T("Height")} (ft)</label><input type="number" class="bm-ft" value="5" min="1" max="8"></div>
          <div class="opt"><label>(in)</label><input type="number" class="bm-in" value="10" min="0" max="11.9" step="0.1"></div>
          <div class="opt"><label>${T("Weight")} (lb)</label><input type="number" class="bm-lb" value="165" min="20" max="900" step="0.1"></div>
        </div>
      </div>
      <div class="card-panel bm-res">
        <small>${T("Your BMI")}</small><div class="rp-big bm-v">–</div><div class="bm-cat"></div>
        <div class="bm-scale">${CATS.map((c, i) => `<i style="background:${c[2]};flex:${[2.5, 2.5, 6.5, 5, 5, 5, 2][i]}"></i>`).join("")}<b class="bm-ptr"></b></div>
        <div class="bm-ticks">${[16, 18.5, 25, 30, 35, 40].map(v => `<span style="left:${(v - 13.5) / 28.5 * 100}%">${v.toLocaleString(document.documentElement.lang)}</span>`).join("")}</div>
        <p class="bm-range"></p>
        <p class="hint-line">${T("BMI is a rough guide for adults. It doesn't tell muscle from fat and isn't meant for children, pregnancy or athletes.")}</p>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  let unit = "m";
  const fmt = n => n.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 });
  function run() {
    const h = unit === "m" ? +$(".bm-cm").value / 100 : ((+$(".bm-ft").value || 0) * 12 + (+$(".bm-in").value || 0)) * 0.0254;
    const w = unit === "m" ? +$(".bm-kg").value : +$(".bm-lb").value * 0.45359237;
    if (!(h > 0.5 && w > 5)) { $(".bm-v").textContent = "–"; return; }
    const bmi = Math.floor(w / (h * h) * 10) / 10, cat = CATS.find(c => bmi < c[0]);
    $(".bm-v").textContent = fmt(bmi); $(".bm-v").style.color = cat[2];
    $(".bm-cat").textContent = cat[1]; $(".bm-cat").style.color = cat[2];
    $(".bm-ptr").style.left = Math.min(100, Math.max(0, (bmi - 13.5) / (42 - 13.5) * 100)) + "%";
    const lo = 18.5 * h * h, hi = 24.9 * h * h, u = unit === "m" ? "kg" : "lb", k = unit === "m" ? 1 : 1 / 0.45359237;
    $(".bm-range").textContent = T("Normal weight for your height: {a} – {b} {u}", { a: fmt(lo * k), b: fmt(hi * k), u });
  }
  root.querySelectorAll("[data-u]").forEach(b => b.addEventListener("click", () => { unit = b.dataset.u; root.querySelectorAll("[data-u]").forEach(x => x.classList.toggle("active", x === b)); $(".bm-m").hidden = unit !== "m"; $(".bm-i").hidden = unit !== "i"; run(); }));
  root.querySelectorAll("input").forEach(i => i.addEventListener("input", run));
  run();
})();
