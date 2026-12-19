// World Clock: analog + digital clocks for chosen time zones, with day/night and offset to local time.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const ZONES = (Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : ["UTC", "Europe/Berlin", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Tokyo", "Asia/Shanghai", "Australia/Sydney"]);
  const DEF = [here, "America/New_York", "Europe/London", "Asia/Tokyo", "Australia/Sydney"];
  let list = JSON.parse(localStorage.getItem("lw-clocks") || "null") || [...new Set(DEF)];
  root.innerHTML = `
    <div class="card-panel cf-bar"><input type="search" class="cp-input wc-q" list="wc-zones" placeholder="${T("Add a city or time zone…")}"><datalist id="wc-zones">${ZONES.map(z => `<option value="${z}">${z.split("/").pop().replace(/_/g, " ")}</option>`).join("")}</datalist>
      <button type="button" class="btn small primary wc-add">+ ${T("Add")}</button><span class="md-sp"></span><label class="check"><input type="checkbox" class="wc-24" ${lang.startsWith("de") ? "checked" : ""}> 24h</label></div>
    <div class="wc-grid"></div>`;
  const $ = s => root.querySelector(s);
  const save = () => localStorage.setItem("lw-clocks", JSON.stringify(list));
  const parts = (tz, d) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d).map(p => [p.type, p.value]));
  const offset = (tz, d) => { const p = parts(tz, d); return (Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(d / 1000) * 1000) / 60000; };
  function build() {
    $(".wc-grid").innerHTML = list.map((tz, i) => `<div class="card-panel wc" data-i="${i}">
      <svg viewBox="0 0 100 100" class="wc-face"><circle cx="50" cy="50" r="47"/>${Array.from({ length: 12 }, (_, k) => `<line x1="50" y1="${k % 3 ? 8 : 6}" x2="50" y2="${k % 3 ? 12 : 15}" transform="rotate(${k * 30} 50 50)"/>`).join("")}
        <line class="h" x1="50" y1="50" x2="50" y2="27"/><line class="m" x1="50" y1="50" x2="50" y2="15"/><line class="s" x1="50" y1="56" x2="50" y2="11"/><circle cx="50" cy="50" r="2.5" class="dot"/></svg>
      <div class="wc-info"><b>${K.esc(tz === here ? T("Local time") : tz.split("/").pop().replace(/_/g, " "))}</b><small>${K.esc(tz)}</small><div class="wc-time"></div><div class="wc-date"></div></div>
      ${tz === here ? "" : `<button type="button" class="wc-x" data-x="${i}" title="${T("Remove")}">✕</button>`}</div>`).join("");
    root.querySelectorAll("[data-x]").forEach(b => b.addEventListener("click", () => { list.splice(+b.dataset.x, 1); save(); build(); }));
    tick();
  }
  function tick() {
    const now = new Date(), me = offset(here, now), h24 = $(".wc-24").checked;
    root.querySelectorAll(".wc").forEach(el => {
      const tz = list[+el.dataset.i], p = parts(tz, now), h = p.hour % 24, mi = +p.minute, s = +p.second;
      el.querySelector(".h").setAttribute("transform", `rotate(${(h % 12) * 30 + mi / 2} 50 50)`);
      el.querySelector(".m").setAttribute("transform", `rotate(${mi * 6 + s / 10} 50 50)`);
      el.querySelector(".s").setAttribute("transform", `rotate(${s * 6} 50 50)`);
      el.classList.toggle("night", h < 6 || h >= 20);
      el.querySelector(".wc-time").textContent = now.toLocaleTimeString(lang, { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: !h24 });
      const dm = offset(tz, now) - me, sign = dm >= 0 ? "+" : "−", ah = Math.abs(dm);
      el.querySelector(".wc-date").textContent = now.toLocaleDateString(lang, { timeZone: tz, weekday: "short", day: "numeric", month: "short" }) + (tz === here ? "" : ` · ${dm ? `${sign}${Math.floor(ah / 60)}${ah % 60 ? ":" + String(ah % 60).padStart(2, "0") : ""} h` : T("same time")}`);
    });
  }
  function add() {
    const q = $(".wc-q").value.trim().toLowerCase().replace(/\s+/g, "_"); if (!q) return;
    const z = ZONES.find(x => x.toLowerCase() === q) || ZONES.find(x => x.toLowerCase().split("/").pop() === q) || ZONES.find(x => x.toLowerCase().includes(q));
    if (!z) { window.Color.toast(T("Time zone not found")); return; }
    if (!list.includes(z)) list.push(z); save(); build(); $(".wc-q").value = "";
  }
  $(".wc-add").addEventListener("click", add); $(".wc-q").addEventListener("keydown", e => { if (e.key === "Enter") add(); });
  $(".wc-24").addEventListener("change", tick);
  if (!list.includes(here)) list.unshift(here);
  build(); setInterval(tick, 1000);
})();
