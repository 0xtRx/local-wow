// Color splash: keep the picked colors, turn everything else black & white. A brush fixes areas by hand.
(() => {
  const { T, esc, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="cs-dz"></div><p class="sn-err cs-err"></p>
    <div class="cs-ed lp-main" hidden>
      <div class="card-panel x-stack"><div class="cs-stage"><canvas class="cs-c"></canvas><div class="cs-cursor" hidden></div></div>
        <div class="x-row"><select class="cs-fmt" style="width:auto"><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select>
          <button type="button" class="btn primary cs-save">⬇ ${T("Download photo")}</button><button type="button" class="btn ghost cs-new">${T("Other picture")}</button></div></div>
      <div class="card-panel x-stack lp-side">
        <div class="x-tabs cs-tool">
          <button type="button" class="tab-btn active" data-t="pick">🎯 ${T("Pick color")}</button>
          <button type="button" class="tab-btn" data-t="keep">🖌 ${T("Paint color")}</button>
          <button type="button" class="tab-btn" data-t="gray">🩶 ${T("Paint gray")}</button>
        </div>
        <p class="x-faint cs-tip">${T("Click on the photo to keep that color. Click again for more colors.")}</p>
        <div class="cs-picks"></div>
        <label>${T("Tolerance")} <b class="cs-v">28</b><input type="range" data-k="tol" min="3" max="90" value="28"></label>
        <label>${T("Soft edges")} <b class="cs-v">14</b><input type="range" data-k="soft" min="0" max="60" value="14"></label>
        <label>${T("Ignore pale colors below")} <b class="cs-v">18</b><input type="range" data-k="minsat" min="0" max="80" value="18"></label>
        <label>${T("Brush size")} <b class="cs-v">40</b><input type="range" data-k="brush" min="5" max="200" value="40"></label>
        <label>${T("Black & white contrast")} <b class="cs-v">10</b><input type="range" data-k="bwc" min="0" max="100" value="10"></label>
        <div class="x-row"><button type="button" class="btn ghost small cs-undo">↶ ${T("Undo")}</button><button type="button" class="btn ghost small cs-reset">${T("Start over")}</button></div>
      </div></div></div>`;
  const $ = s => root.querySelector(s);
  const cv = $(".cs-c");
  let img = null, fname = "photo", tool = "pick", picks = [], strokes = [], history = [];
  const val = k => +root.querySelector(`input[data-k="${k}"]`).value;

  function hsv(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx / 255];
  }
  function strokesLayer(w, h, mode) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d"); x.lineCap = x.lineJoin = "round"; x.strokeStyle = "#fff"; x.fillStyle = "#fff";
    for (const s of strokes) {
      if (s.mode !== mode) continue;
      x.lineWidth = s.r * Math.max(w, h);
      x.beginPath(); s.pts.forEach(([a, b], i) => i ? x.lineTo(a * w, b * h) : x.moveTo(a * w, b * h));
      if (s.pts.length === 1) { x.arc(s.pts[0][0] * w, s.pts[0][1] * h, x.lineWidth / 2, 0, 7); x.fill(); } else x.stroke();
    }
    return x.getImageData(0, 0, w, h).data;
  }
  function draw(c, w, h) {
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h), p = d.data;
    const keep = strokes.some(s => s.mode === "keep") ? strokesLayer(w, h, "keep") : null, gray = strokes.some(s => s.mode === "gray") ? strokesLayer(w, h, "gray") : null;
    const tol = val("tol"), soft = val("soft"), minsat = val("minsat") / 100, con = 1 + val("bwc") / 100;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2];
      let m = 0;
      if (picks.length) {
        const [hh, ss, vv] = hsv(r, g, b);
        if (ss >= minsat && vv > .08) for (const pk of picks) {
          let dh = Math.abs(hh - pk); if (dh > 180) dh = 360 - dh;
          const a = dh <= tol ? 1 : soft && dh < tol + soft ? 1 - (dh - tol) / soft : 0;
          if (a > m) m = a;
        }
        if (m && ss < minsat + .1) m *= (ss - minsat) / .1;
      }
      if (keep && keep[i + 3]) m = Math.max(m, keep[i + 3] / 255);
      if (gray && gray[i + 3]) m = Math.min(m, 1 - gray[i + 3] / 255);
      if (m >= 1) continue;
      const l = Math.max(0, Math.min(255, (.299 * r + .587 * g + .114 * b - 128) * con + 128));
      p[i] = l + (r - l) * m; p[i + 1] = l + (g - l) * m; p[i + 2] = l + (b - l) * m;
    }
    x.putImageData(d, 0, 0);
  }
  let rq = 0;
  function render() {
    if (!img) return;
    cancelAnimationFrame(rq);
    rq = requestAnimationFrame(() => {
      const s = Math.min(1, Math.min(1400, $(".cs-stage").parentElement.clientWidth * devicePixelRatio) / img.width, 1000 / img.height);
      cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s); draw(cv, cv.width, cv.height);
    });
    $(".cs-picks").innerHTML = picks.length ? picks.map((h, i) => `<button type="button" class="cs-pick" data-i="${i}" title="${T("Remove")}" style="background:hsl(${h} 80% 50%)">×</button>`).join("")
      : `<span class="x-faint">${T("No color picked yet.")}</span>`;
  }
  function open(f) {
    fname = f.name.replace(/\.[^.]+$/, "");
    const im = new Image();
    im.onload = () => { img = im; picks = []; strokes = []; history = []; $(".cs-ed").hidden = false; $(".cs-dz").hidden = true; render(); };
    im.onerror = () => { $(".cs-err").textContent = T("This picture could not be opened."); };
    im.src = URL.createObjectURL(f);
  }
  window.ImgKit.dropzone($(".cs-dz"), { title: T("Drop a photo"), button: T("Choose photo"), onFiles: f => open(f[0]) });
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  $(".cs-stage").addEventListener("pointerdown", e => {
    if (!img) return;
    const [u, v] = pos(e);
    if (tool === "pick") {
      const t = document.createElement("canvas"); t.width = t.height = 5;
      t.getContext("2d").drawImage(img, u * img.width - 2, v * img.height - 2, 5, 5, 0, 0, 5, 5);
      const dd = t.getContext("2d").getImageData(0, 0, 5, 5).data; let r = 0, g = 0, b = 0;
      for (let i = 0; i < dd.length; i += 4) { r += dd[i]; g += dd[i + 1]; b += dd[i + 2]; }
      const [hh, ss] = hsv(r / 25, g / 25, b / 25);
      if (ss < .12) { window.Color.toast(T("That spot has almost no color. Pick a more colorful spot.")); return; }
      history.push(JSON.stringify([picks, strokes])); picks.push(Math.round(hh)); render(); return;
    }
    history.push(JSON.stringify([picks, strokes]));
    const s = { mode: tool, r: val("brush") / Math.max(cv.clientWidth, cv.clientHeight), pts: [[u, v]] };
    strokes.push(s); render();
    const st = $(".cs-stage"); st.setPointerCapture(e.pointerId);
    const mv = m => { s.pts.push(pos(m)); render(); };
    const up = () => { st.removeEventListener("pointermove", mv); st.removeEventListener("pointerup", up); };
    st.addEventListener("pointermove", mv); st.addEventListener("pointerup", up);
  });
  // brush outline
  $(".cs-stage").addEventListener("pointermove", e => {
    const c = $(".cs-cursor"); c.hidden = tool === "pick";
    if (tool === "pick") return;
    const r = $(".cs-stage").getBoundingClientRect(), d = val("brush");
    Object.assign(c.style, { width: d + "px", height: d + "px", left: e.clientX - r.left - d / 2 + "px", top: e.clientY - r.top - d / 2 + "px" });
  });
  $(".cs-stage").addEventListener("pointerleave", () => { $(".cs-cursor").hidden = true; });
  $(".cs-tool").addEventListener("click", e => {
    const b = e.target.closest("[data-t]"); if (!b) return; tool = b.dataset.t;
    root.querySelectorAll(".cs-tool .tab-btn").forEach(x => x.classList.toggle("active", x === b));
    $(".cs-tip").textContent = tool === "pick" ? T("Click on the photo to keep that color. Click again for more colors.") : tool === "keep" ? T("Paint over areas that should stay in color.") : T("Paint over areas that should turn black & white.");
  });
  $(".cs-picks").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) { history.push(JSON.stringify([picks, strokes])); picks.splice(+b.dataset.i, 1); render(); } });
  root.querySelectorAll("input[type=range]").forEach(i => i.addEventListener("input", () => { i.parentElement.querySelector(".cs-v").textContent = i.value; if (i.dataset.k !== "brush") render(); }));
  $(".cs-undo").addEventListener("click", () => { if (history.length) { [picks, strokes] = JSON.parse(history.pop()); render(); } });
  $(".cs-reset").addEventListener("click", () => { history.push(JSON.stringify([picks, strokes])); picks = []; strokes = []; render(); });
  $(".cs-new").addEventListener("click", () => { $(".cs-ed").hidden = true; $(".cs-dz").hidden = false; img = null; });
  window.addEventListener("resize", render);
  $(".cs-save").addEventListener("click", () => {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; draw(c, img.width, img.height);
    const f = $(".cs-fmt").value;
    c.toBlob(b => save(`${fname} (color splash).${f}`, b), { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[f], .93);
  });
  void esc;
})();
