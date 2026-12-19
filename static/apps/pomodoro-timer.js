// Pomodoro Timer: focus / short break / long break with a ring, sound, notifications and a session log.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const S = Object.assign({ work: 25, short: 5, long: 15, every: 4, auto: false, sound: true }, JSON.parse(localStorage.getItem("lw-pomo") || "{}"));
  const MODES = { work: T("Focus"), short: T("Short break"), long: T("Long break") };
  root.innerHTML = `
    <div class="pm">
      <div class="card-panel pm-main">
        <div class="ik-chips pm-modes">${Object.entries(MODES).map(([k, l]) => `<button type="button" class="tab-btn" data-m="${k}">${l}</button>`).join("")}</div>
        <div class="pm-ring"><svg viewBox="0 0 220 220"><circle cx="110" cy="110" r="100" class="pm-track"/><circle cx="110" cy="110" r="100" class="pm-bar"/></svg>
          <div class="pm-time">25:00</div><div class="pm-round"></div></div>
        <div class="pm-ctrl"><button type="button" class="btn primary pm-go">${T("Start")}</button><button type="button" class="btn ghost pm-reset">${T("Reset")}</button><button type="button" class="btn ghost pm-skip">${T("Skip")}</button></div>
      </div>
      <div class="card-panel">
        <h3>${T("Settings")}</h3>
        <div class="ik-fields">
          <div class="opt"><label>${T("Focus (minutes)")}</label><input type="number" min="1" max="180" data-s="work"></div>
          <div class="opt"><label>${T("Short break (minutes)")}</label><input type="number" min="1" max="60" data-s="short"></div>
          <div class="opt"><label>${T("Long break (minutes)")}</label><input type="number" min="1" max="120" data-s="long"></div>
          <div class="opt"><label>${T("Long break after (rounds)")}</label><input type="number" min="2" max="12" data-s="every"></div>
        </div>
        <label class="check"><input type="checkbox" data-s="auto"> ${T("Start the next phase automatically")}</label>
        <label class="check"><input type="checkbox" data-s="sound"> ${T("Sound at the end")}</label>
        <button type="button" class="btn small ghost pm-notify">${T("Allow desktop notifications")}</button>
        <h3>${T("Today")}</h3><p class="pm-today"></p>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  let mode = "work", left = S.work * 60, total = left, running = false, endAt = 0, round = 1, tick = null;
  const today = () => new Date().toISOString().slice(0, 10);
  const log = JSON.parse(localStorage.getItem("lw-pomo-log") || "{}");
  const fmt = s => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  root.querySelectorAll("[data-s]").forEach(el => {
    const k = el.dataset.s;
    if (el.type === "checkbox") el.checked = S[k]; else el.value = S[k];
    el.addEventListener("change", () => {
      S[k] = el.type === "checkbox" ? el.checked : Math.max(+el.min, Math.min(+el.max, +el.value || S[k]));
      if (el.type !== "checkbox") el.value = S[k];
      localStorage.setItem("lw-pomo", JSON.stringify(S));
      if (!running) set(mode);
    });
  });
  function draw() {
    $(".pm-time").textContent = fmt(Math.ceil(left));
    const c = 2 * Math.PI * 100;
    $(".pm-bar").style.strokeDasharray = c;
    $(".pm-bar").style.strokeDashoffset = c * (1 - left / total);
    $(".pm").dataset.mode = mode;
    $(".pm-round").textContent = mode === "work" ? T("Round {n} of {m}", { n: round, m: S.every }) : MODES[mode];
    $(".pm-go").textContent = running ? T("Pause") : left < total ? T("Continue") : T("Start");
    root.querySelectorAll("[data-m]").forEach(b => b.classList.toggle("active", b.dataset.m === mode));
    document.title = running ? `${fmt(Math.ceil(left))} · ${MODES[mode]}` : document.title.replace(/^\d\d:\d\d · [^·]+· /, "");
    const n = log[today()] || 0;
    $(".pm-today").textContent = n ? T("{n} focus rounds done ({m} minutes)", { n, m: n * S.work }) : T("No focus rounds yet.");
  }
  const baseTitle = document.title;
  function set(m) { mode = m; total = left = S[m] * 60; running = false; clearInterval(tick); document.title = baseTitle; draw(); }
  function start() {
    running = true; endAt = Date.now() + left * 1000;
    clearInterval(tick);
    tick = setInterval(() => {
      left = Math.max(0, (endAt - Date.now()) / 1000);
      if (left <= 0) done(); else draw();
      document.title = `${fmt(Math.ceil(left))} · ${MODES[mode]}`;
    }, 250);
    draw();
  }
  function pause() { running = false; clearInterval(tick); document.title = baseTitle; draw(); }
  function done() {
    clearInterval(tick); running = false; document.title = baseTitle;
    if (mode === "work") { log[today()] = (log[today()] || 0) + 1; localStorage.setItem("lw-pomo-log", JSON.stringify(log)); }
    if (S.sound) beep();
    const next = mode === "work" ? (round % S.every === 0 ? "long" : "short") : "work";
    if (mode !== "work" && mode === "long") round = 1; else if (mode !== "work") round++;
    notify(mode === "work" ? T("Time for a break!") : T("Back to work!"));
    set(next);
    if (S.auto) start();
  }
  function beep() {
    try {
      const a = new (window.AudioContext || window.webkitAudioContext)();
      [0, .35, .7].forEach(t => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination);
        g.gain.setValueAtTime(.0001, a.currentTime + t); g.gain.exponentialRampToValueAtTime(.3, a.currentTime + t + .02); g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + t + .3);
        o.start(a.currentTime + t); o.stop(a.currentTime + t + .32); });
    } catch (_) { }
  }
  function notify(msg) {
    window.Color.toast(msg);
    if ("Notification" in window && Notification.permission === "granted") new Notification("LocalWOW", { body: msg });
  }
  $(".pm-go").addEventListener("click", () => running ? pause() : start());
  $(".pm-reset").addEventListener("click", () => set(mode));
  $(".pm-skip").addEventListener("click", () => { left = 0; endAt = Date.now(); if (!running) done(); });
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => set(b.dataset.m)));
  $(".pm-notify").hidden = !("Notification" in window) || Notification.permission !== "default";
  $(".pm-notify").addEventListener("click", () => Notification.requestPermission().then(() => { $(".pm-notify").hidden = true; }));
  document.addEventListener("keydown", e => { if (e.key === " " && e.target === document.body) { e.preventDefault(); $(".pm-go").click(); } });
  set("work");
})();
