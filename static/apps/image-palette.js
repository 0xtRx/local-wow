// Palette from Image: k-means clustering on a downscaled copy of the image.
(() => {
  const T = window.T || (s => s);
  const C = window.Color;
  const root = document.getElementById("app-root");
  let canvas = null;
  root.innerHTML = `
    <div class="ip-grid">
      <div class="card-panel">
        <label class="dropzone ip-dz"><input type="file" accept="image/*" hidden>
          <span class="dz-title">${T("Drop an image here")}</span><span class="btn primary">${T("Choose image")}</span></label>
        <img class="ip-img" alt="" hidden>
      </div>
      <div class="card-panel">
        <div class="opt"><label>${T("Number of colors")} <b class="ip-k-v">6</b></label><input type="range" min="2" max="10" value="6" class="ip-k"></div>
        <div class="ip-swatches"><p class="hint-line">${T("Your palette will appear here.")}</p></div>
        <div class="actions left" hidden>
          <a class="btn small primary ip-open" href="#">${T("Open in Palette Generator")}</a>
          <button type="button" class="btn small ghost ip-copy">${T("Copy HEX codes")}</button>
        </div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const fileIn = $(".ip-dz input"), dz = $(".ip-dz");
  let result = [];

  async function load(f) {
    if (!f) return;
    canvas = await C.loadImage(f, 220);
    const img = $(".ip-img");
    img.src = URL.createObjectURL(f); img.hidden = false;
    dz.classList.add("compact");
    run();
  }
  function run() {
    if (!canvas) return;
    const k = +$(".ip-k").value;
    const d = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const px = [];
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) px.push([d[i], d[i + 1], d[i + 2]]);
    // k-means++ seeding, then a few Lloyd iterations.
    const cents = [px[Math.floor(Math.random() * px.length)]];
    while (cents.length < k) {
      const dist = px.map(p => Math.min(...cents.map(c => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2)));
      const sum = dist.reduce((a, b) => a + b, 0);
      let r = Math.random() * sum, i = 0;
      while ((r -= dist[i]) > 0 && i < px.length - 1) i++;
      cents.push(px[i]);
    }
    let counts = [];
    for (let it = 0; it < 12; it++) {
      const acc = cents.map(() => [0, 0, 0, 0]);
      for (const p of px) {
        let bi = 0, bd = Infinity;
        cents.forEach((c, j) => { const dd = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (dd < bd) { bd = dd; bi = j; } });
        const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++;
      }
      acc.forEach((a, j) => { if (a[3]) cents[j] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
      counts = acc.map(a => a[3]);
    }
    result = cents.map((c, j) => ({ hex: C.toHex({ r: c[0], g: c[1], b: c[2] }), share: counts[j] / px.length }))
      .filter(x => x.share > 0.005).sort((a, b) => b.share - a.share);
    // Merge near-duplicates (e.g. anti-aliased edges) into the bigger color.
    result = result.filter((x, i) => !result.slice(0, i).some(y => {
      const a = C.parse(x.hex), b = C.parse(y.hex);
      return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) < 28;
    }));
    $(".ip-swatches").innerHTML = result.map(x => `<button type="button" class="ip-sw" data-hex="${x.hex}" style="background:${x.hex};color:${C.textOn(C.parse(x.hex))}">
      <b>${x.hex.toUpperCase()}</b><span>${Math.round(x.share * 100)}%</span></button>`).join("");
    const actions = root.querySelector(".actions");
    actions.hidden = false;
    $(".ip-open").href = "/tool/palette-generator#" + result.map(x => x.hex.slice(1)).join("-");
  }
  fileIn.addEventListener("change", () => load(fileIn.files[0]));
  dz.addEventListener("dragover", e => { e.preventDefault(); dz.classList.add("over"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("over"));
  dz.addEventListener("drop", e => { e.preventDefault(); dz.classList.remove("over"); load(e.dataTransfer.files[0]); });
  $(".ip-k").addEventListener("input", e => { $(".ip-k-v").textContent = e.target.value; run(); });
  root.addEventListener("click", e => {
    const s = e.target.closest(".ip-sw");
    if (s) C.copy(s.dataset.hex.toUpperCase(), s);
  });
  $(".ip-copy").addEventListener("click", () => C.copy(result.map(x => x.hex.toUpperCase()).join(", ")));
})();
