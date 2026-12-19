// Tilt-shift: a sharp band (or circle), smooth growing blur outside it, plus a saturation/contrast boost.
(() => {
  const { T, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="ts-dz"></div><p class="sn-err ts-err"></p>
    <div class="ts-ed lp-main" hidden>
      <div class="card-panel x-stack"><div class="ts-stage"><canvas class="ts-c"></canvas><svg class="ts-guide"></svg></div>
        <p class="x-faint">${T("Drag on the photo to move the sharp area.")}</p>
        <div class="x-row"><select class="ts-fmt" style="width:auto"><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select>
          <button type="button" class="btn primary ts-save">⬇ ${T("Download photo")}</button><button type="button" class="btn ghost ts-new">${T("Other picture")}</button></div></div>
      <div class="card-panel x-stack lp-side">
        <div class="x-tabs ts-mode"><button type="button" class="tab-btn active" data-m="linear">${T("Band")}</button><button type="button" class="tab-btn" data-m="radial">${T("Circle")}</button></div>
        ${[["size", "Sharp area", 5, 80, 22], ["fall", "Soft transition", 2, 60, 20], ["angle", "Angle", -90, 90, 0], ["blur", "Blur", 1, 30, 12], ["sat", "Saturation", 0, 100, 35], ["con", "Contrast", 0, 100, 20], ["vig", "Vignette", 0, 100, 15]]
          .map(([k, n, a, b, v]) => `<label class="ts-l" data-k="${k}">${T(n)} <b class="ts-v">${v}</b><input type="range" data-k="${k}" min="${a}" max="${b}" value="${v}"></label>`).join("")}
        <label class="x-check"><input type="checkbox" class="ts-show" checked> ${T("Show guide lines")}</label>
      </div></div></div>`;
  const $ = s => root.querySelector(s);
  const cv = $(".ts-c"), guide = $(".ts-guide");
  let img = null, fname = "photo", mode = "linear", cx = .5, cy = .55;
  const val = k => +root.querySelector(`input[data-k="${k}"]`).value;

  // Blur without ctx.filter (works in every browser): shrink in steps, then enlarge smoothly.
  function blurred(src, w, h, radius) {
    const f = Math.max(1, radius / 2.2);
    let c = document.createElement("canvas"), cw = Math.max(2, Math.round(w / f)), ch = Math.max(2, Math.round(h / f));
    c.width = cw; c.height = ch;
    const x = c.getContext("2d"); x.imageSmoothingQuality = "high";
    if (f > 4) { // two steps avoid aliasing
      const m = document.createElement("canvas"); m.width = Math.round(w / 2); m.height = Math.round(h / 2);
      const mx = m.getContext("2d"); mx.imageSmoothingQuality = "high"; mx.drawImage(src, 0, 0, m.width, m.height);
      x.drawImage(m, 0, 0, cw, ch);
    } else x.drawImage(src, 0, 0, cw, ch);
    const out = document.createElement("canvas"); out.width = w; out.height = h;
    const o = out.getContext("2d"); o.imageSmoothingQuality = "high"; o.drawImage(c, 0, 0, w, h);
    return out;
  }
  // Mask that is 0 inside the sharp area and 1 far outside it.
  function masked(layer, w, h, inner, outer) {
    const x = layer.getContext("2d"); x.globalCompositeOperation = "destination-in";
    const ang = val("angle") * Math.PI / 180, px = cx * w, py = cy * h, D = Math.hypot(w, h);
    let g;
    if (mode === "radial") {
      g = x.createRadialGradient(px, py, inner * D / 2, px, py, Math.max(inner * D / 2 + 1, outer * D / 2));
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,1)");
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    } else {
      const nx = -Math.sin(ang), ny = Math.cos(ang), a = inner * h / 2, b = Math.max(a + 1, outer * h / 2);
      g = x.createLinearGradient(px - nx * b, py - ny * b, px + nx * b, py + ny * b);
      const t0 = (b - a) / (2 * b), t1 = (b + a) / (2 * b);
      g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(t0, "rgba(0,0,0,0)"); g.addColorStop(t1, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,1)");
      x.fillStyle = g; x.fillRect(-w, -h, w * 3, h * 3);
    }
    x.globalCompositeOperation = "source-over";
    return layer;
  }
  function draw(c, w, h) {
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    const size = val("size") / 100, fall = val("fall") / 100, r = val("blur") * Math.max(w, h) / 1000;
    // two blur levels give the growing blur of a real lens
    x.drawImage(masked(blurred(c, w, h, r * .45), w, h, size, size + fall * .6), 0, 0);
    x.drawImage(masked(blurred(c, w, h, r), w, h, size + fall * .5, size + fall * 1.4), 0, 0);
    const sat = 1 + val("sat") / 100, con = 1 + val("con") / 120;
    if (sat !== 1 || con !== 1) {
      const d = x.getImageData(0, 0, w, h), p = d.data;
      for (let i = 0; i < p.length; i += 4) {
        let r2 = p[i], g2 = p[i + 1], b2 = p[i + 2]; const l = .299 * r2 + .587 * g2 + .114 * b2;
        r2 = l + (r2 - l) * sat; g2 = l + (g2 - l) * sat; b2 = l + (b2 - l) * sat;
        p[i] = (r2 - 128) * con + 128; p[i + 1] = (g2 - 128) * con + 128; p[i + 2] = (b2 - 128) * con + 128;
      }
      x.putImageData(d, 0, 0);
    }
    const v = val("vig") / 100;
    if (v) { const g = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .3, w / 2, h / 2, Math.hypot(w, h) / 2); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${v * .7})`); x.fillStyle = g; x.fillRect(0, 0, w, h); }
  }
  let rq = 0;
  function render() {
    if (!img) return;
    cancelAnimationFrame(rq);
    rq = requestAnimationFrame(() => {
      const s = Math.min(1, Math.min(1400, $(".ts-stage").parentElement.clientWidth * devicePixelRatio) / img.width, 1000 / img.height);
      const w = Math.round(img.width * s), h = Math.round(img.height * s);
      cv.width = w; cv.height = h; draw(cv, w, h);
      // guide lines
      guide.setAttribute("viewBox", `0 0 ${w} ${h}`);
      if (!$(".ts-show").checked) { guide.innerHTML = ""; return; }
      const size = val("size") / 100, fall = val("fall") / 100, px = cx * w, py = cy * h, ang = val("angle");
      if (mode === "radial") {
        const D = Math.hypot(w, h) / 2;
        guide.innerHTML = `<circle cx="${px}" cy="${py}" r="${size * D}" class="g1"/><circle cx="${px}" cy="${py}" r="${(size + fall) * D}" class="g2"/>`;
      } else {
        const L = Math.hypot(w, h) * 2, a = size * h / 2, b = (size + fall) * h / 2;
        const line = (o, cls) => `<line x1="${-L}" y1="${o}" x2="${L}" y2="${o}" class="${cls}"/>`;
        guide.innerHTML = `<g transform="translate(${px} ${py}) rotate(${ang})">${line(-a, "g1")}${line(a, "g1")}${line(-b, "g2")}${line(b, "g2")}<circle r="6" class="g1"/></g>`;
      }
    });
  }
  function open(f) {
    fname = f.name.replace(/\.[^.]+$/, "");
    const im = new Image();
    im.onload = () => { img = im; $(".ts-ed").hidden = false; $(".ts-dz").hidden = true; render(); };
    im.onerror = () => { $(".ts-err").textContent = T("This picture could not be opened."); };
    im.src = URL.createObjectURL(f);
  }
  window.ImgKit.dropzone($(".ts-dz"), { title: T("Drop a photo (ideally taken from above)"), button: T("Choose photo"), onFiles: f => open(f[0]) });
  root.querySelectorAll("input[type=range]").forEach(i => i.addEventListener("input", () => { i.parentElement.querySelector(".ts-v").textContent = i.value; render(); }));
  $(".ts-show").addEventListener("change", render);
  $(".ts-mode").addEventListener("click", e => { const b = e.target.closest("[data-m]"); if (!b) return; mode = b.dataset.m; root.querySelectorAll(".ts-mode .tab-btn").forEach(x => x.classList.toggle("active", x === b)); root.querySelector('.ts-l[data-k="angle"]').hidden = mode === "radial"; render(); });
  $(".ts-stage").addEventListener("pointerdown", e => {
    const st = $(".ts-stage"); st.setPointerCapture(e.pointerId);
    const mv = m => { const r = cv.getBoundingClientRect(); cx = Math.max(0, Math.min(1, (m.clientX - r.left) / r.width)); cy = Math.max(0, Math.min(1, (m.clientY - r.top) / r.height)); render(); };
    mv(e); const up = () => { st.removeEventListener("pointermove", mv); st.removeEventListener("pointerup", up); };
    st.addEventListener("pointermove", mv); st.addEventListener("pointerup", up);
  });
  $(".ts-new").addEventListener("click", () => { $(".ts-ed").hidden = true; $(".ts-dz").hidden = false; img = null; });
  window.addEventListener("resize", render);
  $(".ts-save").addEventListener("click", () => {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; draw(c, img.width, img.height);
    const f = $(".ts-fmt").value;
    c.toBlob(b => save(`${fname} (tilt-shift).${f}`, b), { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[f], .93);
  });
})();
