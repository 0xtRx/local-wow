// Screen recording trimmer: remove parts, speed up waiting time, crop, export MP4 / WebM / GIF.
(() => {
  const { T, esc, post, upload, poll, dur, size } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="rt-dz"></div><p class="x-faint rt-up"></p><p class="sn-err rt-err"></p>
    <div class="rt-ed x-stack" hidden>
      <div class="card-panel x-stack"><div class="rt-stage"><video class="rt-v" playsinline preload="auto"></video><div class="rt-crop" hidden><i class="rt-h"></i></div></div>
        <canvas class="rt-tl" height="54"></canvas>
        <div class="x-row rt-bar"><button type="button" class="btn ghost small rt-play">▶</button><span class="x-mono rt-time">0:00</span>
          <button type="button" class="btn ghost small rt-in" title="I">[ ${T("Start here")}</button><button type="button" class="btn ghost small rt-out" title="O">${T("End here")} ]</button>
          <span class="x-faint rt-sel"></span><span style="flex:1"></span>
          <button type="button" class="btn ghost small rt-cut" title="Del">✂ ${T("Cut out")}</button>
          <select class="rt-sp"><option value="2">2×</option><option value="4" selected>4×</option><option value="8">8×</option><option value="16">16×</option></select><button type="button" class="btn ghost small rt-fast">⏩ ${T("Speed up")}</button></div>
        <p class="x-faint">${T("Space plays and pauses, I and O set start and end, Del cuts the part out. Double-click a colored part to remove the edit.")}</p></div>
      <div class="x-split"><div class="card-panel x-stack"><h3>${T("Edits")}</h3><div class="rt-list"></div>
          <div class="x-row"><button type="button" class="btn ghost small rt-idle">${T("Find waiting time")}</button><select class="rt-idle-act"><option value="speed">${T("speed up 8×")}</option><option value="cut">${T("cut out")}</option></select><span class="x-faint rt-in2"></span></div></div>
        <div class="card-panel x-stack"><h3>${T("Export")}</h3>
          <label class="check"><input type="checkbox" class="rt-cropon"> ${T("Crop (drag the box in the video)")}</label>
          <div class="x-fields"><label>${T("Format")}<select class="rt-fmt"><option value="mp4">MP4 (H.264)</option><option value="webm">WebM (VP9)</option><option value="gif">GIF</option></select></label>
            <label>${T("Height")}<select class="rt-h2"><option value="0">${T("Keep")}</option><option value="1080">1080p</option><option value="720">720p</option><option value="480">480p</option><option value="360">360p</option></select></label>
            <label class="rt-fpsl" hidden>${T("Frames per second")}<select class="rt-fps"><option>8</option><option selected>12</option><option>15</option><option>24</option></select></label></div>
          <p class="x-faint rt-len"></p>
          <div class="x-row"><button type="button" class="btn primary rt-go">${T("Make video")}</button><span class="x-faint rt-pn"></span></div><div class="x-bar rt-prog" hidden><i style="width:0"></i></div>
          <div class="rt-done x-row" hidden></div></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  const v = $(".rt-v"), tl = $(".rt-tl");
  let meta = null, edits = [], mark = { a: null, b: null }, crop = null;
  window.ImgKit.dropzone($(".rt-dz"), { accept: ".mp4,.webm,.mkv,.mov,.avi,.m4v,.flv,.wmv,.ts", title: T("Drop a screen recording"), button: T("Choose file"), onFiles: f => open(f[0]) });
  async function open(file) {
    $(".rt-err").textContent = "";
    try {
      meta = await upload("/api/x/recording-trimmer/open", { file }, p => { $(".rt-up").textContent = p < 1 ? T("Uploading… {p} %", { p: Math.round(p * 100) }) : T("Preparing the video…"); });
      $(".rt-up").textContent = `${esc(meta.name)} · ${meta.width}×${meta.height} · ${dur(meta.duration)}`;
      edits = []; mark = { a: null, b: null }; crop = { x: 0, y: 0, w: meta.width, h: meta.height };
      v.src = `/api/x/recording-trimmer/${meta.token}/video`; $(".rt-ed").hidden = false; $(".rt-dz").hidden = true;
      if (meta.audio === false) $(".rt-fmt").value = "mp4";
      draw(); list();
    } catch (e) { $(".rt-err").textContent = e.message; $(".rt-up").textContent = ""; }
  }
  const fmt = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(1).padStart(4, "0")}`; };
  function normalize() {
    edits.sort((a, b) => a.a - b.a);
    const out = [];
    for (const e of edits) {
      const last = out[out.length - 1];
      if (last && e.a < last.b) { // overlap: the newer edit wins for the overlapping part
        if (e.b <= last.b) { const tail = { ...last, a: e.b }; last.b = e.a; out.push(e); if (tail.b - tail.a > 0.05) out.push(tail); continue; }
        last.b = e.a;
      }
      out.push(e);
    }
    edits = out.filter(e => e.b - e.a > 0.05).sort((a, b) => a.a - b.a);
  }
  function segments() {
    const segs = []; let t = 0;
    for (const e of edits) {
      if (e.a > t) segs.push({ start: t, end: e.a, speed: 1 });
      if (e.kind === "speed") segs.push({ start: e.a, end: e.b, speed: e.speed });
      t = Math.max(t, e.b);
    }
    if (t < meta.duration) segs.push({ start: t, end: meta.duration, speed: 1 });
    return segs.filter(s => s.end - s.start > 0.05);
  }
  function draw() {
    const w = tl.clientWidth, h = tl.height, ctx = tl.getContext("2d"), d = meta ? meta.duration : 1, cs = getComputedStyle(document.body);
    tl.width = w * devicePixelRatio; tl.height = h * devicePixelRatio; tl.style.height = h + "px"; ctx.scale(devicePixelRatio, devicePixelRatio);
    const X = t => t / d * w;
    ctx.fillStyle = cs.getPropertyValue("--surface-2"); ctx.beginPath(); ctx.roundRect(0, 14, w, h - 20, 6); ctx.fill();
    for (const e of edits) {
      ctx.fillStyle = e.kind === "cut" ? "rgba(239,107,107,.75)" : "rgba(26,188,156,.7)";
      ctx.fillRect(X(e.a), 14, Math.max(2, X(e.b) - X(e.a)), h - 20);
      if (X(e.b) - X(e.a) > 30) { ctx.fillStyle = "#fff"; ctx.font = "600 11px system-ui"; ctx.fillText(e.kind === "cut" ? "✂" : e.speed + "×", X(e.a) + 5, 38); }
    }
    if (mark.a != null) {
      const b = mark.b != null ? mark.b : v.currentTime;
      ctx.fillStyle = "rgba(155,193,57,.35)"; ctx.fillRect(X(Math.min(mark.a, b)), 14, Math.abs(X(b) - X(mark.a)), h - 20);
    }
    ctx.fillStyle = cs.getPropertyValue("--muted"); ctx.font = "10px system-ui";
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800].find(s => d / s < w / 70) || 3600;
    for (let t = 0; t <= d; t += step) { ctx.fillRect(X(t), 0, 1, 6); ctx.fillText(fmt(t).replace(/\.\d$/, ""), X(t) + 3, 9); }
    ctx.fillStyle = cs.getPropertyValue("--accent"); ctx.fillRect(X(v.currentTime) - 1, 10, 2, h - 12);
    $(".rt-time").textContent = `${fmt(v.currentTime)} / ${fmt(d)}`;
    $(".rt-sel").textContent = mark.a != null ? `${fmt(mark.a)} – ${mark.b != null ? fmt(mark.b) : "…"}` : "";
  }
  function list() {
    normalize();
    $(".rt-list").innerHTML = edits.length ? `<table class="x-table">${edits.map((e, i) => `<tr><td>${e.kind === "cut" ? "✂ " + T("Cut out") : "⏩ " + e.speed + "×"}</td><td class="x-mono">${fmt(e.a)} – ${fmt(e.b)}</td><td class="x-faint">${dur(e.b - e.a)}</td><td><button type="button" class="x-icon-btn" data-del="${i}" title="${T("Remove")}">✕</button></td></tr>`).join("")}</table>`
      : `<p class="x-faint">${T("No edits yet. Mark a part with Start and End, then cut it out or speed it up.")}</p>`;
    const out = segments().reduce((s, x) => s + (x.end - x.start) / x.speed, 0);
    $(".rt-len").textContent = T("Length: {a} → {b}", { a: dur(meta.duration), b: dur(out) });
    draw();
  }
  function apply(kind) {
    if (mark.a == null) return window.Color.toast(T("Set a start point first (I)."));
    const b = mark.b != null ? mark.b : v.currentTime, a = Math.min(mark.a, b), e = Math.max(mark.a, b);
    if (e - a < 0.1) return window.Color.toast(T("The marked part is too short."));
    edits.push({ kind, a, b: e, speed: +$(".rt-sp").value }); mark = { a: null, b: null }; list();
  }
  // playback preview: skip cut parts and play fast parts faster
  function tick() {
    if (meta && !v.paused) {
      const t = v.currentTime, e = edits.find(x => t >= x.a && t < x.b);
      if (e && e.kind === "cut") v.currentTime = Math.min(e.b + 0.01, meta.duration);
      v.playbackRate = e && e.kind === "speed" ? Math.min(16, e.speed) : 1;
    }
    draw(); requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  $(".rt-play").addEventListener("click", () => v.paused ? v.play() : v.pause());
  v.addEventListener("play", () => { $(".rt-play").textContent = "❚❚"; }); v.addEventListener("pause", () => { $(".rt-play").textContent = "▶"; });
  v.addEventListener("click", () => { if ($(".rt-crop").hidden) v.paused ? v.play() : v.pause(); });
  $(".rt-in").addEventListener("click", () => { mark = { a: v.currentTime, b: null }; draw(); });
  $(".rt-out").addEventListener("click", () => { if (mark.a == null) mark.a = 0; mark.b = v.currentTime; draw(); });
  $(".rt-cut").addEventListener("click", () => apply("cut"));
  $(".rt-fast").addEventListener("click", () => apply("speed"));
  let drag = false;
  const seek = ev => { const r = tl.getBoundingClientRect(); v.currentTime = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * meta.duration; };
  tl.addEventListener("pointerdown", ev => {
    const r = tl.getBoundingClientRect(), t = (ev.clientX - r.left) / r.width * meta.duration, i = edits.findIndex(e => t >= e.a && t < e.b);
    if (ev.offsetY > 14 && i >= 0 && ev.detail === 2) { edits.splice(i, 1); list(); return; }
    drag = true; tl.setPointerCapture(ev.pointerId); seek(ev);
  });
  tl.addEventListener("pointermove", ev => { if (drag) seek(ev); });
  tl.addEventListener("pointerup", () => { drag = false; });
  root.addEventListener("click", e => { const d = e.target.closest("[data-del]"); if (d) { edits.splice(+d.dataset.del, 1); list(); } });
  document.addEventListener("keydown", e => {
    if (!meta || e.target.closest("input,select,textarea")) return;
    if (e.key === " ") { e.preventDefault(); v.paused ? v.play() : v.pause(); }
    else if (e.key === "i" || e.key === "I") $(".rt-in").click();
    else if (e.key === "o" || e.key === "O") $(".rt-out").click();
    else if (e.key === "Delete" || e.key === "Backspace") apply("cut");
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); v.currentTime += (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 5 : 1 / (meta.fps || 30)); }
  });
  $(".rt-idle").addEventListener("click", async () => {
    $(".rt-in2").textContent = T("Looking for parts where nothing moves…");
    try {
      const j = await post(`/api/x/recording-trimmer/${meta.token}/idle`, { min: 2 });
      const kind = $(".rt-idle-act").value === "cut" ? "cut" : "speed";
      j.ranges.forEach(([a, b]) => edits.push({ kind, a, b, speed: 8 }));
      $(".rt-in2").textContent = T("{n} parts found.", { n: j.ranges.length }); list();
    } catch (e) { $(".rt-in2").textContent = e.message; }
  });
  // crop box, in source pixels
  const box = $(".rt-crop");
  function placeBox() {
    const r = v.getBoundingClientRect(), sx = r.width / meta.width, sy = r.height / meta.height;
    Object.assign(box.style, { left: v.offsetLeft + crop.x * sx + "px", top: v.offsetTop + crop.y * sy + "px", width: crop.w * sx + "px", height: crop.h * sy + "px" });
  }
  $(".rt-cropon").addEventListener("change", e => { box.hidden = !e.target.checked; if (!box.hidden) { if (crop.w === meta.width) crop = { x: meta.width * .1, y: meta.height * .1, w: meta.width * .8, h: meta.height * .8 }; placeBox(); } });
  window.addEventListener("resize", () => { if (meta && !box.hidden) placeBox(); draw(); });
  box.addEventListener("pointerdown", ev => {
    ev.preventDefault(); box.setPointerCapture(ev.pointerId);
    const r = v.getBoundingClientRect(), s = meta.width / r.width, start = { ...crop }, x0 = ev.clientX, y0 = ev.clientY, resize = ev.target.classList.contains("rt-h");
    const move = m => {
      const dx = (m.clientX - x0) * s, dy = (m.clientY - y0) * s;
      if (resize) { crop.w = Math.max(32, Math.min(meta.width - start.x, start.w + dx)); crop.h = Math.max(32, Math.min(meta.height - start.y, start.h + dy)); }
      else { crop.x = Math.max(0, Math.min(meta.width - start.w, start.x + dx)); crop.y = Math.max(0, Math.min(meta.height - start.h, start.y + dy)); }
      placeBox();
    };
    const up = () => { box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", up); };
    box.addEventListener("pointermove", move); box.addEventListener("pointerup", up);
  });
  $(".rt-fmt").addEventListener("change", () => { $(".rt-fpsl").hidden = $(".rt-fmt").value !== "gif"; });
  $(".rt-go").addEventListener("click", async () => {
    $(".rt-go").disabled = true; $(".rt-prog").hidden = false; $(".rt-done").hidden = true; $(".rt-err").textContent = "";
    try {
      const c = $(".rt-cropon").checked ? { x: Math.round(crop.x), y: Math.round(crop.y), w: Math.round(crop.w / 2) * 2, h: Math.round(crop.h / 2) * 2 } : null;
      const j = await post(`/api/x/recording-trimmer/${meta.token}/render`, { segments: JSON.stringify(segments()), crop: JSON.stringify(c), format: $(".rt-fmt").value, height: $(".rt-h2").value, fps: $(".rt-fps").value });
      const r = await poll(`/api/x/recording-trimmer/job/${j.job}`, s => { $(".rt-prog i").style.width = s.progress * 100 + "%"; $(".rt-pn").textContent = Math.round(s.progress * 100) + " %"; }, 1000);
      $(".rt-pn").textContent = "";
      $(".rt-done").hidden = false;
      $(".rt-done").innerHTML = `<a class="btn primary" href="/api/x/recording-trimmer/${meta.token}/file/${encodeURIComponent(r.file)}" download>⬇ ${T("Download")}</a><span class="x-faint">${esc(r.file)} · ${size(r.size)}</span>`;
    } catch (e) { $(".rt-pn").textContent = e.message; }
    finally { $(".rt-go").disabled = false; $(".rt-prog").hidden = true; }
  });
})();
