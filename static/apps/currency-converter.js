// Currency Converter: ECB reference rates, saved by the server so it keeps working offline.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  let names; try { names = new Intl.DisplayNames([lang], { type: "currency" }); } catch (_) { names = { of: c => c }; }
  const st = JSON.parse(localStorage.getItem("lw-fx") || "null") || { amount: "100", from: "EUR", to: "USD", manual: "" };
  let data = null;
  root.innerHTML = `
    <div class="fn-grid">
      <div class="card-panel">
        <div class="opt"><label>${T("Amount")}</label><input type="text" inputmode="decimal" class="fn-big fx-amount"></div>
        <div class="fx-pair">
          <div class="opt"><label>${T("From")}</label><select class="fx-from"></select></div>
          <button type="button" class="btn ghost fx-swap" title="${T("Swap")}">⇄</button>
          <div class="opt"><label>${T("To")}</label><select class="fx-to"></select></div>
        </div>
        <div class="opt"><label>${T("Own rate (optional)")}</label><input type="text" inputmode="decimal" class="fx-manual cp-input">
          <small>${T("Overrides the official rate, e.g. your bank's rate.")}</small></div>
      </div>
      <div class="card-panel fn-result">
        <div class="fx-out"></div>
        <p class="hint-line fx-rate"></p>
        <p class="fx-src"></p>
        <button type="button" class="btn small ghost fx-refresh">${T("Update rates")}</button>
        <h3>${T("Also in")}</h3>
        <div class="fx-list"></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const num = s => { s = String(s).trim().replace(/\s/g, ""); if (/,\d{1,4}$/.test(s) || (s.includes(",") && !s.includes("."))) s = s.replace(/\./g, "").replace(",", "."); else s = s.replace(/,/g, ""); return parseFloat(s); };
  const fmt = (v, c) => { try { return new Intl.NumberFormat(lang, { style: "currency", currency: c, maximumFractionDigits: v < 1 ? 4 : 2 }).format(v); } catch (_) { return `${v.toFixed(2)} ${c}`; } };
  async function load(refresh) {
    $(".fx-src").textContent = T("Loading rates…");
    try {
      const r = await fetch("/api/rates" + (refresh ? "?refresh=1" : ""));
      data = await r.json();
    } catch (_) { data = { rates: {}, offline: true }; }
    const codes = Object.keys(data.rates).sort();
    const opts = codes.map(c => `<option value="${c}">${c} · ${names.of(c) || c}</option>`).join("");
    $(".fx-from").innerHTML = opts; $(".fx-to").innerHTML = opts;
    if (!codes.includes(st.from)) st.from = "EUR";
    if (!codes.includes(st.to)) st.to = codes.includes("USD") ? "USD" : codes[0];
    $(".fx-from").value = st.from; $(".fx-to").value = st.to;
    calc();
  }
  const rate = (a, b) => data.rates[b] / data.rates[a];
  function calc() {
    localStorage.setItem("lw-fx", JSON.stringify(st));
    const src = $(".fx-src");
    if (!data || !Object.keys(data.rates).length) {
      $(".fx-out").innerHTML = "";
      src.className = "fx-src warn";
      src.textContent = T("No exchange rates yet. Connect to the internet once and click 'Update rates', or enter your own rate.");
      if (num(st.manual) > 0) show(num(st.amount) * num(st.manual), num(st.manual));
      return;
    }
    const d = data.date ? new Date(data.date + "T12:00:00").toLocaleDateString(lang, { dateStyle: "long" }) : "?";
    src.className = "fx-src" + (data.offline ? " warn" : "");
    src.textContent = (data.offline ? T("Offline: using the saved rates from {d}.", { d }) : T("Rates of {d} (European Central Bank).", { d }));
    const r = num(st.manual) > 0 ? num(st.manual) : rate(st.from, st.to);
    show(num(st.amount) * r, r);
    const a = num(st.amount);
    $(".fx-list").innerHTML = ["EUR", "USD", "GBP", "CHF", "JPY", "PLN", "CZK", "SEK", "TRY", "CNY"].filter(c => c !== st.from && c !== st.to && data.rates[c])
      .map(c => `<div class="fx-li"><span>${c}</span><b>${Number.isNaN(a) ? "–" : fmt(a * rate(st.from, c), c)}</b></div>`).join("");
  }
  function show(v, r) {
    $(".fx-out").innerHTML = Number.isNaN(v) ? "–" : `<span>${fmt(num(st.amount), st.from)} =</span><b>${fmt(v, st.to)}</b>`;
    $(".fx-rate").textContent = `1 ${st.from} = ${r.toLocaleString(lang, { maximumFractionDigits: 6 })} ${st.to} · 1 ${st.to} = ${(1 / r).toLocaleString(lang, { maximumFractionDigits: 6 })} ${st.from}`
      + (num(st.manual) > 0 ? " · " + T("own rate") : "");
  }
  $(".fx-amount").value = st.amount; $(".fx-manual").value = st.manual;
  $(".fx-amount").addEventListener("input", e => { st.amount = e.target.value; calc(); });
  $(".fx-manual").addEventListener("input", e => { st.manual = e.target.value; calc(); });
  $(".fx-from").addEventListener("change", e => { st.from = e.target.value; st.manual = ""; $(".fx-manual").value = ""; calc(); });
  $(".fx-to").addEventListener("change", e => { st.to = e.target.value; st.manual = ""; $(".fx-manual").value = ""; calc(); });
  $(".fx-swap").addEventListener("click", () => { [st.from, st.to] = [st.to, st.from]; $(".fx-from").value = st.from; $(".fx-to").value = st.to; st.manual = ""; $(".fx-manual").value = ""; calc(); });
  $(".fx-refresh").addEventListener("click", () => load(true));
  load(false);
})();
