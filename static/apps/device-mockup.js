// Device Mockups: draws phone, tablet, laptop, monitor and browser frames around a screenshot on a canvas.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  // screen w/h in px, plus frame geometry
  const DEV = {
    browser: { n: T("Browser window"), sw: 1440, sh: 900 },
    laptop: { n: T("Laptop"), sw: 1440, sh: 900 },
    monitor: { n: T("Monitor"), sw: 1600, sh: 900 },
    tablet: { n: T("Tablet"), sw: 1024, sh: 1366 },
    "tablet-l": { n: T("Tablet (landscape)"), sw: 1366, sh: 1024 },
    phone: { n: T("Phone"), sw: 780, sh: 1688 },
    "phone-l": { n: T("Phone (landscape)"), sw: 1688, sh: 780 },
  };
  const BG = { none: T("Transparent"), solid: T("Color"), grad1: "Lime → Teal", grad2: "Sunset", grad3: "Ocean", grad4: "Graphite" };
  const GRAD = { grad1: ["#9bc139", "#1abc9c"], grad2: ["#f2711c", "#c2418f"], grad3: ["#4c84f0", "#1abc9c"], grad4: ["#2b2b2b", "#555555"] };
  root.innerHTML = `
    <div class="mm2">
      <div class="card-panel mm2-stage dm-stage"><div class="dm-drop"></div><canvas class="dm-cv" hidden></canvas></div>
      <aside class="card-panel mm2-side">
        <div class="opt"><label>${T("Device")}</label><div class="ik-chips dm-devs">${Object.entries(DEV).map(([k, d]) => `<button type="button" class="tab-btn${k === "browser" ? " active" : ""}" data-d="${k}">${d.n}</button>`).join("")}</div></div>
        <div class="opt"><label>${T("Frame")}</label><div class="ik-chips dm-frames"><button type="button" class="tab-btn active" data-f="dark">${T("Dark")}</button><button type="button" class="tab-btn" data-f="light">${T("Light")}</button></div></div>
        <div class="opt dm-url"><label>${T("Address bar")}</label><input type="text" class="dm-urlv" value="localwow.lan"></div>
        <div class="opt"><label>${T("Background")}</label><select class="dm-bg">${Object.entries(BG).map(([k, v]) => `<option value="${k}"${k === "grad1" ? " selected" : ""}>${v}</option>`).join("")}</select></div>
        <div class="opt dm-colw" hidden><label>${T("Background color")}</label><input type="color" class="dm-col" value="#f0f0f0"></div>
        <div class="opt"><label>${T("Padding")}</label><input type="range" class="dm-pad" min="0" max="25" value="10"></div>
        <label class="check"><input type="checkbox" class="dm-shadow" checked> ${T("Shadow")}</label>
        <div class="opt"><label>${T("Image fit")}</label><select class="dm-fit"><option value="cover">${T("Fill the screen (crop)")}</option><option value="top">${T("Fill width, show top")}</option><option value="contain">${T("Show everything")}</option></select></div>
        <div class="ik-chips"><button type="button" class="btn primary dm-dl" disabled>${T("Download PNG")}</button><button type="button" class="btn ghost dm-new" hidden>${T("Other image")}</button></div>
      </aside>
    </div>`;
  const $ = s => root.querySelector(s);
  const cv = $(".dm-cv"), main = cv.getContext("2d");
  let ctx = main;
  let img = null, name = "mockup", dev = "browser", frame = "dark";
  const dz = K.dropzone($(".dm-drop"), { accept: "image/*", title: T("Drop a screenshot"), button: T("Choose screenshot"), onFiles: async fs => {
    const im = new Image(); im.src = URL.createObjectURL(fs[0]); await im.decode(); img = im; name = fs[0].name.replace(/\.[^.]+$/, "") + "-mockup";
    $(".dm-drop").hidden = true; cv.hidden = false; $(".dm-new").hidden = false; $(".dm-dl").disabled = false;
    if (im.width < im.height && !dev.startsWith("phone") && !dev.startsWith("tablet")) dev = "phone", sync();
    draw();
  } });
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
  function screen(x, y, w, h, r) {
    ctx.save(); rr(x, y, w, h, r); ctx.clip(); ctx.fillStyle = "#fff"; ctx.fillRect(x, y, w, h);
    const fit = $(".dm-fit").value, s = fit === "contain" ? Math.min(w / img.width, h / img.height) : fit === "top" ? w / img.width : Math.max(w / img.width, h / img.height);
    const iw = img.width * s, ih = img.height * s;
    ctx.drawImage(img, x + (w - iw) / 2, fit === "top" ? y : y + (h - ih) / 2, iw, ih);
    ctx.restore();
  }
  function draw() {
    if (!img) return;
    const d = DEV[dev], dark = frame === "dark", body = dark ? "#1c1c1e" : "#e8e8ea", edge = dark ? "#3a3a3c" : "#c7c7cc";
    const sw = d.sw, sh = d.sh; let W, H, paint;
    if (dev === "browser") {
      const bar = 76; W = sw; H = sh + bar;
      paint = (ox, oy) => {
        rr(ox, oy, W, H, 18); ctx.fillStyle = dark ? "#2b2b2b" : "#f3f3f3"; ctx.fill();
        ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => { ctx.beginPath(); ctx.arc(ox + 34 + i * 30, oy + bar / 2, 9, 0, 7); ctx.fillStyle = c; ctx.fill(); });
        rr(ox + 150, oy + 18, W - 300, bar - 36, 10); ctx.fillStyle = dark ? "#202020" : "#ffffff"; ctx.fill();
        ctx.fillStyle = dark ? "#b0b0b0" : "#555"; ctx.font = "24px Helvetica, Arial, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText($(".dm-urlv").value, ox + W / 2, oy + bar / 2 + 1);
        screen(ox, oy + bar, sw, sh, [0, 0, 18, 18]);
      };
    } else if (dev === "laptop") {
      const b = 34, top = 44, base = 54; W = sw + b * 2 + 260; H = sh + b + top + base;
      paint = (ox, oy) => {
        const lx = ox + 130; rr(lx, oy, sw + b * 2, sh + b + top, [30, 30, 0, 0]); ctx.fillStyle = body; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath(); ctx.arc(lx + b + sw / 2, oy + top / 2, 6, 0, 7); ctx.fillStyle = dark ? "#333" : "#aaa"; ctx.fill();
        screen(lx + b, oy + top, sw, sh, 6);
        const by = oy + sh + b + top; rr(ox, by, W, base, [0, 0, 40, 40]); const g = ctx.createLinearGradient(0, by, 0, by + base); g.addColorStop(0, dark ? "#4a4a4c" : "#d9d9dc"); g.addColorStop(1, dark ? "#1c1c1e" : "#a9a9ae"); ctx.fillStyle = g; ctx.fill();
        rr(ox + W / 2 - 130, by, 260, 16, [0, 0, 14, 14]); ctx.fillStyle = dark ? "#2a2a2c" : "#bcbcc0"; ctx.fill();
      };
    } else if (dev === "monitor") {
      const b = 30, chin = 60, neck = 170, foot = 26; W = sw + b * 2; H = sh + b + chin + neck + foot;
      paint = (ox, oy) => {
        ctx.fillStyle = dark ? "#2c2c2e" : "#cfcfd3"; ctx.beginPath(); ctx.moveTo(ox + W / 2 - 90, oy + sh + b + chin); ctx.lineTo(ox + W / 2 + 90, oy + sh + b + chin); ctx.lineTo(ox + W / 2 + 120, oy + H - foot); ctx.lineTo(ox + W / 2 - 120, oy + H - foot); ctx.fill();
        rr(ox + W / 2 - 260, oy + H - foot, 520, foot, 12); ctx.fill();
        rr(ox, oy, W, sh + b + chin, 22); ctx.fillStyle = body; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = 3; ctx.stroke();
        screen(ox + b, oy + b, sw, sh, 4);
      };
    } else {
      const phone = dev.startsWith("phone"), land = dev.endsWith("-l"), b = phone ? 36 : 56, r = phone ? 120 : 70; W = sw + b * 2; H = sh + b * 2;
      paint = (ox, oy) => {
        rr(ox, oy, W, H, r); ctx.fillStyle = body; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = 5; ctx.stroke();
        screen(ox + b, oy + b, sw, sh, r - b + 6);
        if (phone) { ctx.fillStyle = "#000"; if (land) rr(ox + b + 24, oy + H / 2 - 110, 66, 220, 33); else rr(ox + W / 2 - 110, oy + b + 24, 220, 66, 33); ctx.fill(); }
        else { ctx.beginPath(); land ? ctx.arc(ox + b / 2, oy + H / 2, 7, 0, 7) : ctx.arc(ox + W / 2, oy + b / 2, 7, 0, 7); ctx.fillStyle = dark ? "#333" : "#999"; ctx.fill(); }
      };
    }
    const off = document.createElement("canvas"); off.width = W; off.height = H;
    ctx = off.getContext("2d"); paint(0, 0); ctx = main;
    const bg = $(".dm-bg").value, pad = Math.round(Math.max(W, H) * +$(".dm-pad").value / 100);
    cv.width = W + pad * 2; cv.height = H + pad * 2;
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (bg === "solid") { ctx.fillStyle = $(".dm-col").value; ctx.fillRect(0, 0, cv.width, cv.height); }
    else if (GRAD[bg]) { const g = ctx.createLinearGradient(0, 0, cv.width, cv.height); g.addColorStop(0, GRAD[bg][0]); g.addColorStop(1, GRAD[bg][1]); ctx.fillStyle = g; ctx.fillRect(0, 0, cv.width, cv.height); }
    ctx.save();
    if ($(".dm-shadow").checked && pad > 0) { ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = Math.min(pad, 90); ctx.shadowOffsetY = Math.min(pad, 90) / 3; }
    ctx.drawImage(off, pad, pad);
    ctx.restore();
  }
  function sync() {
    root.querySelectorAll("[data-d]").forEach(b => b.classList.toggle("active", b.dataset.d === dev));
    root.querySelectorAll("[data-f]").forEach(b => b.classList.toggle("active", b.dataset.f === frame));
    $(".dm-url").hidden = dev !== "browser"; $(".dm-colw").hidden = $(".dm-bg").value !== "solid";
  }
  root.querySelectorAll("[data-d]").forEach(b => b.addEventListener("click", () => { dev = b.dataset.d; sync(); draw(); }));
  root.querySelectorAll("[data-f]").forEach(b => b.addEventListener("click", () => { frame = b.dataset.f; sync(); draw(); }));
  root.querySelectorAll(".mm2-side input, .mm2-side select").forEach(x => x.addEventListener("input", () => { sync(); draw(); }));
  $(".dm-new").addEventListener("click", () => dz.open());
  $(".dm-dl").addEventListener("click", () => cv.toBlob(b => window.Color.download(name + ".png", b), "image/png"));
  sync();
})();
