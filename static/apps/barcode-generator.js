// Barcode Generator: one barcode per line, rendered on the server with python-barcode.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const KINDS = { code128: ["Code 128", "LocalWOW-2026"], ean13: ["EAN-13", "400638133393"], ean8: ["EAN-8", "9638507"], upca: ["UPC-A", "03600029145"], code39: ["Code 39", "LOCALWOW"], isbn13: ["ISBN-13", "978316148410"], itf: ["ITF", "12345678"], gs1_128: ["GS1-128", "0104012345123456"], pzn: ["PZN", "123456"], codabar: ["Codabar", "A12345B"] };
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <div class="opt"><label>${T("Type")}</label><select class="bc-kind">${Object.entries(KINDS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join("")}</select></div>
        <div class="opt"><label>${T("Content (one barcode per line)")}</label><textarea class="cp-input bc-data" rows="5" spellcheck="false"></textarea><small class="bc-hint"></small></div>
        <div class="ik-fields">
          <div class="opt"><label>${T("Height")}</label><input type="range" class="bc-h" min="5" max="40" value="15"></div>
          <div class="opt"><label>${T("Bars")}</label><input type="color" class="bc-fg" value="#000000"></div>
          <div class="opt"><label>${T("Background")}</label><input type="color" class="bc-bg" value="#ffffff"></div>
        </div>
        <label class="check"><input type="checkbox" class="bc-text" checked> ${T("Show the number below")}</label>
      </div>
      <div class="card-panel"><div class="bc-out"></div>
        <div class="ik-chips"><button type="button" class="btn primary bc-svg" disabled>${T("Download SVG")}</button><button type="button" class="btn ghost bc-png" disabled>${T("Download PNG")}</button></div></div>
    </div>`;
  const $ = s => root.querySelector(s);
  const HINT = { ean13: T("12 or 13 digits. The check digit is added for you."), ean8: T("7 or 8 digits."), upca: T("11 or 12 digits."), isbn13: T("ISBN starting with 978 or 979."), itf: T("An even number of digits."), pzn: T("6 or 7 digits."), code39: T("Capital letters, digits and - . $ / + % space."), codabar: T("Digits, starts and ends with A, B, C or D."), code128: T("Any text (ASCII)."), gs1_128: T("GS1 application identifiers and data.") };
  let items = [], t;
  async function one(data, fmt) {
    const fd = new FormData(); fd.append("kind", $(".bc-kind").value); fd.append("data", data); fd.append("format", fmt); fd.append("text", $(".bc-text").checked ? "1" : "0");
    fd.append("height", $(".bc-h").value); fd.append("color", $(".bc-fg").value); fd.append("bg", $(".bc-bg").value);
    return (await fetch("/api/util/barcode", { method: "POST", body: fd })).json();
  }
  async function run() {
    const lines = $(".bc-data").value.split("\n").map(s => s.trim()).filter(Boolean).slice(0, 50);
    $(".bc-hint").textContent = HINT[$(".bc-kind").value] || "";
    items = [];
    const out = $(".bc-out"); out.innerHTML = lines.length ? "" : `<p class="hint-line">${T("Enter some content to see the barcode.")}</p>`;
    for (const l of lines) {
      const j = await one(l, "svg");
      const box = document.createElement("figure"); box.className = "bc-item";
      if (j.error) box.innerHTML = `<p class="sn-err">${K.esc(l)}: ${K.esc(j.error)}</p>`;
      else { items.push({ l, full: j.full }); box.innerHTML = `<img alt="" src="data:${j.mime};base64,${j.data}"><figcaption>${K.esc(j.full)}</figcaption>`; }
      out.appendChild(box);
    }
    $(".bc-svg").disabled = $(".bc-png").disabled = !items.length;
  }
  async function dl(fmt) {
    for (const it of items) {
      const j = await one(it.l, fmt); if (j.error) continue;
      const bin = Uint8Array.from(atob(j.data), c => c.charCodeAt(0));
      window.Color.download(`barcode-${it.full.replace(/[^\w-]+/g, "_")}.${fmt}`, new Blob([bin], { type: j.mime }));
    }
  }
  $(".bc-kind").addEventListener("change", () => { const cur = $(".bc-data").value.trim(); if (!cur || Object.values(KINDS).some(k => k[1] === cur)) $(".bc-data").value = KINDS[$(".bc-kind").value][1]; run(); });
  root.querySelectorAll(".bc-data, .bc-h, .bc-fg, .bc-bg, .bc-text").forEach(x => x.addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, 350); }));
  $(".bc-svg").addEventListener("click", () => dl("svg")); $(".bc-png").addEventListener("click", () => dl("png"));
  $(".bc-data").value = KINDS.code128[1]; run();
})();
