// Timestamp Converter: Unix seconds/milliseconds <-> dates in any time zone.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = (Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : [here, "UTC", "Europe/Berlin", "America/New_York", "Asia/Tokyo"]);
  root.innerHTML = `
    <div class="card-panel ts-now"><span>${T("Now")}</span><b class="ts-live"></b><button type="button" class="btn small ghost ts-use">${T("Use")}</button></div>
    <div class="tx-grid">
      <div class="card-panel"><h3>${T("Timestamp → date")}</h3>
        <input type="text" class="fn-big ts-in" inputmode="numeric" spellcheck="false">
        <p class="hint-line ts-unit"></p>
        <div class="opt"><label>${T("Time zone")}</label><select class="ts-zone">${["UTC", ...zones.filter(z => z !== "UTC")].map(z => `<option${z === here ? " selected" : ""}>${z}</option>`).join("")}</select></div>
        <table class="vm-table ts-out"></table>
      </div>
      <div class="card-panel"><h3>${T("Date → timestamp")}</h3>
        <input type="datetime-local" step="1" class="cp-input ts-date">
        <p class="hint-line">${T("Interpreted in the time zone on the left.")}</p>
        <table class="vm-table ts-out2"></table>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const row = (k, v) => `<tr><th>${k}</th><td><code>${K.esc(v)}</code> <button type="button" class="fn-copy" data-v="${K.esc(v)}">⧉</button></td></tr>`;
  const bind = el => el.querySelectorAll(".fn-copy").forEach(b => b.addEventListener("click", () => window.Color.copy(b.dataset.v, b)));
  function rel(ms) {
    const s = (ms - Date.now()) / 1000, a = Math.abs(s);
    const [v, u] = a < 60 ? [s, "second"] : a < 3600 ? [s / 60, "minute"] : a < 86400 ? [s / 3600, "hour"] : a < 2592000 ? [s / 86400, "day"] : a < 31536000 ? [s / 2592000, "month"] : [s / 31536000, "year"];
    return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(Math.round(v), u);
  }
  function fromTs() {
    const raw = $(".ts-in").value.trim();
    if (!raw) { $(".ts-out").innerHTML = ""; return; }
    let n = Number(raw), unit;
    if (!Number.isFinite(n)) { const d = Date.parse(raw); if (Number.isNaN(d)) { $(".ts-unit").textContent = T("Not a number or date."); $(".ts-out").innerHTML = ""; return; } n = d; unit = "ISO"; }
    else if (Math.abs(n) > 1e14) { n = n / 1000; unit = T("microseconds"); }
    else if (Math.abs(n) > 1e11) unit = T("milliseconds");
    else { n = n * 1000; unit = T("seconds"); }
    $(".ts-unit").textContent = T("Detected: {u}", { u: unit });
    const d = new Date(n), z = $(".ts-zone").value;
    const fmt = new Intl.DateTimeFormat(lang, { timeZone: z, dateStyle: "full", timeStyle: "long" }).format(d);
    $(".ts-out").innerHTML = row(T("Date"), fmt) + row("ISO 8601 (UTC)", d.toISOString()) + row("RFC 2822", d.toUTCString()) +
      row(T("Seconds"), String(Math.floor(n / 1000))) + row(T("Milliseconds"), String(Math.round(n))) + row(T("Relative"), rel(n));
    bind($(".ts-out"));
  }
  function toTs() {
    const v = $(".ts-date").value;
    if (!v) { $(".ts-out2").innerHTML = ""; return; }
    const z = $(".ts-zone").value;
    // find the UTC instant whose wall time in zone z equals v
    const [date, time] = v.split("T"), [Y, M, D] = date.split("-").map(Number), [h, m, s = 0] = time.split(":").map(Number);
    let guess = Date.UTC(Y, M - 1, D, h, m, s);
    for (let i = 0; i < 3; i++) {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(new Date(guess)).map(x => [x.type, x.value]));
      const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
      guess += Date.UTC(Y, M - 1, D, h, m, s) - wall;
    }
    $(".ts-out2").innerHTML = row(T("Seconds"), String(Math.floor(guess / 1000))) + row(T("Milliseconds"), String(guess)) + row("ISO 8601 (UTC)", new Date(guess).toISOString());
    bind($(".ts-out2"));
  }
  const tick = () => { $(".ts-live").textContent = Math.floor(Date.now() / 1000); };
  setInterval(tick, 1000); tick();
  $(".ts-use").addEventListener("click", () => { $(".ts-in").value = Math.floor(Date.now() / 1000); fromTs(); });
  $(".ts-in").addEventListener("input", fromTs);
  $(".ts-zone").addEventListener("change", () => { fromTs(); toTs(); });
  $(".ts-date").addEventListener("input", toTs);
  $(".ts-in").value = Math.floor(Date.now() / 1000);
  const now = new Date(); now.setSeconds(0, 0);
  $(".ts-date").value = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  fromTs(); toTs();
})();
