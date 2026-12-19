// Time Zone Converter: one moment shown in several time zones, with a 24-hour overview.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const ZONES = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : ["UTC", "Europe/Berlin", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Tokyo", "Australia/Sydney"];
  const DEF = [here, "UTC", "America/New_York", "Asia/Tokyo"].filter((z, i, a) => a.indexOf(z) === i);
  root.innerHTML = `
    <div class="card-panel tz-top">
      <div class="opt"><label>${T("Date and time")}</label><input type="datetime-local" class="cp-input tz-when"></div>
      <div class="opt"><label>${T("in time zone")}</label><select class="tz-from"></select></div>
      <button type="button" class="btn ghost tz-now">${T("Now")}</button>
    </div>
    <div class="tz-list"></div>
    <div class="card-panel tz-addrow">
      <input type="search" class="cp-input tz-search" list="tz-dl" placeholder="${T("Add a city or time zone…")}"><datalist id="tz-dl">${ZONES.map(z => `<option value="${z}">`).join("")}</datalist>
      <button type="button" class="btn primary tz-add">${T("Add")}</button>
    </div>`;
  const $ = s => root.querySelector(s);
  let zones = JSON.parse(localStorage.getItem("lw-tz") || "null") || DEF;
  $(".tz-from").innerHTML = ZONES.concat(ZONES.includes("UTC") ? [] : ["UTC"]).map(z => `<option${z === here ? " selected" : ""}>${z}</option>`).join("");
  const parts = (d, z) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d).map(x => [x.type, x.value]));
  const offset = (d, z) => { const p = parts(d, z); return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(d / 1000) * 1000) / 60000; };
  const offTxt = m => `UTC${m >= 0 ? "+" : "−"}${String(Math.floor(Math.abs(m) / 60)).padStart(2, "0")}:${String(Math.abs(m) % 60).padStart(2, "0")}`;
  function instant() {
    const v = $(".tz-when").value; if (!v) return new Date();
    const [date, time] = v.split("T"), [Y, M, D] = date.split("-").map(Number), [h, m] = time.split(":").map(Number);
    const wall = Date.UTC(Y, M - 1, D, h, m);
    let t = wall;
    for (let i = 0; i < 3; i++) t = wall - offset(new Date(t), $(".tz-from").value) * 60000;
    return new Date(t);
  }
  function render() {
    const d = instant(), base = offset(d, $(".tz-from").value);
    localStorage.setItem("lw-tz", JSON.stringify(zones));
    $(".tz-list").innerHTML = zones.map((z, i) => {
      const off = offset(d, z), p = parts(d, z), hour = +p.hour;
      const day = new Intl.DateTimeFormat(lang, { timeZone: z, weekday: "short", day: "numeric", month: "short" }).format(d);
      const time = new Intl.DateTimeFormat(lang, { timeZone: z, hour: "2-digit", minute: "2-digit" }).format(d);
      const diff = (off - base) / 60;
      const hours = Array.from({ length: 24 }, (_, k) => { const hh = (hour + k - 12 + 48) % 24; return `<span class="tz-h ${hh >= 8 && hh < 18 ? "work" : hh >= 22 || hh < 6 ? "night" : ""}${k === 12 ? " now" : ""}">${hh}</span>`; }).join("");
      return `<div class="card-panel tz-row">
        <div class="tz-name"><b>${K.esc(z.split("/").pop().replace(/_/g, " "))}</b><small>${K.esc(z)} · ${offTxt(off)}${diff ? ` · ${diff > 0 ? "+" : ""}${diff} h` : ""}</small></div>
        <div class="tz-time"><b>${time}</b><small>${day}</small></div>
        <button type="button" class="btn small ghost tz-del" data-i="${i}" aria-label="${T("Remove")}">✕</button>
        <div class="tz-bar">${hours}</div></div>`;
    }).join("");
    root.querySelectorAll(".tz-del").forEach(b => b.addEventListener("click", () => { zones.splice(+b.dataset.i, 1); render(); }));
  }
  function setNow() { const n = new Date(); n.setSeconds(0, 0); $(".tz-from").value = here; $(".tz-when").value = new Date(n - n.getTimezoneOffset() * 60000).toISOString().slice(0, 16); render(); }
  function add() {
    const q = $(".tz-search").value.trim().toLowerCase().replace(/\s+/g, "_");
    const z = ZONES.find(x => x.toLowerCase() === q) || ZONES.find(x => x.toLowerCase().split("/").pop() === q) || ZONES.find(x => x.toLowerCase().includes(q));
    if (!q || !z) { window.Color.toast(T("Time zone not found.")); return; }
    if (!zones.includes(z)) zones.push(z);
    $(".tz-search").value = ""; render();
  }
  $(".tz-when").addEventListener("input", render); $(".tz-from").addEventListener("change", render);
  $(".tz-now").addEventListener("click", setNow); $(".tz-add").addEventListener("click", add);
  $(".tz-search").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); add(); } });
  setNow();
})();
