// Age Calculator: exact age, totals, weekday of birth, next birthday and a few fun facts.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  root.innerHTML = `
    <div class="card-panel"><div class="ik-fields">
      <div class="opt"><label>${T("Date of birth")}</label><input type="date" class="ag-b" value="1995-06-15"></div>
      <div class="opt"><label>${T("Age on")}</label><input type="date" class="ag-on" value="${iso(new Date())}"></div></div></div>
    <div class="ag-out"></div>`;
  const $ = s => root.querySelector(s);
  const nf = n => n.toLocaleString(lang);
  function diff(a, b) {
    let y = b.getFullYear() - a.getFullYear(), m = b.getMonth() - a.getMonth(), d = b.getDate() - a.getDate();
    if (d < 0) { m--; d += new Date(b.getFullYear(), b.getMonth(), 0).getDate(); }
    if (m < 0) { y--; m += 12; }
    return { y, m, d };
  }
  function run() {
    const b = new Date($(".ag-b").value + "T00:00"), on = new Date($(".ag-on").value + "T00:00");
    if (isNaN(b) || isNaN(on)) return;
    if (on < b) { $(".ag-out").innerHTML = `<div class="card-panel"><p class="sn-err">${T("The date of birth is after the other date.")}</p></div>`; return; }
    const { y, m, d } = diff(b, on), days = Math.round((on - b) / 864e5);
    let next = new Date(on.getFullYear(), b.getMonth(), b.getDate()); if (next < on) next = new Date(on.getFullYear() + 1, b.getMonth(), b.getDate());
    const left = Math.round((next - on) / 864e5), nd = diff(on, next);
    const zod = [[1, 20, "♑", "Capricorn", "Steinbock"], [2, 19, "♒", "Aquarius", "Wassermann"], [3, 21, "♓", "Pisces", "Fische"], [4, 20, "♈", "Aries", "Widder"], [5, 21, "♉", "Taurus", "Stier"], [6, 21, "♊", "Gemini", "Zwillinge"], [7, 23, "♋", "Cancer", "Krebs"], [8, 23, "♌", "Leo", "Löwe"], [9, 23, "♍", "Virgo", "Jungfrau"], [10, 23, "♎", "Libra", "Waage"], [11, 22, "♏", "Scorpio", "Skorpion"], [12, 22, "♐", "Sagittarius", "Schütze"], [13, 0, "♑", "Capricorn", "Steinbock"]];
    const z = zod.find(([mo, dd]) => b.getMonth() + 1 < mo || (b.getMonth() + 1 === mo && b.getDate() < dd));
    $(".ag-out").innerHTML = `
      <div class="card-panel ag-hero"><div class="ag-big"><b>${y}</b><span>${T("years")}</span><b>${m}</b><span>${T("months")}</span><b>${d}</b><span>${T("days")}</span></div>
        <p>${T("Born on a {d}", { d: b.toLocaleDateString(lang, { weekday: "long" }) })}</p></div>
      <div class="ag-grid">
        <div class="card-panel"><small>${T("Next birthday")}</small><b>${left === 0 ? "🎉 " + T("Today!") : T("in {n} days", { n: nf(left) })}</b><span>${next.toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · ${T("turns {n}", { n: y + (left === 0 ? 0 : 1) })}</span>${left ? `<span>${nd.m} ${T("months")}, ${nd.d} ${T("days")}</span>` : ""}</div>
        <div class="card-panel"><small>${T("Total")}</small><b>${nf(y * 12 + m)} ${T("months")}</b><span>${nf(Math.floor(days / 7))} ${T("weeks")} · ${nf(days)} ${T("days")}</span><span>${nf(days * 24)} ${T("hours")}</span></div>
        <div class="card-panel"><small>${T("Star sign")}</small><b>${z[2]} ${lang.startsWith("de") ? z[4] : z[3]}</b><span>${T("Chinese zodiac")}: ${["🐀", "🐂", "🐅", "🐇", "🐉", "🐍", "🐎", "🐐", "🐒", "🐓", "🐕", "🐖"][((b.getFullYear() - 4) % 12 + 12) % 12]}</span></div>
        <div class="card-panel"><small>${T("Fun facts")}</small><span>${T("About {n} heartbeats", { n: nf(Math.round(days * 24 * 60 * 75 / 1e6)) + " " + T("million") })}</span><span>${T("About {n} nights of sleep", { n: nf(days) })}</span><span>${T("{n} trips around the sun", { n: y })}</span></div>
      </div>`;
  }
  root.querySelectorAll("input").forEach(i => i.addEventListener("input", run));
  run();
})();
