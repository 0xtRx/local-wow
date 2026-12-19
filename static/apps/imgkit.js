// Shared helpers for the browser image apps (crop, text, overlays, collage, profile photo, chart).
window.ImgKit = (() => {
  const T = window.T || (s => s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ACCEPT = "image/*,.heic,.heif,.avif,.tif,.tiff,.psd,.eps,.svg";

  // Decode an image file. Formats the browser can't show (HEIC, TIFF, PSD…) are decoded by the local server.
  function decode(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }
  async function loadFile(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await decode(url);
      if (img.naturalWidth) return img;
    } catch (_) { /* fall through to the server */ }
    URL.revokeObjectURL(url);
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch("/api/image-to-png", { method: "POST", body: fd });
    if (!r.ok) {
      let msg = T("Could not read that image.");
      try { msg = (await r.json()).error || msg; } catch (_) { /* keep default */ }
      throw new Error(msg);
    }
    return decode(URL.createObjectURL(await r.blob()));
  }

  // A dropzone that hands decoded images to onImages(images, files).
  function dropzone(el, { multiple = false, title, onImages, onFiles, compact = false, accept = ACCEPT, button }) {
    el.innerHTML = `<label class="dropzone${compact ? " compact" : ""}">
      <input type="file" accept="${accept}" ${multiple ? "multiple" : ""} hidden>
      ${compact ? "" : `<span class="dz-icon"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg></span>`}
      <span class="dz-title">${esc(title || (multiple ? T("Drop images here") : T("Drop an image here")))}</span>
      <span class="btn primary${compact ? " small" : ""}">${button || (multiple ? T("Choose images") : T("Choose image"))}</span></label>`;
    const dz = el.querySelector(".dropzone"), input = el.querySelector("input");
    async function take(list) {
      const files = [...list].filter(Boolean);
      if (!files.length) return;
      if (onFiles) { onFiles(files); input.value = ""; return; }
      dz.classList.add("busy");
      try {
        const imgs = [];
        for (const f of multiple ? files : files.slice(0, 1)) imgs.push(await loadFile(f));
        onImages(imgs, files);
      } catch (e) { window.Color.toast(e.message || T("Could not read that image.")); }
      finally { dz.classList.remove("busy"); input.value = ""; }
    }
    input.addEventListener("change", () => take(input.files));
    ["dragenter", "dragover"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add("over"); }));
    ["dragleave", "drop"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove("over"); }));
    dz.addEventListener("drop", e => take(e.dataTransfer.files));
    return { open: () => input.click(), take };
  }

  // Save bar: format, quality and a download button. getCanvas() returns the full-size result.
  function exportBar(el, getCanvas, getName, { formats = ["PNG", "JPG", "WEBP"], def = "PNG" } = {}) {
    el.innerHTML = `<div class="ik-export">
      <div class="opt"><label>${T("Save as")}</label><select class="ik-fmt">${formats.map(f => `<option${f === def ? " selected" : ""}>${f}</option>`).join("")}</select></div>
      <div class="opt ik-q"><label>${T("Quality")} <b>90</b></label><input type="range" min="40" max="100" value="90"></div>
      <button type="button" class="btn primary ik-dl">${T("Download")}</button></div>`;
    const fmt = el.querySelector(".ik-fmt"), q = el.querySelector(".ik-q input"), qBox = el.querySelector(".ik-q");
    const sync = () => { qBox.hidden = fmt.value === "PNG"; qBox.querySelector("b").textContent = q.value; };
    fmt.addEventListener("change", sync); q.addEventListener("input", sync); sync();
    el.querySelector(".ik-dl").addEventListener("click", async () => {
      const c = getCanvas();
      if (!c) return;
      const type = { PNG: "image/png", JPG: "image/jpeg", WEBP: "image/webp" }[fmt.value];
      let out = c;
      if (fmt.value === "JPG") { // JPG has no transparency: put it on white
        out = Object.assign(document.createElement("canvas"), { width: c.width, height: c.height });
        const x = out.getContext("2d");
        x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(c, 0, 0);
      }
      const blob = await new Promise(r => out.toBlob(r, type, q.value / 100));
      window.Color.download(`${getName() || "image"}.${fmt.value.toLowerCase()}`, blob);
    });
    return { format: () => fmt.value };
  }

  // Fit a w×h box into max×max.
  const fit = (w, h, maxW, maxH = maxW) => { const k = Math.min(1, maxW / w, maxH / h); return { w: Math.round(w * k), h: Math.round(h * k), k }; };
  const baseName = file => (file && file.name ? file.name.replace(/\.[^.]+$/, "") : "image");

  // Pointer drag helper: onMove(dx, dy, ev) in CSS pixels since the start; returns a cleanup function.
  function drag(el, { start, move, end }) {
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      const ok = start ? start(e) : true;
      if (ok === false) return;
      e.preventDefault();
      const x0 = e.clientX, y0 = e.clientY;
      el.setPointerCapture(e.pointerId);
      const mv = ev => move(ev.clientX - x0, ev.clientY - y0, ev);
      const up = ev => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); end && end(ev); };
      el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    });
  }

  return { esc, loadFile, dropzone, exportBar, fit, baseName, drag, ACCEPT };
})();
