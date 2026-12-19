// Video speed ramp: draw a speed curve over the timeline, preview it in the player, render with FFmpeg.
(() => {
  const { T, esc, upload, post, poll, size, dur } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="sr-dz"></div><div class="x-bar sr-up" hidden><i style="width:0"></i></div><p class="sn-err sr-err"></p>
    <div class="sr-ed x-stack" hidden>
      <div class="card-panel x-stack">
        <video class="sr-v" playsinline muted controls></video>
        <div class="sr-graph"><canvas class="sr-c"></canvas></div>
        <p class="x-faint">${T("Click to add a point, drag to change it, double-click to remove it. Higher is faster.")}</p>
        <div class="x-row sr-presets">${[["flat", "Normal speed"], ["slowmid", "Slow motion in the middle"], ["fsf", "Fast, slow, fast"], ["hyper", "Hyperlapse 4x"], ["rampup", "Speed up"], ["rampdown", "Slow down at the end"]]
          .map(([k, n]) => `<button type="button" class="btn ghost small" data-p="${k}">${T(n)}</button>`).join("")}</div>
        <div class="x-row"><span class="x-badge sr-len"></span><span class="x-faint sr-now"></span></div>
      </div>
      <div class="card-panel x-stack">
        <div class="x-fields">
          <label>${T("Frame rate")} <select class="sr-fps"><option value="0">${T("Same as the video")}</option><option value="30">30 fps</option><option value="60">60 fps</option><option value="24">24 fps</option></select></label>
          <label>${T("Sound")} <select class="sr-audio"><option value="mute">${T("Mute")}</option><option value="keep">${T("Keep the original sound (unchanged speed)")}</option></select></label>
          <label class="x-check"><input type="checkbox" class="sr-smooth"> ${T("Blend frames for smoother slow motion (slower)")}</label>
        </div>
        <div class="x-row"><button type="button" class="btn primary sr-go">${T("Make video")}</button><button type="button" class="btn ghost sr-cancel" hidden>${T("Cancel")}</button><button type="button" class="btn ghost sr-new">${T("Other video")}</button></div>
        <div class="x-bar sr-prog" hidden><i style="width:0"></i></div><div class="sr-out"></div>
      </div></div></div>`;
  const $ = s => root.querySelector(s);
  const v = $(".sr-v"), cv = $(".sr-c");
  let tok = null, meta = null, pts = [[0, 1]], drag = -1, job = null;
  const MIN = .1, MAX = 8, LO = Math.log2(MIN), HI = Math.log2(MAX);
  const sorted = () => pts.slice().sort((a, b) => a[0] - b[0]);
  function speedAt(t) {
    const p = sorted();
    if (t <= p[0][0]) return p[0][1];
    for (let i = 1; i < p.length; i++) if (t <= p[i][0]) { const [t0, s0] = p[i - 1], [t1, s1] = p[i]; return s0 + (s1 - s0) * (t - t0) / ((t1 - t0) || 1); }
    return p[p.length - 1][1];
  }
  function outLength() {
    let o = 0; const n = 2000, D = meta.duration;
    for (let i = 0; i < n; i++) o += (D / n) / speedAt((i + .5) * D / n);
    return o;
  }
  function geo() { const w = cv.clientWidth, h = cv.clientHeight; return { w, h, pad: 34 }; }
  const tx = (t, g) => g.pad + t / meta.duration * (g.w - g.pad - 8);
  const sy = (s, g) => 8 + (1 - (Math.log2(s) - LO) / (HI - LO)) * (g.h - 26);
  const xt = (x, g) => Math.max(0, Math.min(meta.duration, (x - g.pad) / (g.w - g.pad - 8) * meta.duration));
  const ys = (y, g) => Math.max(MIN, Math.min(MAX, 2 ** (LO + (1 - (y - 8) / (g.h - 26)) * (HI - LO))));
  function draw() {
    if (!meta) return;
    const g = geo(); cv.width = g.w * devicePixelRatio; cv.height = g.h * devicePixelRatio;
    const x = cv.getContext("2d"); x.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); x.clearRect(0, 0, g.w, g.h);
    const css = getComputedStyle(root), text = css.getPropertyValue("--muted") || "#999", acc = css.getPropertyValue("--accent") || "#9bc139";
    x.font = "11px system-ui"; x.textAlign = "right"; x.textBaseline = "middle";
    for (const s of [.25, .5, 1, 2, 4, 8]) {
      const y = sy(s, g); x.strokeStyle = s === 1 ? "rgba(155,193,57,.45)" : "rgba(128,128,128,.18)"; x.beginPath(); x.moveTo(g.pad, y); x.lineTo(g.w - 8, y); x.stroke();
      x.fillStyle = text; x.fillText(s + "x", g.pad - 5, y);
    }
    x.textAlign = "center"; x.textBaseline = "alphabetic";
    const step = Math.max(1, Math.ceil(meta.duration / 10));
    for (let t = 0; t <= meta.duration; t += step) x.fillText(dur(t), tx(t, g), g.h - 3);
    // curve
    x.strokeStyle = acc; x.lineWidth = 2.5; x.beginPath();
    for (let i = 0; i <= 300; i++) { const t = meta.duration * i / 300, X = tx(t, g), Y = sy(speedAt(t), g); i ? x.lineTo(X, Y) : x.moveTo(X, Y); }
    x.stroke();
    x.fillStyle = acc; for (const [t, s] of pts) { x.beginPath(); x.arc(tx(t, g), sy(s, g), 6, 0, 7); x.fill(); x.strokeStyle = "#fff"; x.lineWidth = 2; x.stroke(); }
    // playhead
    const X = tx(v.currentTime || 0, g); x.strokeStyle = "rgba(255,255,255,.8)"; x.lineWidth = 1; x.beginPath(); x.moveTo(X, 4); x.lineTo(X, g.h - 16); x.stroke();
    const L = outLength();
    $(".sr-len").textContent = T("New length: {a} (was {b})", { a: dur(L), b: dur(meta.duration) });
  }
  function hit(e) {
    const g = geo(), r = cv.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
    return { g, X, Y, i: pts.findIndex(([t, s]) => Math.hypot(tx(t, g) - X, sy(s, g) - Y) < 10) };
  }
  cv.addEventListener("pointerdown", e => {
    if (!meta) return;
    const h = hit(e);
    if (h.i >= 0) drag = h.i; else { pts.push([xt(h.X, h.g), ys(h.Y, h.g)]); drag = pts.length - 1; }
    cv.setPointerCapture(e.pointerId); draw();
  });
  cv.addEventListener("pointermove", e => {
    const h = hit(e); cv.style.cursor = h.i >= 0 ? "grab" : "crosshair";
    if (drag < 0) return;
    pts[drag] = [xt(h.X, h.g), Math.round(ys(h.Y, h.g) * 100) / 100];
    draw();
  });
  cv.addEventListener("pointerup", () => { drag = -1; });
  cv.addEventListener("dblclick", e => { const h = hit(e); if (h.i >= 0 && pts.length > 1) { pts.splice(h.i, 1); draw(); } });
  $(".sr-presets").addEventListener("click", e => {
    const b = e.target.closest("[data-p]"); if (!b || !meta) return; const D = meta.duration;
    pts = { flat: [[0, 1]], slowmid: [[0, 1], [D * .35, 1], [D * .45, .25], [D * .6, .25], [D * .7, 1]], fsf: [[0, 3], [D * .3, 3], [D * .45, .3], [D * .55, .3], [D * .7, 3]],
      hyper: [[0, 4]], rampup: [[0, 1], [D, 6]], rampdown: [[0, 1], [D * .7, 1], [D, .3]] }[b.dataset.p].map(([t, s]) => [t, s]);
    draw();
  });
  // live preview through the player's playback rate
  let raf = 0;
  const tick = () => { if (meta) { v.playbackRate = Math.max(.0625, Math.min(16, speedAt(v.currentTime))); $(".sr-now").textContent = T("Speed now: {s}x", { s: speedAt(v.currentTime).toFixed(2) }); draw(); } raf = v.paused ? 0 : requestAnimationFrame(tick); };
  v.addEventListener("play", () => { if (!raf) raf = requestAnimationFrame(tick); });
  v.addEventListener("seeked", tick);
  async function open(f) {
    $(".sr-err").textContent = ""; $(".sr-up").hidden = false;
    try {
      const r = await upload("/api/x/speed-ramp/open", { file: f }, p => { $(".sr-up i").style.width = p * 100 + "%"; });
      tok = r.token; meta = r; pts = [[0, 1]];
      v.src = `/api/x/speed-ramp/${tok}/video`; $(".sr-ed").hidden = false; $(".sr-dz").hidden = true; $(".sr-out").innerHTML = "";
      requestAnimationFrame(draw);
    } catch (e) { $(".sr-err").textContent = e.message; } finally { $(".sr-up").hidden = true; }
  }
  window.ImgKit.dropzone($(".sr-dz"), { accept: "video/*,.mkv,.mov,.avi,.m4v,.ts", title: T("Drop a video"), button: T("Choose video"), onFiles: f => open(f[0]) });
  $(".sr-go").addEventListener("click", async () => {
    $(".sr-out").innerHTML = ""; $(".sr-prog").hidden = false; $(".sr-go").disabled = true; $(".sr-cancel").hidden = false;
    try {
      const r = await post(`/api/x/speed-ramp/${tok}/render`, { points: JSON.stringify(sorted()), fps: $(".sr-fps").value === "0" ? "" : $(".sr-fps").value, smooth: $(".sr-smooth").checked ? "1" : "0", audio: $(".sr-audio").value });
      job = r.job;
      const res = await poll(`/api/x/speed-ramp/job/${job}`, j => { $(".sr-prog i").style.width = (j.progress * 100) + "%"; });
      $(".sr-out").innerHTML = `<div class="x-row"><a class="btn primary" href="/api/x/speed-ramp/${tok}/file/${encodeURIComponent(res.file)}">⬇ ${T("Download")}</a><span class="x-faint">${esc(res.file)} · ${size(res.size)} · ${dur(res.duration)}</span></div>`;
    } catch (e) { $(".sr-out").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
    finally { $(".sr-prog").hidden = true; $(".sr-go").disabled = false; $(".sr-cancel").hidden = true; job = null; }
  });
  $(".sr-cancel").addEventListener("click", () => { if (job) post(`/api/x/speed-ramp/job/${job}/cancel`, {}).catch(() => {}); });
  $(".sr-new").addEventListener("click", () => { v.pause(); v.removeAttribute("src"); $(".sr-ed").hidden = true; $(".sr-dz").hidden = false; meta = null; });
  window.addEventListener("resize", draw);
})();
