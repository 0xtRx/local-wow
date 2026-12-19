// Date Calculator: difference between two dates (incl. working days) and adding/subtracting time.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  root.innerHTML = `
    <div class="ik-chips"><button type="button" class="tab-btn active" data-m="diff">${T("Days between two dates")}</button><button type="button" class="tab-btn" data-m="add">${T("Add or subtract days")}</button></div>
    <div class="card-panel dc-diff">
      <div class="ik-fields"><div class="opt"><label>${T("From")}</label><input type="date" class="cp-input dc-a"></div>
        <div class="opt"><label>${T("Until")}</label><input type="date" class="cp-input dc-b"></div></div>
      <label class="check"><input type="checkbox" class="dc-incl"> ${T("Count the end date too")}</label>
      <div class="fn-result dc-out"></div>
    </div>
    <div class="card-panel dc-add" hidden>
      <div class="ik-fields"><div class="opt"><label>${T("Start date")}</label><input type="date" class="cp-input dc-s"></div>
        <div class="opt"><label>${T("Operation")}</label><select class="dc-op"><option value="1">+ ${T("add")}</option><option value="-1">− ${T("subtract")}</option></select></div>
        <div class="opt"><label>${T("Years")}</label><input type="number" class="dc-y" value="0" min="0"></div>
        <div class="opt"><label>${T("Months")}</label><input type="number" class="dc-mo" value="0" min="0"></div>
        <div class="opt"><label>${T("Weeks")}</label><input type="number" class="dc-w" value="0" min="0"></div>
        <div class="opt"><label>${T("Days")}</label><input type="number" class="dc-d" value="30" min="0"></div></div>
      <label class="check"><input type="checkbox" class="dc-wd"> ${T("Count working days only (Mon–Fri) for the days")}</label>
      <div class="fn-result dc-out2"></div>
    </div>`;
  const $ = s => root.querySelector(s);
  const parse = v => { if (!v) return null; const [y, m, d] = v.split("-").map(Number); return new Date(y, m - 1, d); };
  const long = d => d.toLocaleDateString(lang, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const nf = n => n.toLocaleString(lang);
  const dayDiff = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
  function weekdays(a, b) {
    // Mon–Fri between a and b, b exclusive
    const n = dayDiff(a, b); let full = Math.floor(n / 7) * 5, rest = n % 7, dow = a.getDay();
    for (let i = 0; i < rest; i++) { const d = (dow + i) % 7; if (d !== 0 && d !== 6) full++; }
    return full;
  }
  function diff() {
    let a = parse($(".dc-a").value), b = parse($(".dc-b").value);
    if (!a || !b) { $(".dc-out").innerHTML = ""; return; }
    const neg = b < a; if (neg) [a, b] = [b, a];
    const incl = $(".dc-incl").checked ? 1 : 0;
    const end = new Date(b); end.setDate(end.getDate() + incl);
    const days = dayDiff(a, end), wd = weekdays(a, end);
    let y = end.getFullYear() - a.getFullYear(), m = end.getMonth() - a.getMonth(), d = end.getDate() - a.getDate();
    if (d < 0) { m--; d += new Date(end.getFullYear(), end.getMonth(), 0).getDate(); }
    if (m < 0) { y--; m += 12; }
    const ymd = [y && T("{n} years", { n: y }), m && T("{n} months", { n: m }), (d || (!y && !m)) && T("{n} days", { n: d })].filter(Boolean).join(", ");
    $(".dc-out").innerHTML = `<div class="fn-main"><span>${neg ? "−" : ""}${nf(days)}</span><small>${T("days")}</small></div>
      <table class="vm-table">
        <tr><th>${T("Years, months, days")}</th><td>${ymd}</td></tr>
        <tr><th>${T("Weeks")}</th><td>${T("{n} weeks and {d} days", { n: nf(Math.floor(days / 7)), d: days % 7 })}</td></tr>
        <tr><th>${T("Working days (Mon–Fri)")}</th><td>${nf(wd)}</td></tr>
        <tr><th>${T("Weekend days")}</th><td>${nf(days - wd)}</td></tr>
        <tr><th>${T("Hours")}</th><td>${nf(days * 24)}</td></tr>
        <tr><th>${T("Minutes")}</th><td>${nf(days * 1440)}</td></tr>
      </table><p class="hint-line">${T("Public holidays are not taken into account.")}</p>`;
  }
  function add() {
    const s = parse($(".dc-s").value);
    if (!s) { $(".dc-out2").innerHTML = ""; return; }
    const sign = +$(".dc-op").value, r = new Date(s);
    const day = r.getDate();
    r.setDate(1);
    r.setFullYear(r.getFullYear() + sign * (+$(".dc-y").value || 0));
    r.setMonth(r.getMonth() + sign * (+$(".dc-mo").value || 0));
    r.setDate(Math.min(day, new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()));
    r.setDate(r.getDate() + sign * 7 * (+$(".dc-w").value || 0));
    let days = +$(".dc-d").value || 0;
    if ($(".dc-wd").checked) { while (days > 0) { r.setDate(r.getDate() + sign); if (r.getDay() !== 0 && r.getDay() !== 6) days--; } }
    else r.setDate(r.getDate() + sign * days);
    const kw = (() => { const t = new Date(Date.UTC(r.getFullYear(), r.getMonth(), r.getDate())); const dn = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dn); const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - y0) / 864e5 + 1) / 7); })();
    $(".dc-out2").innerHTML = `<div class="fn-main"><span>${r.toLocaleDateString(lang, { year: "numeric", month: "2-digit", day: "2-digit" })}</span><small>${long(r)}</small></div>
      <table class="vm-table"><tr><th>${T("Calendar week")}</th><td>${kw}</td></tr><tr><th>${T("Days from today")}</th><td>${nf(dayDiff(today, r))}</td></tr></table>`;
  }
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => {
    root.querySelectorAll("[data-m]").forEach(x => x.classList.toggle("active", x === b));
    $(".dc-diff").hidden = b.dataset.m !== "diff"; $(".dc-add").hidden = b.dataset.m !== "add";
  }));
  const end = new Date(today.getFullYear(), 11, 31);
  $(".dc-a").value = iso(today); $(".dc-b").value = iso(end > today ? end : new Date(today.getFullYear() + 1, 11, 31)); $(".dc-s").value = iso(today);
  root.querySelectorAll(".dc-diff input").forEach(i => i.addEventListener("input", diff));
  root.querySelectorAll(".dc-add input, .dc-add select").forEach(i => i.addEventListener("input", add));
  diff(); add();
})();
