// Trim Video: play the file and mark the start and end with buttons or the timeline handles.
(() => {
  const T = window.T || (s => s);
  const LW = window.LW;
  const ws = LW.workspace;
  const startIn = document.getElementById("opt-start"), endIn = document.getElementById("opt-end");
  let media = null, dur = 0, url = null;
  const fmt = s => {
    if (s == null || Number.isNaN(s)) return "";
    const m = Math.floor(s / 60), sec = s - m * 60;
    return `${m}:${sec.toFixed(1).padStart(4, "0")}`;
  };
  const parse = v => {
    v = String(v || "").trim().replace(",", ".");
    if (!v) return null;
    return v.split(":").reduce((a, p) => a * 60 + parseFloat(p || 0), 0);
  };

  LW.onFiles.push(files => {
    ws.innerHTML = "";
    if (url) URL.revokeObjectURL(url);
    media = null;
    if (!files.length) return;
    const f = files[0];
    url = URL.createObjectURL(f);
    const audio = /^audio\//.test(f.type) || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|m4r|wma|aiff?)$/i.test(f.name);
    ws.innerHTML = `<div class="vt">
      ${audio ? `<audio class="vt-media" controls preload="metadata"></audio>` : `<video class="vt-media" controls preload="metadata" playsinline></video>`}
      <p class="hint-line vt-noplay" hidden>${T("Your browser can't preview this format. Type the start and end times below.")}</p>
      <div class="vt-bar" hidden><div class="vt-range"></div><i class="vt-h s"></i><i class="vt-h e"></i><b class="vt-pos"></b></div>
      <div class="vt-row" hidden>
        <button type="button" class="btn small ghost vt-set-s">⇤ ${T("Set start")}</button>
        <span class="vt-len"></span>
        <button type="button" class="btn small ghost vt-play">▶ ${T("Play selection")}</button>
        <button type="button" class="btn small ghost vt-set-e">${T("Set end")} ⇥</button>
      </div></div>`;
    media = ws.querySelector(".vt-media");
    media.src = url;
    media.addEventListener("loadedmetadata", () => {
      dur = media.duration;
      if (!Number.isFinite(dur) || !dur) return;
      ws.querySelector(".vt-bar").hidden = ws.querySelector(".vt-row").hidden = false;
      if (!parse(endIn.value)) endIn.value = fmt(dur);
      if (!parse(startIn.value)) startIn.value = fmt(0);
      draw();
    });
    media.addEventListener("error", () => { ws.querySelector(".vt-noplay").hidden = false; media.hidden = true; });
    media.addEventListener("timeupdate", () => {
      draw();
      if (playingSel && media.currentTime >= (parse(endIn.value) ?? dur)) { media.pause(); playingSel = false; }
    });
    ws.querySelector(".vt-set-s").addEventListener("click", () => { startIn.value = fmt(media.currentTime); fix("s"); });
    ws.querySelector(".vt-set-e").addEventListener("click", () => { endIn.value = fmt(media.currentTime); fix("e"); });
    ws.querySelector(".vt-play").addEventListener("click", () => { media.currentTime = parse(startIn.value) || 0; playingSel = true; media.play(); });
    bindHandles();
  });
  let playingSel = false;

  function fix(which) {
    let s = parse(startIn.value) || 0, e = parse(endIn.value) ?? dur;
    if (e <= s) { if (which === "s") e = Math.min(dur, s + 1); else s = Math.max(0, e - 1); }
    startIn.value = fmt(s); endIn.value = fmt(e);
    draw();
  }
  function draw() {
    if (!media || !dur) return;
    const s = Math.max(0, parse(startIn.value) || 0), e = Math.min(dur, parse(endIn.value) ?? dur);
    const bar = ws.querySelector(".vt-bar");
    bar.querySelector(".vt-range").style.cssText = `left:${s / dur * 100}%;width:${Math.max(0, e - s) / dur * 100}%`;
    bar.querySelector(".vt-h.s").style.left = `${s / dur * 100}%`;
    bar.querySelector(".vt-h.e").style.left = `${e / dur * 100}%`;
    bar.querySelector(".vt-pos").style.left = `${media.currentTime / dur * 100}%`;
    ws.querySelector(".vt-len").textContent = T("Length: {x}", { x: fmt(Math.max(0, e - s)) });
  }
  function bindHandles() {
    const bar = ws.querySelector(".vt-bar");
    let which = null;
    const at = e => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * dur; };
    bar.addEventListener("pointerdown", e => {
      const t = at(e), s = parse(startIn.value) || 0, en = parse(endIn.value) ?? dur;
      which = e.target.classList.contains("s") ? "s" : e.target.classList.contains("e") ? "e" : null;
      if (!which) { media.currentTime = t; return; }
      bar.setPointerCapture(e.pointerId); e.preventDefault();
      void s; void en;
    });
    bar.addEventListener("pointermove", e => {
      if (!which) return;
      const t = at(e);
      if (which === "s") startIn.value = fmt(Math.min(t, (parse(endIn.value) ?? dur) - 0.1));
      else endIn.value = fmt(Math.max(t, (parse(startIn.value) || 0) + 0.1));
      media.currentTime = t; draw();
    });
    bar.addEventListener("pointerup", () => { which = null; });
  }
  [startIn, endIn].forEach(i => i && i.addEventListener("input", draw));
})();
