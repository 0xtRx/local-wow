// Stopwatch (with laps) and countdown timer.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="ik-chips"><button type="button" class="tab-btn active" data-t="sw">${T("Stopwatch")}</button><button type="button" class="tab-btn" data-t="cd">${T("Countdown")}</button></div>
    <div class="card-panel sw-panel" data-p="sw">
      <div class="sw-big sw-time">00:00.00</div>
      <div class="pm-ctrl"><button type="button" class="btn primary sw-go">${T("Start")}</button><button type="button" class="btn ghost sw-lap" disabled>${T("Lap")}</button>
        <button type="button" class="btn ghost sw-reset">${T("Reset")}</button><button type="button" class="btn ghost sw-copy">${T("Copy laps")}</button></div>
      <table class="vm-table sw-laps"></table>
    </div>
    <div class="card-panel sw-panel" data-p="cd" hidden>
      <div class="cd-set"><input type="number" min="0" max="99" value="0" class="cd-h"><span>h</span><input type="number" min="0" max="59" value="5" class="cd-m"><span>min</span><input type="number" min="0" max="59" value="0" class="cd-s"><span>s</span></div>
      <div class="ik-chips cd-pre">${[1, 3, 5, 10, 15, 30, 60].map(m => `<button type="button" class="tab-btn" data-min="${m}">${m} min</button>`).join("")}</div>
      <div class="sw-big cd-time">05:00</div>
      <div class="cd-bar"><i></i></div>
      <div class="pm-ctrl"><button type="button" class="btn primary cd-go">${T("Start")}</button><button type="button" class="btn ghost cd-reset">${T("Reset")}</button></div>
    </div>`;
  const $ = s => root.querySelector(s);
  root.querySelectorAll("[data-t]").forEach(b => b.addEventListener("click", () => {
    root.querySelectorAll("[data-t]").forEach(x => x.classList.toggle("active", x === b));
    root.querySelectorAll("[data-p]").forEach(p => p.hidden = p.dataset.p !== b.dataset.t);
  }));
  const pad = (n, l = 2) => String(Math.floor(n)).padStart(l, "0");
  const fmt = ms => { const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, cs = Math.floor(ms / 10) % 100; return (h ? pad(h) + ":" : "") + `${pad(m)}:${pad(s)}.${pad(cs)}`; };
  // stopwatch
  let t0 = 0, acc = 0, run = false, laps = [], raf;
  const now = () => acc + (run ? performance.now() - t0 : 0);
  function loop() { $(".sw-time").textContent = fmt(now()); if (run) raf = requestAnimationFrame(loop); }
  function drawLaps() {
    const diffs = laps.map((l, i) => l - (laps[i - 1] || 0)), best = Math.min(...diffs), worst = Math.max(...diffs);
    $(".sw-laps").innerHTML = laps.map((l, i) => `<tr class="${diffs.length > 2 && diffs[i] === best ? "best" : diffs.length > 2 && diffs[i] === worst ? "worst" : ""}"><th>${T("Lap")} ${i + 1}</th><td>${fmt(diffs[i])}</td><td>${fmt(l)}</td></tr>`).reverse().join("");
  }
  $(".sw-go").addEventListener("click", () => {
    if (run) { acc = now(); run = false; cancelAnimationFrame(raf); } else { t0 = performance.now(); run = true; loop(); }
    $(".sw-go").textContent = run ? T("Stop") : T("Start"); $(".sw-lap").disabled = !run;
  });
  $(".sw-lap").addEventListener("click", () => { laps.push(now()); drawLaps(); });
  $(".sw-reset").addEventListener("click", () => { run = false; acc = 0; laps = []; cancelAnimationFrame(raf); loop(); drawLaps(); $(".sw-go").textContent = T("Start"); $(".sw-lap").disabled = true; });
  $(".sw-copy").addEventListener("click", e => window.Color.copy(laps.map((l, i) => `${i + 1}\t${fmt(l - (laps[i - 1] || 0))}\t${fmt(l)}`).join("\n"), e.target));
  // countdown
  let cdEnd = 0, cdLeft = 300000, cdTotal = 300000, cdRun = false, cdTick;
  const setFromInputs = () => { cdTotal = cdLeft = ((+$(".cd-h").value || 0) * 3600 + (+$(".cd-m").value || 0) * 60 + (+$(".cd-s").value || 0)) * 1000; drawCd(); };
  function drawCd() {
    const s = Math.ceil(cdLeft / 1000), h = Math.floor(s / 3600);
    $(".cd-time").textContent = (h ? pad(h) + ":" : "") + `${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
    $(".cd-bar i").style.width = (cdTotal ? (1 - cdLeft / cdTotal) * 100 : 0) + "%";
    $(".cd-go").textContent = cdRun ? T("Pause") : T("Start");
    $(".cd-time").classList.toggle("ring", cdLeft <= 0 && cdTotal > 0);
  }
  function alarm() {
    try {
      const a = new (window.AudioContext || window.webkitAudioContext)();
      for (let i = 0; i < 6; i++) { const o = a.createOscillator(), g = a.createGain(); o.type = "square"; o.frequency.value = i % 2 ? 660 : 990; o.connect(g); g.connect(a.destination); g.gain.value = .08; o.start(a.currentTime + i * .25); o.stop(a.currentTime + i * .25 + .18); }
    } catch (_) { }
    window.Color.toast(T("Time is up!"));
    if ("Notification" in window && Notification.permission === "granted") new Notification("LocalWOW", { body: T("Time is up!") });
  }
  $(".cd-go").addEventListener("click", () => {
    if (cdRun) { cdRun = false; clearInterval(cdTick); drawCd(); return; }
    if (cdLeft <= 0) setFromInputs();
    if (!cdLeft) return;
    cdRun = true; cdEnd = Date.now() + cdLeft;
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    cdTick = setInterval(() => { cdLeft = Math.max(0, cdEnd - Date.now()); if (!cdLeft) { cdRun = false; clearInterval(cdTick); alarm(); } drawCd(); }, 200);
    drawCd();
  });
  $(".cd-reset").addEventListener("click", () => { cdRun = false; clearInterval(cdTick); setFromInputs(); });
  root.querySelectorAll(".cd-set input").forEach(i => i.addEventListener("input", () => { if (!cdRun) setFromInputs(); }));
  root.querySelectorAll("[data-min]").forEach(b => b.addEventListener("click", () => {
    const m = +b.dataset.min; $(".cd-h").value = Math.floor(m / 60); $(".cd-m").value = m % 60; $(".cd-s").value = 0; cdRun = false; clearInterval(cdTick); setFromInputs();
  }));
  loop(); drawCd();
})();
