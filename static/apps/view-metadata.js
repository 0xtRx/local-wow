// View Metadata: shows file info, EXIF, camera and GPS data (read by the local server).
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="card-panel vm-drop"></div><div class="vm-out"></div>`;
  const out = root.querySelector(".vm-out");
  K.dropzone(root.querySelector(".vm-drop"), { onFiles: ([f]) => show(f) });

  async function show(file) {
    if (!file) return;
    out.innerHTML = `<div class="card-panel"><p class="hint-line">${T("Reading metadata…")}</p></div>`;
    const fd = new FormData();
    fd.append("file", file);
    let data;
    try {
      const r = await fetch("/api/image-info", { method: "POST", body: fd });
      data = await r.json();
      if (!r.ok) throw new Error(data.error);
    } catch (e) { out.innerHTML = `<div class="card-panel"><p class="error-line">${K.esc(e.message || T("Could not read that image."))}</p></div>`; return; }
    const info = data.info;
    const url = URL.createObjectURL(file);
    const gps = info.GPS && info.GPS.Position;
    const sections = Object.entries(info).map(([sec, rows]) => `
      <div class="card-panel vm-sec"><h3>${K.esc(T(sec))}</h3><table class="vm-table">${Object.entries(rows).map(([k, v]) =>
        `<tr><th>${K.esc(T(k))}</th><td>${K.esc(v)}</td></tr>`).join("")}</table></div>`).join("");
    const hasPrivate = info.EXIF || info.GPS || info.Camera;
    out.innerHTML = `
      <div class="card-panel vm-head">
        <img src="${url}" alt="" onerror="this.remove()">
        <div><b>${K.esc(file.name)}</b>
          <p class="hint-line">${hasPrivate ? T("This image contains hidden data (EXIF).") : T("No EXIF data found in this image.")}</p>
          ${gps ? `<p class="vm-gps">📍 ${T("GPS location")}: <b>${K.esc(gps)}</b> · <a href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(gps.split(",")[0].trim())}&mlon=${encodeURIComponent(gps.split(",")[1].trim())}#map=15/${gps.split(",").map(s => s.trim()).join("/")}" target="_blank" rel="noopener">${T("Show on map")}</a></p>` : ""}
          <div class="ik-chips">
            <button type="button" class="btn small ghost vm-copy">${T("Copy as JSON")}</button>
            ${hasPrivate ? `<a class="btn small primary" href="/tool/remove-metadata-image">${T("Remove metadata")}</a>` : ""}
          </div></div></div>
      <div class="vm-grid">${sections}</div>`;
    out.querySelector(".vm-copy").addEventListener("click", e => window.Color.copy(JSON.stringify(info, null, 2), e.target));
  }
})();
