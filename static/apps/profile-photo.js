// Profile Photo Maker: position and zoom a photo inside a circle, add a background and a ring.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const PRESETS = ["#9bc139", "#1abc9c", "#3b82f6", "#a855f7", "#f43f5e", "#f59e0b", "#202020", "#ffffff"];
  const st = { shape: "circle", zoom: 1, px: 0, py: 0, bgOn: false, bg: "#1abc9c", bg2: "#9bc139", grad: true, ring: 0, ringColor: "#ffffff", size: 1024 };
  let img = null, name = "profile";
  root.innerHTML = `
    <div class="ik-start card-panel"></div>
    <div class="ik-grid" hidden>
      <div class="card-panel ik-stage-wrap pp-wrap"><canvas class="pp-canvas" width="440" height="440"></canvas>
        <p class="hint-line">${T("Drag to move. Scroll or use the slider to zoom.")}</p>
        <div class="pp-previews"><canvas width="96" height="96"></canvas><canvas width="48" height="48"></canvas><canvas width="32" height="32"></canvas></div></div>
      <div class="card-panel ik-side">
        <h3>${T("Shape")}</h3>
        <div class="ik-chips pp-shapes">${[["circle", T("Circle")], ["rounded", T("Rounded")], ["square", T("Square")]].map(([v, l]) => `<button type="button" class="tab-btn" data-s="${v}">${l}</button>`).join("")}</div>
        <div class="opt"><label>${T("Zoom")}</label><input type="range" min="100" max="400" class="pp-zoom"></div>
        <h3>${T("Background")}</h3>
        <label class="check"><input type="checkbox" class="pp-bg-on"> ${T("Fill the background (for photos with transparent background)")}</label>
        <div class="pp-bg" hidden>
          <div class="pp-presets">${PRESETS.map(c => `<button type="button" style="background:${c}" data-c="${c}" title="${c}"></button>`).join("")}</div>
          <div class="ik-fields"><div class="opt"><label>${T("Color")}</label><input type="color" class="pp-c1"></div>
            <div class="opt"><label>${T("Second color")}</label><input type="color" class="pp-c2"></div></div>
          <label class="check"><input type="checkbox" class="pp-grad"> ${T("Gradient")}</label>
        </div>
        <h3>${T("Ring")}</h3>
        <div class="ik-fields"><div class="opt"><label>${T("Width")} <b class="pp-ring-v"></b></label><input type="range" min="0" max="60" class="pp-ring"></div>
          <div class="opt"><label>${T("Color")}</label><input type="color" class="pp-ring-c"></div></div>
        <div class="opt"><label>${T("Size (px)")}</label><select class="pp-size"><option>256</option><option>512</option><option>1024</option><option>2048</option></select></div>
        <h3>${T("Download")}</h3>
        <div class="ik-save"></div>
        <div class="actions left"><button type="button" class="btn small ghost ik-new">${T("Choose another image")}</button></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const canvas = $(".pp-canvas");

  const pick = K.dropzone($(".ik-start"), {
    onImages([im], [file]) {
      img = im; name = K.baseName(file); Object.assign(st, { zoom: 1, px: 0, py: 0 });
      $(".ik-start").hidden = true; $(".ik-grid").hidden = false; paint();
    },
  });
  $(".ik-new").addEventListener("click", () => pick.open());

  function clip(c, S) {
    c.beginPath();
    if (st.shape === "circle") c.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
    else if (st.shape === "rounded" && c.roundRect) c.roundRect(0, 0, S, S, S * 0.18);
    else c.rect(0, 0, S, S);
  }
  function geom(S) {
    const iw = img.naturalWidth, ih = img.naturalHeight, k = Math.max(S / iw, S / ih) * st.zoom;
    const dw = iw * k, dh = ih * k, ox = (dw - S) / 2, oy = (dh - S) / 2;
    return { dw, dh, ox, oy, x: -ox + st.px * ox, y: -oy + st.py * oy };
  }
  function render(c, S, ui) {
    c.clearRect(0, 0, S, S);
    if (ui) { // dim the full photo outside the shape so people see what is cut off
      const g = geom(S);
      c.globalAlpha = 0.25; c.drawImage(img, g.x, g.y, g.dw, g.dh); c.globalAlpha = 1;
    }
    c.save(); clip(c, S); c.clip();
    if (st.bgOn) {
      if (st.grad) { const gr = c.createLinearGradient(0, 0, S, S); gr.addColorStop(0, st.bg); gr.addColorStop(1, st.bg2); c.fillStyle = gr; } else c.fillStyle = st.bg;
      c.fillRect(0, 0, S, S);
    }
    const g = geom(S);
    c.drawImage(img, g.x, g.y, g.dw, g.dh);
    if (st.ring > 0) {
      const w = st.ring / 1024 * S * 2; // ring width is relative to a 1024px photo; stroke is clipped to the inside half
      c.lineWidth = w; c.strokeStyle = st.ringColor; clip(c, S); c.stroke();
    }
    c.restore();
  }
  function paint() {
    if (!img) return;
    const S = canvas.width;
    render(canvas.getContext("2d"), S, true);
    root.querySelectorAll(".pp-previews canvas").forEach(p => render(p.getContext("2d"), p.width, false));
    root.querySelectorAll(".pp-shapes .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.s === st.shape));
    $(".pp-zoom").value = Math.round(st.zoom * 100);
    $(".pp-bg-on").checked = st.bgOn; $(".pp-bg").hidden = !st.bgOn;
    $(".pp-c1").value = st.bg; $(".pp-c2").value = st.bg2; $(".pp-grad").checked = st.grad;
    $(".pp-c2").closest(".opt").hidden = !st.grad;
    $(".pp-ring").value = st.ring; $(".pp-ring-v").textContent = st.ring; $(".pp-ring-c").value = st.ringColor; $(".pp-size").value = st.size;
  }
  let s0 = null;
  K.drag(canvas, {
    start() { s0 = { px: st.px, py: st.py }; },
    move(dx, dy) {
      const k = canvas.width / canvas.getBoundingClientRect().width, g = geom(canvas.width);
      st.px = g.ox ? Math.max(-1, Math.min(1, s0.px + dx * k / g.ox)) : 0;
      st.py = g.oy ? Math.max(-1, Math.min(1, s0.py + dy * k / g.oy)) : 0;
      paint();
    },
  });
  canvas.addEventListener("wheel", e => { e.preventDefault(); st.zoom = Math.max(1, Math.min(4, st.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06))); paint(); }, { passive: false });
  root.querySelectorAll(".pp-shapes .tab-btn").forEach(b => b.addEventListener("click", () => { st.shape = b.dataset.s; paint(); }));
  root.querySelectorAll(".pp-presets button").forEach(b => b.addEventListener("click", () => { st.bg = b.dataset.c; st.grad = false; paint(); }));
  const on = (sel, ev, fn) => $(sel).addEventListener(ev, e => { fn(e.target); paint(); });
  on(".pp-zoom", "input", t => { st.zoom = t.value / 100; });
  on(".pp-bg-on", "change", t => { st.bgOn = t.checked; });
  on(".pp-c1", "input", t => { st.bg = t.value; });
  on(".pp-c2", "input", t => { st.bg2 = t.value; });
  on(".pp-grad", "change", t => { st.grad = t.checked; });
  on(".pp-ring", "input", t => { st.ring = +t.value; });
  on(".pp-ring-c", "input", t => { st.ringColor = t.value; });
  on(".pp-size", "change", t => { st.size = +t.value; });

  K.exportBar($(".ik-save"), () => {
    const c = document.createElement("canvas");
    c.width = c.height = st.size;
    render(c.getContext("2d"), st.size, false);
    return c;
  }, () => `${name}-profile`, { formats: ["PNG", "WEBP", "JPG"] });
})();
