// VAT calculator (Umsatzsteuerrechner): net <-> gross with any rate.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const RATES = [["19", "19 %"], ["7", "7 %"], ["20", "20 % (AT)"], ["8.1", "8,1 % (CH)"], ["0", "0 %"]];
  const st = JSON.parse(localStorage.getItem("lw-vat") || "null") || { amount: "100", dir: "net", rate: "19", cur: "EUR" };
  root.innerHTML = `
    <div class="fn-grid">
      <div class="card-panel">
        <div class="ik-chips fn-dir">
          <button type="button" class="tab-btn" data-d="net">${T("Net → gross (add VAT)")}</button>
          <button type="button" class="tab-btn" data-d="gross">${T("Gross → net (remove VAT)")}</button>
        </div>
        <div class="opt fn-amount"><label class="fn-amount-l"></label>
          <div class="fn-in"><input type="text" inputmode="decimal" class="fn-big vat-amount"><select class="vat-cur">
            ${["EUR", "CHF", "USD", "GBP"].map(c => `<option>${c}</option>`).join("")}</select></div></div>
        <div class="opt"><label>${T("VAT rate")}</label>
          <div class="ik-chips vat-rates">${RATES.map(([v, l]) => `<button type="button" class="tab-btn" data-r="${v}">${l}</button>`).join("")}
            <span class="fn-custom"><input type="text" inputmode="decimal" class="vat-rate"> %</span></div></div>
      </div>
      <div class="card-panel fn-result">
        <div class="fn-line"><span>${T("Net amount")}</span><b class="r-net"></b><button type="button" class="fn-copy" data-k="net">⧉</button></div>
        <div class="fn-line"><span class="r-vat-l"></span><b class="r-vat"></b><button type="button" class="fn-copy" data-k="vat">⧉</button></div>
        <div class="fn-line total"><span>${T("Gross amount")}</span><b class="r-gross"></b><button type="button" class="fn-copy" data-k="gross">⧉</button></div>
        <p class="hint-line fn-formula"></p>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const num = s => { s = String(s).trim().replace(/\s/g, ""); if (/,\d{1,2}$/.test(s) || (s.includes(",") && !s.includes("."))) s = s.replace(/\./g, "").replace(",", "."); else s = s.replace(/,/g, ""); return parseFloat(s); };
  const money = v => new Intl.NumberFormat(lang, { style: "currency", currency: st.cur }).format(v);
  const plain = v => new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
  let res = {};
  function calc() {
    localStorage.setItem("lw-vat", JSON.stringify(st));
    root.querySelectorAll(".fn-dir .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.d === st.dir));
    root.querySelectorAll(".vat-rates .tab-btn").forEach(b => b.classList.toggle("active", num(b.dataset.r) === num(st.rate)));
    $(".fn-amount-l").textContent = st.dir === "net" ? T("Net amount") : T("Gross amount");
    const a = num(st.amount), r = num(st.rate) / 100;
    if (Number.isNaN(a) || Number.isNaN(r)) { ["net", "vat", "gross"].forEach(k => { $(".r-" + k).textContent = "–"; }); return; }
    const round = x => Math.round((x + Number.EPSILON) * 100) / 100;
    res = st.dir === "net" ? { net: round(a), vat: round(a * r), gross: round(a + round(a * r)) } : { gross: round(a), net: round(a / (1 + r)), vat: round(a - round(a / (1 + r))) };
    $(".r-net").textContent = money(res.net); $(".r-vat").textContent = money(res.vat); $(".r-gross").textContent = money(res.gross);
    $(".r-vat-l").textContent = T("VAT ({r} %)", { r: plain(num(st.rate)).replace(/[.,]00$/, "") });
    $(".fn-formula").textContent = st.dir === "net" ? T("Gross = net × (1 + rate)") : T("Net = gross ÷ (1 + rate)");
  }
  $(".vat-amount").value = st.amount; $(".vat-rate").value = st.rate; $(".vat-cur").value = st.cur;
  $(".vat-amount").addEventListener("input", e => { st.amount = e.target.value; calc(); });
  $(".vat-rate").addEventListener("input", e => { st.rate = e.target.value; calc(); });
  $(".vat-cur").addEventListener("change", e => { st.cur = e.target.value; calc(); });
  root.querySelectorAll(".fn-dir .tab-btn").forEach(b => b.addEventListener("click", () => { st.dir = b.dataset.d; calc(); }));
  root.querySelectorAll(".vat-rates .tab-btn").forEach(b => b.addEventListener("click", () => { st.rate = b.dataset.r; $(".vat-rate").value = b.dataset.r; calc(); }));
  root.querySelectorAll(".fn-copy").forEach(b => b.addEventListener("click", () => window.Color.copy(plain(res[b.dataset.k]), b)));
  calc();
})();
