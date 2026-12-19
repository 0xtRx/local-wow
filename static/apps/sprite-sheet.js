// Sprite sheet maker: grid or tight packing, CSS + JSON atlas, PNG export. All in the browser.
(() => {
  const { T, esc, zip, save } = window.LWX;
  const root = document.getElementById("app-root");
  let imgs = [], sheet = null;
  root.innerHTML = `<div class="ss2-dz"></div><div class="ss2-main x-split" hidden><div class="card-panel x-stack"><div class="x-fields">
      <label>${T("Layout")}<select class="sp-l"><option value="grid">${T("Grid (same cell size, for animations)")}</option><option value="pack">${T("Tight packing (for icons)")}</option><option value="row">${T("One row")}</option><option value="col">${T("One column")}</option></select></label>
      <label>${T("Columns (grid)")}<input type="number" class="sp-c" value="0" min="0"></label><label>${T("Padding (px)")}<input type="number" class="sp-p" value="2" min="0"></label>
      <label>${T("Scale")}<select class="sp-s"><option value="1">100 %</option><option value="0.5">50 %</option><option value="2">200 %</option></select></label>
      <label class="check"><input type="checkbox" class="sp-pot"> ${T("Power-of-two size (for game engines)")}</label><label class="check"><input type="checkbox" class="sp-trim"> ${T("Sort by name")}</label>
      <label class="wide">${T("CSS class prefix")}<input type="text" class="sp-pre" value="icon"></label></div>
      <div class="x-row"><button type="button" class="btn primary sp-png">PNG</button><button type="button" class="btn ghost sp-zip">${T("PNG + CSS + JSON (ZIP)")}</button><button type="button" class="btn ghost sp-more">+ ${T("Add images")}</button><button type="button" class="btn ghost sp-clear">${T("Clear")}</button></div>
      <div class="x-faint sp-info"></div><details><summary>CSS</summary><pre class="x-term sp-css"></pre></details></div>
    <div class="card-panel sp-prev"><canvas class="sp-cv"></canvas></div></div>`;
  const $ = s => root.querySelector(s);
  const dz = window.ImgKit.dropzone($(".ss2-dz"), { multiple: true, accept: "image/*", title: T("Drop icons or animation frames"), onFiles: async files => {
    for (const f of files) { try { imgs.push({ name: f.name.replace(/\.[^.]+$/, ""), bm: await createImageBitmap(f) }); } catch { /* skip */ } }
    $(".ss2-dz").hidden = true; $(".ss2-main").hidden = false; build();
  } });
  function build() {
    const L = $(".sp-l").value, pad = +$(".sp-p").value || 0, sc = +$(".sp-s").value;
    let list = imgs.map(i => ({ ...i, w: Math.round(i.bm.width * sc), h: Math.round(i.bm.height * sc) }));
    if ($(".sp-trim").checked) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    let W = 0, H = 0;
    if (L === "grid") {
      const cw = Math.max(...list.map(i => i.w)), ch = Math.max(...list.map(i => i.h)), cols = +$(".sp-c").value || Math.ceil(Math.sqrt(list.length));
      list.forEach((i, n) => { i.x = (n % cols) * (cw + pad) + Math.floor((cw - i.w) / 2); i.y = Math.floor(n / cols) * (ch + pad) + Math.floor((ch - i.h) / 2); i.cx = (n % cols) * (cw + pad); i.cy = Math.floor(n / cols) * (ch + pad); i.cw = cw; i.ch = ch; });
      W = cols * (cw + pad) - pad; H = Math.ceil(list.length / cols) * (ch + pad) - pad;
    } else if (L === "row" || L === "col") {
      let o = 0; list.forEach(i => { if (L === "row") { i.x = o; i.y = 0; o += i.w + pad; } else { i.x = 0; i.y = o; o += i.h + pad; } });
      W = L === "row" ? o - pad : Math.max(...list.map(i => i.w)); H = L === "col" ? o - pad : Math.max(...list.map(i => i.h));
    } else {
      // shelf packing, tallest first, width chosen near a square
      const area = list.reduce((a, i) => a + (i.w + pad) * (i.h + pad), 0), maxW = Math.max(Math.ceil(Math.sqrt(area) * 1.1), ...list.map(i => i.w));
      const order = [...list].sort((a, b) => b.h - a.h); let x = 0, y = 0, rowH = 0;
      order.forEach(i => { if (x + i.w > maxW) { x = 0; y += rowH + pad; rowH = 0; } i.x = x; i.y = y; x += i.w + pad; rowH = Math.max(rowH, i.h); W = Math.max(W, x - pad); });
      H = y + rowH;
    }
    if ($(".sp-pot").checked) { const p2 = n => 2 ** Math.ceil(Math.log2(Math.max(1, n))); W = p2(W); H = p2(H); }
    const cv = $(".sp-cv"); cv.width = Math.max(1, W); cv.height = Math.max(1, H);
    const ctx = cv.getContext("2d"); ctx.imageSmoothingQuality = "high"; ctx.clearRect(0, 0, W, H);
    list.forEach(i => ctx.drawImage(i.bm, i.x, i.y, i.w, i.h));
    sheet = { W, H, list };
    const pre = ($(".sp-pre").value || "icon").replace(/[^\w-]/g, ""), cls = n => `${pre}-${n.toLowerCase().replace(/[^\w-]+/g, "-")}`;
    $(".sp-css").textContent = `.${pre} { background-image: url(sprite.png); background-repeat: no-repeat; display: inline-block; }\n` + list.map(i => `.${cls(i.name)} { width: ${i.w}px; height: ${i.h}px; background-position: -${i.x}px -${i.y}px; }`).join("\n");
    $(".sp-info").textContent = T("{n} images · sheet {w} × {h} px", { n: list.length, w: W, h: H });
    sheet.css = $(".sp-css").textContent;
    sheet.json = JSON.stringify({ frames: Object.fromEntries(list.map(i => [i.name, { frame: { x: i.x, y: i.y, w: i.w, h: i.h }, sourceSize: { w: i.w, h: i.h } }])), meta: { image: "sprite.png", size: { w: W, h: H }, scale: "1", app: "LocalWOW" } }, null, 1);
  }
  const png = () => new Promise(r => $(".sp-cv").toBlob(r, "image/png"));
  root.addEventListener("input", build); root.addEventListener("change", build);
  root.addEventListener("click", async e => {
    if (e.target.closest(".sp-png")) save("sprite.png", await png());
    if (e.target.closest(".sp-zip")) save("sprite.zip", await zip([{ name: "sprite.png", data: new Uint8Array(await (await png()).arrayBuffer()) }, { name: "sprite.css", data: sheet.css }, { name: "sprite.json", data: sheet.json }]));
    if (e.target.closest(".sp-more")) dz.open();
    if (e.target.closest(".sp-clear")) { imgs = []; $(".ss2-dz").hidden = false; $(".ss2-main").hidden = true; }
  });
})();
