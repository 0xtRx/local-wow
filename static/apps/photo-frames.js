// Photo frames & borders: polaroid, film strip, passe-partout, gallery, wood and more; one or many photos.
(() => {
  const { T, esc, save, zip } = window.LWX;
  const root = document.getElementById("app-root");
  const STYLES = [["polaroid", "Polaroid"], ["simple", "Simple border"], ["mat", "Passe-partout"], ["gallery", "Gallery frame"], ["wood", "Wooden frame"],
    ["shadow", "Rounded with shadow"], ["film", "Film strip"], ["deckle", "Deckled edge"], ["double", "Double line"], ["square", "Square for social media"]];
  root.innerHTML = `<div class="x-stack"><div class="pf-dz"></div>
    <div class="pf-ed lp-main" hidden>
      <div class="card-panel x-stack"><div class="if-strip pf-strip"></div><div class="pf-stage"><canvas class="pf-c"></canvas></div>
        <div class="x-row"><select class="pf-fmt" style="width:auto"><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select>
          <button type="button" class="btn primary pf-save">⬇ ${T("Download photo")}</button><button type="button" class="btn primary pf-all" hidden></button>
          <label class="btn ghost">＋ ${T("Add photos")}<input type="file" class="pf-more" accept="image/*" multiple hidden></label></div></div>
      <div class="card-panel x-stack lp-side">
        <div class="pf-styles">${STYLES.map(([k, n], i) => `<button type="button" class="pf-st${i ? "" : " on"}" data-s="${k}"><i class="pf-ico pf-ico-${k}"></i>${T(n)}</button>`).join("")}</div>
        <label>${T("Frame color")} <input type="color" class="pf-color" value="#ffffff"></label>
        <label class="pf-bgl">${T("Background")} <input type="color" class="pf-bg" value="#e9e5df"></label>
        <label>${T("Width")} <b class="pf-v">6</b><input type="range" class="pf-w" min="1" max="20" value="6"></label>
        <label>${T("Caption")} <input type="text" class="pf-cap" placeholder="${T("e.g. Summer 2026")}"></label>
        <label>${T("Caption font")} <select class="pf-font"><option value="hand">${T("Handwriting")}</option><option value="sans">${T("Sans-serif")}</option><option value="serif">${T("Serif")}</option><option value="mono">${T("Typewriter")}</option></select></label>
        <label>${T("Caption color")} <input type="color" class="pf-capc" value="#333333"></label>
      </div></div></div>`;
  const $ = s => root.querySelector(s);
  let photos = [], sel = 0, style = "polaroid";
  const FONTS = { hand: '"Segoe Print","Bradley Hand","Comic Sans MS","Comic Neue",cursive', sans: "Inter,system-ui,sans-serif", serif: "Georgia,'DejaVu Serif',serif", mono: "'Courier New','DejaVu Sans Mono',monospace" };
  const DEF = { polaroid: "#ffffff", simple: "#ffffff", mat: "#f4f1ea", gallery: "#151515", wood: "#7a4b2a", shadow: "#ffffff", film: "#111111", deckle: "#fbf8f1", double: "#ffffff", square: "#ffffff" };

  function rr(x, X, Y, W, H, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
  // Draws the framed photo; returns the canvas.
  function frame(im, maxSide = 0) {
    const k = maxSide ? Math.min(1, maxSide / Math.max(im.width, im.height)) : 1, iw = Math.round(im.width * k), ih = Math.round(im.height * k);
    const base = Math.min(iw, ih), b = Math.round(base * +$(".pf-w").value / 100), col = $(".pf-color").value, cap = $(".pf-cap").value.trim();
    const capFont = FONTS[$(".pf-font").value], capCol = $(".pf-capc").value;
    let W, H, px, py, c, x, seed = 7;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const mk = (w, h) => { c = document.createElement("canvas"); c.width = W = Math.round(w); c.height = H = Math.round(h); x = c.getContext("2d"); };
    const caption = (cx, cy, size) => { if (!cap) return; x.fillStyle = capCol; x.font = `${size}px ${capFont}`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(cap, cx, cy, W * .9); };
    switch (style) {
      case "polaroid": {
        const s = Math.max(b, base * .05), bottom = s * 3.6; mk(iw + s * 2, ih + s + bottom);
        x.fillStyle = col; x.fillRect(0, 0, W, H); px = s; py = s; x.drawImage(im, px, py, iw, ih);
        x.strokeStyle = "rgba(0,0,0,.08)"; x.strokeRect(px + .5, py + .5, iw - 1, ih - 1); caption(W / 2, ih + s + bottom / 2, bottom * .32); break;
      }
      case "square": {
        const side = Math.max(iw, ih) + b * 2; mk(side, side + (cap ? b * 2 : 0));
        x.fillStyle = col; x.fillRect(0, 0, W, H); x.drawImage(im, (side - iw) / 2, (side - ih) / 2, iw, ih); caption(W / 2, side + b * .7, Math.max(14, b * .9)); break;
      }
      case "simple": mk(iw + b * 2, ih + b * 2 + (cap ? b * 2.4 : 0)); x.fillStyle = col; x.fillRect(0, 0, W, H); x.drawImage(im, b, b, iw, ih); caption(W / 2, ih + b * 2.2, Math.max(14, b)); break;
      case "double": {
        mk(iw + b * 2, ih + b * 2 + (cap ? b * 2 : 0)); x.fillStyle = col; x.fillRect(0, 0, W, H); x.drawImage(im, b, b, iw, ih);
        x.strokeStyle = capCol; x.lineWidth = Math.max(1, b * .06); const o1 = b * .35, o2 = b * .55;
        x.strokeRect(o1, o1, W - o1 * 2, H - o1 * 2); x.strokeRect(o2, o2, W - o2 * 2, H - o2 * 2); caption(W / 2, ih + b * 1.9, Math.max(14, b * .8)); break;
      }
      case "mat": case "gallery": {
        const matC = style === "mat" ? col : "#f6f4ef", frameC = style === "mat" ? "#2b2b2b" : col, fw = Math.max(4, b * .6), mat = b * 1.6;
        mk(iw + (mat + fw) * 2, ih + (mat + fw) * 2 + (cap ? mat * .6 : 0));
        x.fillStyle = frameC; x.fillRect(0, 0, W, H); x.fillStyle = matC; x.fillRect(fw, fw, W - fw * 2, H - fw * 2);
        x.drawImage(im, fw + mat, fw + mat, iw, ih);
        x.strokeStyle = "rgba(0,0,0,.25)"; x.lineWidth = Math.max(1, mat * .04); x.strokeRect(fw + mat - 1, fw + mat - 1, iw + 2, ih + 2);
        const g = x.createLinearGradient(0, 0, 0, fw * 2); g.addColorStop(0, "rgba(0,0,0,.25)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(fw, fw, W - fw * 2, fw * 1.5);
        caption(W / 2, fw + mat + ih + mat * .75, Math.max(14, mat * .28)); break;
      }
      case "wood": {
        const fw = Math.max(10, b * 1.4); mk(iw + fw * 2, ih + fw * 2);
        x.fillStyle = col; x.fillRect(0, 0, W, H);
        for (let i = 0; i < 160; i++) { x.strokeStyle = `rgba(${i % 2 ? "0,0,0" : "255,255,255"},${.03 + rand() * .05})`; x.lineWidth = rand() * 2 + .5; const yy = rand() * H; x.beginPath(); x.moveTo(0, yy); x.bezierCurveTo(W / 3, yy + rand() * 8 - 4, W * 2 / 3, yy + rand() * 8 - 4, W, yy); x.stroke(); }
        // bevel: light top-left, dark bottom-right
        const bev = (pts, c2) => { x.fillStyle = c2; x.beginPath(); pts.forEach(([a, bb], i) => i ? x.lineTo(a, bb) : x.moveTo(a, bb)); x.fill(); };
        bev([[0, 0], [W, 0], [W - fw, fw], [fw, fw]], "rgba(255,255,255,.18)"); bev([[0, 0], [fw, fw], [fw, H - fw], [0, H]], "rgba(255,255,255,.1)");
        bev([[W, 0], [W, H], [W - fw, H - fw], [W - fw, fw]], "rgba(0,0,0,.2)"); bev([[0, H], [W, H], [W - fw, H - fw], [fw, H - fw]], "rgba(0,0,0,.3)");
        x.drawImage(im, fw, fw, iw, ih); x.strokeStyle = "rgba(0,0,0,.5)"; x.lineWidth = 2; x.strokeRect(fw, fw, iw, ih); break;
      }
      case "shadow": {
        const pad = Math.max(b * 2, base * .06), r = base * .04; mk(iw + pad * 2, ih + pad * 2 + (cap ? pad * .7 : 0));
        x.fillStyle = $(".pf-bg").value; x.fillRect(0, 0, W, H);
        x.save(); x.shadowColor = "rgba(0,0,0,.35)"; x.shadowBlur = pad * .6; x.shadowOffsetY = pad * .15; rr(x, pad, pad, iw, ih, r); x.fillStyle = "#000"; x.fill(); x.restore();
        x.save(); rr(x, pad, pad, iw, ih, r); x.clip(); x.drawImage(im, pad, pad, iw, ih); x.restore();
        if (col.toLowerCase() !== "#ffffff") { x.strokeStyle = col; x.lineWidth = Math.max(2, b * .3); rr(x, pad, pad, iw, ih, r); x.stroke(); }
        caption(W / 2, pad + ih + pad * .85, Math.max(14, pad * .35)); break;
      }
      case "film": {
        const band = Math.max(ih * .13, 24), gap = Math.max(4, iw * .02); mk(iw + gap * 2, ih + band * 2);
        x.fillStyle = col; x.fillRect(0, 0, W, H); x.drawImage(im, gap, band, iw, ih);
        const hw = band * .32, hh = band * .42, step = hw * 2.1; x.fillStyle = "#f3efe6";
        for (let X = step * .4; X < W - hw; X += step) { rr(x, X, band * .29, hw, hh, hw * .2); x.fill(); rr(x, X, H - band * .29 - hh, hw, hh, hw * .2); x.fill(); }
        x.fillStyle = "#e2a93b"; x.font = `600 ${band * .2}px monospace`; x.textBaseline = "middle"; x.textAlign = "left";
        x.fillText(cap || "LOCALWOW 400", gap, band * .12 + band * .02); x.textAlign = "right"; x.fillText(`${(sel % 36) + 1}A ▸`, W - gap, H - band * .1); break;
      }
      case "deckle": {
        const s = Math.max(b, base * .04), bottom = cap ? s * 2.4 : s; mk(iw + s * 2, ih + s + bottom);
        x.fillStyle = $(".pf-bg").value; x.fillRect(0, 0, W, H);
        x.beginPath(); const j = s * .22, n = 90;
        for (let i = 0; i <= n; i++) x.lineTo(W * i / n, (i % 2 ? j : 0) + rand() * j * .4);
        for (let i = 0; i <= n; i++) x.lineTo(W - (i % 2 ? j : 0) - rand() * j * .4, H * i / n);
        for (let i = n; i >= 0; i--) x.lineTo(W * i / n, H - (i % 2 ? j : 0) - rand() * j * .4);
        for (let i = n; i >= 0; i--) x.lineTo((i % 2 ? j : 0) + rand() * j * .4, H * i / n);
        x.closePath(); x.fillStyle = col; x.fill(); x.drawImage(im, s, s, iw, ih); caption(W / 2, ih + s + bottom / 2, Math.max(14, s * .8)); break;
      }
    }
    return c;
  }
  function render() {
    if (!photos.length) return;
    const c = frame(photos[sel].img, 1400), cv = $(".pf-c");
    cv.width = c.width; cv.height = c.height; cv.getContext("2d").drawImage(c, 0, 0);
    $(".pf-bgl").hidden = style !== "shadow" && style !== "deckle";
    $(".pf-strip").hidden = photos.length < 2;
    $(".pf-strip").innerHTML = photos.map((p, i) => `<button type="button" class="if-ph${i === sel ? " on" : ""}" data-p="${i}"><img src="${p.url}" alt=""></button>`).join("");
    const all = $(".pf-all"); all.hidden = photos.length < 2; all.textContent = "⬇ " + T("Download all ({n})", { n: photos.length });
  }
  function add(files) {
    const list = [...files].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name));
    let left = list.length;
    list.forEach(f => {
      const url = URL.createObjectURL(f), im = new Image(), p = { name: f.name.replace(/\.[^.]+$/, ""), url, img: im };
      photos.push(p);
      im.onload = () => { if (--left === 0) { $(".pf-ed").hidden = false; $(".pf-dz").hidden = true; render(); } };
      im.onerror = () => { photos.splice(photos.indexOf(p), 1); if (--left === 0 && photos.length) render(); };
      im.src = url;
    });
  }
  window.ImgKit.dropzone($(".pf-dz"), { multiple: true, title: T("Drop one or more photos"), button: T("Choose photos"), onFiles: add });
  $(".pf-more").addEventListener("change", e => { add(e.target.files); e.target.value = ""; });
  $(".pf-strip").addEventListener("click", e => { const b = e.target.closest("[data-p]"); if (b) { sel = +b.dataset.p; render(); } });
  $(".pf-styles").addEventListener("click", e => {
    const b = e.target.closest("[data-s]"); if (!b) return; style = b.dataset.s;
    root.querySelectorAll(".pf-st").forEach(x => x.classList.toggle("on", x === b));
    $(".pf-color").value = DEF[style]; render();
  });
  root.addEventListener("input", e => { if (e.target.closest(".lp-side")) { if (e.target.matches(".pf-w")) $(".pf-v").textContent = e.target.value; render(); } });
  const out = async p => { const c = frame(p.img), f = $(".pf-fmt").value; return { blob: await new Promise(r => c.toBlob(r, { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[f], .93)), name: `${p.name} (frame).${f}` }; };
  $(".pf-save").addEventListener("click", async () => { const r = await out(photos[sel]); save(r.name, r.blob); });
  $(".pf-all").addEventListener("click", async () => {
    const entries = []; for (const p of photos) { const r = await out(p); entries.push({ name: r.name, data: r.blob }); }
    save(T("framed photos") + ".zip", await zip(entries));
  });
  void esc;
})();
