// Cron Expression Helper: explain a 5-field cron line and list the next runs (local time).
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const PRESETS = [["*/5 * * * *", T("Every 5 minutes")], ["0 * * * *", T("Every hour")], ["0 9 * * 1-5", T("Weekdays at 9:00")], ["30 2 * * *", T("Daily at 2:30")],
    ["0 0 1 * *", T("Monthly on the 1st")], ["0 18 * * 5", T("Fridays at 18:00")], ["@reboot", "@reboot"]];
  const FIELDS = [["minute", 0, 59], ["hour", 0, 23], ["day", 1, 31], ["month", 1, 12], ["weekday", 0, 6]];
  const NAMES = { month: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], weekday: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] };
  const MACROS = { "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *" };
  root.innerHTML = `
    <div class="card-panel">
      <input type="text" class="cr-in fn-big" spellcheck="false">
      <div class="cr-labels">${[T("minute"), T("hour"), T("day (month)"), T("month"), T("day (week)")].map(l => `<span>${l}</span>`).join("")}</div>
      <div class="ik-chips">${PRESETS.map(([e, l]) => `<button type="button" class="tab-btn cr-p" data-e="${e}">${l}</button>`).join("")}</div>
      <p class="cr-text"></p>
    </div>
    <div class="card-panel"><h3>${T("Next runs")}</h3><ol class="cr-next"></ol>
      <table class="vm-table">${[["*", T("every value")], [",", T("list, e.g. 1,15")], ["-", T("range, e.g. 1-5")], ["/", T("step, e.g. */10")], ["MON-FRI / JAN-DEC", T("names work too")]]
        .map(([a, b]) => `<tr><th><code>${K.esc(a)}</code></th><td>${b}</td></tr>`).join("")}</table></div>`;
  const $ = s => root.querySelector(s);
  $(".cr-in").value = localStorage.getItem("lw-cron") || "0 9 * * 1-5";
  function field(src, [name, min, max]) {
    const out = new Set();
    for (const part of src.toLowerCase().split(",")) {
      let [range, step] = part.split("/");
      step = step === undefined ? 1 : +step;
      if (!(step >= 1)) throw T("Invalid step in {f}", { f: T(name) });
      const val = v => { const i = (NAMES[name] || []).indexOf(v); const n = i >= 0 ? i + (name === "month" ? 1 : 0) : +v; if (!Number.isInteger(n)) throw T("Invalid value '{v}' in {f}", { v, f: T(name) }); return name === "weekday" && n === 7 ? 0 : n; };
      let a, b;
      if (range === "*") { a = min; b = max; } else if (range.includes("-")) { [a, b] = range.split("-").map(val); } else { a = val(range); b = step > 1 ? max : a; }
      if (a < min || b > max || a > b) throw T("The {f} must be between {a} and {b}", { f: T(name), a: min, b: max });
      for (let i = a; i <= b; i += step) out.add(i);
    }
    return out;
  }
  function parse(expr) {
    expr = expr.trim().toLowerCase();
    if (MACROS[expr]) expr = MACROS[expr];
    const parts = expr.split(/\s+/);
    if (parts.length !== 5) throw T("A cron expression has 5 fields: minute hour day month weekday.");
    return { sets: parts.map((p, i) => field(p, FIELDS[i])), raw: parts };
  }
  function describe(c) {
    const [mi, h, d, mo, wd] = c.raw;
    const lst = (src, f, names) => src === "*" ? null : [...field(src, f)].map(x => names ? names(x) : x).join(", ");
    const dayName = i => new Date(2023, 0, 1 + i).toLocaleDateString(lang, { weekday: "long" });
    const monName = i => new Date(2023, i - 1, 1).toLocaleDateString(lang, { month: "long" });
    let time;
    if (/^\d+$/.test(mi) && /^\d+$/.test(h)) time = T("at {t}", { t: `${h.padStart(2, "0")}:${mi.padStart(2, "0")}` });
    else if (mi.startsWith("*/") && h === "*") time = T("every {n} minutes", { n: mi.slice(2) });
    else if (mi === "*" && h === "*") time = T("every minute");
    else if (/^\d+$/.test(mi) && h === "*") time = T("every hour at minute {m}", { m: mi });
    else time = T("at minute {m} past hour {h}", { m: lst(mi, FIELDS[0]) ?? "*", h: lst(h, FIELDS[1]) ?? "*" });
    const parts = [time];
    if (d !== "*") parts.push(T("on day {d} of the month", { d: lst(d, FIELDS[2]) }));
    if (wd !== "*") parts.push((d !== "*" ? T("or") + " " : "") + T("on {d}", { d: lst(wd, FIELDS[4], dayName) }));
    if (mo !== "*") parts.push(T("in {m}", { m: lst(mo, FIELDS[3], monName) }));
    return parts.join(", ");
  }
  function next(c, n) {
    const [mi, h, d, mo, wd] = c.sets, out = [];
    const anyD = c.raw[2] === "*", anyW = c.raw[4] === "*";
    const t = new Date(); t.setSeconds(0, 0); t.setMinutes(t.getMinutes() + 1);
    for (let guard = 0; out.length < n && guard < 600000; guard++) {
      if (!mo.has(t.getMonth() + 1)) { t.setMonth(t.getMonth() + 1, 1); t.setHours(0, 0, 0, 0); continue; }
      const dayOk = anyD && anyW ? true : anyD ? wd.has(t.getDay()) : anyW ? d.has(t.getDate()) : (d.has(t.getDate()) || wd.has(t.getDay()));
      if (!dayOk) { t.setDate(t.getDate() + 1); t.setHours(0, 0, 0, 0); continue; }
      if (!h.has(t.getHours())) { t.setHours(t.getHours() + 1, 0, 0, 0); continue; }
      if (!mi.has(t.getMinutes())) { t.setMinutes(t.getMinutes() + 1); continue; }
      out.push(new Date(t)); t.setMinutes(t.getMinutes() + 1);
    }
    return out;
  }
  function run() {
    const v = $(".cr-in").value;
    localStorage.setItem("lw-cron", v);
    root.querySelectorAll(".cr-p").forEach(b => b.classList.toggle("active", b.dataset.e === v.trim()));
    if (v.trim() === "@reboot") { $(".cr-text").className = "cr-text"; $(".cr-text").textContent = T("Runs once when the computer starts."); $(".cr-next").innerHTML = ""; return; }
    try {
      const c = parse(v);
      const txt = describe(c);
      $(".cr-text").className = "cr-text ok"; $(".cr-text").textContent = txt[0].toUpperCase() + txt.slice(1) + ".";
      const runs = next(c, 8);
      if (!runs.length) $(".cr-text").textContent += " " + T("This date never occurs, so it never runs.");
      $(".cr-next").innerHTML = runs.map(d => `<li>${d.toLocaleString(lang, { weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</li>`).join("");
    } catch (e) { $(".cr-text").className = "cr-text error-line"; $(".cr-text").textContent = String(e); $(".cr-next").innerHTML = ""; }
  }
  $(".cr-in").addEventListener("input", run);
  root.querySelectorAll(".cr-p").forEach(b => b.addEventListener("click", () => { $(".cr-in").value = b.dataset.e; run(); }));
  run();
})();
