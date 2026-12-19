// Wheel of fortune: weighted entries, a spin with ticking sound and confetti, remove winners, saved wheels.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  const PAL = ["#9bc139", "#1abc9c", "#3b82f6", "#a855f7", "#ef4444", "#f59e0b", "#ec4899", "#14b8a6", "#6366f1", "#84cc16", "#f97316", "#06b6d4"];
  root.innerHTML = `<div class="wf-main">
    <div class="card-panel wf-wheelbox"><div class="wf-wrap"><canvas class="wf-c" width="900" height="900"></canvas><div class="wf-pin"></div><button type="button" class="wf-spin">${T("SPIN")}</button></div>
      <div class="wf-result" aria-live="polite"></div><canvas class="wf-conf"></canvas></div>
    <div class="card-panel x-stack lp-side">
      <div class="x-row"><select class="wf-saved" style="flex:1"></select><button type="button" class="x-icon-btn wf-savebtn" title="${T("Save wheel")}">💾</button><button type="button" class="x-icon-btn wf-delbtn" title="${T("Delete wheel")}">✕</button></div>
      <label>${T("Entries (one per line, optional weight like 'Pizza *3')")} <textarea class="wf-text" rows="10"></textarea></label>
      <div class="x-row"><button type="button" class="btn ghost small wf-shuffle">${T("Shuffle")}</button><button type="button" class="btn ghost small wf-sort">${T("Sort")}</button><button type="button" class="btn ghost small wf-yesno">${T("Yes / No")}</button><button type="button" class="btn ghost small wf-nums">1–10</button></div>
      <label>${T("Spin time")} <select class="wf-time"><option value="3">3 s</option><option value="5" selected>5 s</option><option value="8">8 s</option><option value="12">12 s</option></select></label>
      <label class="x-check"><input type="checkbox" class="wf-remove"> ${T("Remove the winner after each spin")}</label>
      <label class="x-check"><input type="checkbox" class="wf-sound" checked> ${T("Sound")}</label>
      <div><b>${T("History")}</b><ol class="wf-hist"></ol></div>
    </div></div>`;
  const $ = s => root.querySelector(s);
  const cv = $(".wf-c"), ctx = cv.getContext("2d");
  let entries = [], angle = 0, spinning = false, audio = null, lastTick = -1;
  const store = () => JSON.parse(localStorage.getItem("lw-wheels") || "{}");
  function parse() {
    entries = $(".wf-text").value.split("\n").map(l => l.trim()).filter(Boolean).slice(0, 200).map((l, i) => {
      const m = /^(.*?)\s*\*\s*(\d+(?:\.\d+)?)$/.exec(l); return { label: m ? m[1] : l, w: m ? Math.max(.1, Math.min(100, +m[2])) : 1, color: PAL[i % PAL.length] };
    });
    // neighbors should not share a color when the count is not a multiple of the palette
    if (entries.length > 1 && entries[entries.length - 1].color === entries[0].color) entries[entries.length - 1].color = PAL[(entries.length + 2) % PAL.length];
    draw();
  }
  function draw() {
    const W = cv.width, R = W / 2 - 14, c = W / 2; ctx.clearRect(0, 0, W, W);
    const total = entries.reduce((s, e) => s + e.w, 0);
    if (!entries.length) { ctx.fillStyle = "rgba(128,128,128,.2)"; ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.fill(); return; }
    let a = angle;
    ctx.font = `600 ${Math.max(14, Math.min(34, 520 / Math.max(6, entries.length)))}px Inter, system-ui, sans-serif`;
    for (const e of entries) {
      const sweep = e.w / total * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, R, a, a + sweep); ctx.closePath(); ctx.fillStyle = e.color; ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 3; ctx.stroke();
      ctx.save(); ctx.translate(c, c); ctx.rotate(a + sweep / 2); ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
      ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 4;
      let t = e.label; const max = R - 70; while (ctx.measureText(t).width > max && t.length > 2) t = t.slice(0, -2) + "…";
      if (sweep > .04) ctx.fillText(t, R - 24, 0); ctx.restore();
      a += sweep;
    }
    ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.lineWidth = 10; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.stroke();
  }
  function winnerAt(ang) {
    const total = entries.reduce((s, e) => s + e.w, 0), pin = -Math.PI / 2;
    let rel = ((pin - ang) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2), acc = 0;
    for (let i = 0; i < entries.length; i++) { acc += entries[i].w / total * Math.PI * 2; if (rel < acc) return i; }
    return entries.length - 1;
  }
  function tick() {
    if (!$(".wf-sound").checked) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain(); o.type = "triangle"; o.frequency.value = 1400;
      g.gain.setValueAtTime(.08, audio.currentTime); g.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + .04);
      o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + .05);
    } catch { /* no audio */ }
  }
  function fanfare() {
    if (!$(".wf-sound").checked || !audio) return;
    [523, 659, 784, 1047].forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(.0001, audio.currentTime + i * .11); g.gain.exponentialRampToValueAtTime(.12, audio.currentTime + i * .11 + .02); g.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + i * .11 + .35);
      o.connect(g).connect(audio.destination); o.start(audio.currentTime + i * .11); o.stop(audio.currentTime + i * .11 + .4); });
  }
  function confetti() {
    const c = $(".wf-conf"), box = $(".wf-wheelbox").getBoundingClientRect(); c.width = box.width; c.height = box.height; const x = c.getContext("2d");
    const parts = [...Array(140)].map(() => ({ x: c.width / 2, y: c.height / 3, vx: (Math.random() - .5) * 14, vy: -Math.random() * 12 - 4, r: Math.random() * 6 + 3, c: PAL[Math.floor(Math.random() * PAL.length)], a: Math.random() * 6 }));
    let n = 0; const step = () => { x.clearRect(0, 0, c.width, c.height); for (const p of parts) { p.vy += .35; p.x += p.vx; p.y += p.vy; p.a += .2; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore(); } if (++n < 140) requestAnimationFrame(step); else x.clearRect(0, 0, c.width, c.height); };
    step();
  }
  function spin() {
    if (spinning || entries.length < 2) { if (entries.length < 2) window.Color.toast(T("Add at least two entries.")); return; }
    spinning = true; $(".wf-result").textContent = ""; tick();
    const secs = +$(".wf-time").value, start = angle, total = Math.PI * 2 * (secs * 1.2 + 3) + Math.random() * Math.PI * 2, t0 = performance.now();
    const ease = t => 1 - Math.pow(1 - t, 4);
    const frame = now => {
      const t = Math.min(1, (now - t0) / (secs * 1000)); angle = start + total * ease(t); draw();
      const w = winnerAt(angle); if (w !== lastTick) { lastTick = w; tick(); }
      if (t < 1) requestAnimationFrame(frame);
      else {
        spinning = false; const win = entries[winnerAt(angle)];
        $(".wf-result").innerHTML = `🎉 <b>${esc(win.label)}</b>`; $(".wf-result").style.setProperty("--wc", win.color);
        $(".wf-hist").insertAdjacentHTML("afterbegin", `<li>${esc(win.label)}</li>`); fanfare(); confetti();
        if ($(".wf-remove").checked) { const lines = $(".wf-text").value.split("\n"), idx = lines.findIndex(l => l.trim() && l.trim().replace(/\s*\*\s*[\d.]+$/, "") === win.label); if (idx >= 0) { lines.splice(idx, 1); setTimeout(() => { $(".wf-text").value = lines.join("\n"); parse(); }, 1600); } }
      }
    };
    requestAnimationFrame(frame);
  }
  function saved() {
    const s = store(); $(".wf-saved").innerHTML = `<option value="">${T("Saved wheels…")}</option>` + Object.keys(s).map(k => `<option>${esc(k)}</option>`).join("");
  }
  $(".wf-spin").addEventListener("click", spin);
  cv.addEventListener("click", spin);
  document.addEventListener("keydown", e => { if (e.code === "Space" && !e.target.matches("input,textarea,select,button")) { e.preventDefault(); spin(); } });
  $(".wf-text").addEventListener("input", () => { parse(); localStorage.setItem("lw-wheel-cur", $(".wf-text").value); });
  $(".wf-shuffle").addEventListener("click", () => { const l = $(".wf-text").value.split("\n").filter(x => x.trim()); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } $(".wf-text").value = l.join("\n"); parse(); });
  $(".wf-sort").addEventListener("click", () => { $(".wf-text").value = $(".wf-text").value.split("\n").filter(x => x.trim()).sort((a, b) => a.localeCompare(b)).join("\n"); parse(); });
  $(".wf-yesno").addEventListener("click", () => { $(".wf-text").value = [T("Yes"), T("No")].join("\n"); parse(); });
  $(".wf-nums").addEventListener("click", () => { $(".wf-text").value = [...Array(10)].map((_, i) => i + 1).join("\n"); parse(); });
  $(".wf-savebtn").addEventListener("click", () => { const n = prompt(T("Name of this wheel"), $(".wf-saved").value || ""); if (!n) return; const s = store(); s[n] = $(".wf-text").value; localStorage.setItem("lw-wheels", JSON.stringify(s)); saved(); $(".wf-saved").value = n; });
  $(".wf-delbtn").addEventListener("click", () => { const n = $(".wf-saved").value; if (!n) return; const s = store(); delete s[n]; localStorage.setItem("lw-wheels", JSON.stringify(s)); saved(); });
  $(".wf-saved").addEventListener("change", e => { const s = store(); if (s[e.target.value] != null) { $(".wf-text").value = s[e.target.value]; parse(); } });
  $(".wf-text").value = localStorage.getItem("lw-wheel-cur") || [T("Pizza"), T("Sushi"), T("Burger"), T("Pasta"), T("Salad"), T("Tacos")].join("\n");
  saved(); parse();
})();
