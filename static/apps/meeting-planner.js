// Meeting Time Planner: working hours of several time zones side by side.
(() => {
  const { T, esc, lang } = window.LWX;
  const root = document.getElementById("app-root");
  const ZONES = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : ["Europe/Berlin", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Tokyo", "Asia/Kolkata", "Australia/Sydney"];
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let zones = JSON.parse(localStorage.getItem("lw-mp") || "null") || [here, "Europe/London", "America/New_York"].filter((z, i, a) => a.indexOf(z) === i);
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-row"><input type="date" class="mp-date"><input type="search" class="mp-add" list="mp-zones" placeholder="${T("Add a city or time zone…")}">
      <datalist id="mp-zones">${ZONES.map(z => `<option value="${z}">`).join("")}</datalist>
      <label class="x-lbl">${T("Working hours")}</label><input type="number" class="mp-ws" value="9" min="0" max="23" style="width:70px"> – <input type="number" class="mp-we" value="17" min="1" max="24" style="width:70px"></div>
    <div class="card-panel x-scroll"><div class="mp-grid"></div></div>
    <div class="card-panel x-stack mp-pick" hidden></div>
    <div class="x-row"><span class="mp-leg ok"></span>${T("working hours")}<span class="mp-leg mid"></span>${T("early or late")}<span class="mp-leg night"></span>${T("night")}</div></div>`;
  const $ = s => root.querySelector(s);
  const today = new Date(); $(".mp-date").value = today.toISOString().slice(0, 10);
  function offsetMin(zone, date) {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date);
    const g = t => +p.find(x => x.type === t).value;
    return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - date.getTime()) / 60000;
  }
  let pick = null;
  function render() {
    localStorage.setItem("lw-mp", JSON.stringify(zones));
    const [y, m, d] = $(".mp-date").value.split("-").map(Number), ws = +$(".mp-ws").value, we = +$(".mp-we").value;
    const base = new Date(Date.UTC(y, m - 1, d) - offsetMin(zones[0], new Date(Date.UTC(y, m - 1, d, 12))) * 60000);
    const hours = [...Array(24)].map((_, h) => new Date(base.getTime() + h * 3600000));
    $(".mp-grid").innerHTML = zones.map((z, zi) => {
      const city = z.split("/").pop().replace(/_/g, " "), off = offsetMin(z, hours[12]) / 60;
      return `<div class="mp-row"><div class="mp-zone"><b>${esc(city)}</b><small>${esc(z)} · UTC${off >= 0 ? "+" : ""}${off}</small>${zi ? `<button class="x-icon-btn danger" data-rm="${zi}">✕</button>` : ""}</div>
        ${hours.map((t, hi) => { const loc = new Date(t.getTime() + offsetMin(z, t) * 60000), h = loc.getUTCHours(), cls = h >= ws && h < we ? "ok" : (h >= 7 && h < ws) || (h >= we && h < 22) ? "mid" : "night";
          return `<button type="button" class="mp-cell ${cls}${pick === hi ? " sel" : ""}${loc.getUTCDate() !== d && zi ? " other" : ""}" data-h="${hi}" title="${loc.toISOString().slice(0, 10)}">${String(h).padStart(2, "0")}${h === 0 ? `<small>${loc.toLocaleDateString(lang, { timeZone: "UTC", day: "numeric", month: "short" })}</small>` : ""}</button>`; }).join("")}</div>`;
    }).join("");
    const good = hours.map((t, hi) => zones.every(z => { const h = new Date(t.getTime() + offsetMin(z, t) * 60000).getUTCHours(); return h >= ws && h < we; }) ? hi : -1).filter(x => x >= 0);
    if (pick == null && good.length) pick = good[0];
    if (pick != null) {
      const t = hours[pick];
      $(".mp-pick").hidden = false;
      $(".mp-pick").innerHTML = `<h3>${T("Selected time")}</h3><div class="x-stats">${zones.map(z => `<div class="x-stat"><b>${t.toLocaleTimeString(lang, { timeZone: z, hour: "2-digit", minute: "2-digit" })}</b><span>${esc(z.split("/").pop().replace(/_/g, " "))} · ${t.toLocaleDateString(lang, { timeZone: z, weekday: "short", day: "numeric", month: "short" })}</span></div>`).join("")}</div>
        <p class="hint-line">${good.length ? T("{n} hours fit everyone's working hours.", { n: good.length }) : T("No hour fits everyone's working hours. The yellow hours are the next best choice.")}</p>
        <div class="x-row"><button type="button" class="btn ghost small mp-copy">${T("Copy times")}</button><a class="btn primary small" href="/tool/ics-creator#start=${encodeURIComponent(t.toISOString())}">${T("Create a calendar invite")}</a></div>`;
      $(".mp-copy").onclick = () => window.Color.copy(zones.map(z => `${z.split("/").pop().replace(/_/g, " ")}: ${t.toLocaleString(lang, { timeZone: z, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`).join("\n"));
    }
  }
  $(".mp-add").addEventListener("change", e => { const z = ZONES.find(x => x.toLowerCase() === e.target.value.toLowerCase()) || ZONES.find(x => x.toLowerCase().includes(e.target.value.toLowerCase().replace(/ /g, "_"))); if (z && !zones.includes(z)) { zones.push(z); render(); } e.target.value = ""; });
  root.addEventListener("click", e => { const c = e.target.closest("[data-h]"); if (c) { pick = +c.dataset.h; render(); } if (e.target.dataset.rm) { zones.splice(+e.target.dataset.rm, 1); render(); } });
  [".mp-date", ".mp-ws", ".mp-we"].forEach(s => $(s).addEventListener("input", () => { pick = null; render(); }));
  render();
})();
