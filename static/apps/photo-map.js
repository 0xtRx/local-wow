// Photo map: reads GPS from EXIF in the browser and shows the photos on an OpenStreetMap map (Leaflet).
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  let photos = [], map = null, layer = null, none = 0;
  root.innerHTML = `<div class="pm-dz"></div><div class="pm-main" hidden><div class="card-panel x-row"><b class="pm-sum" style="flex:1"></b>
      <button type="button" class="btn ghost small pm-add">+ ${T("More photos")}</button><button type="button" class="btn ghost small pm-gpx">GPX</button><button type="button" class="btn ghost small pm-geo">GeoJSON</button><button type="button" class="btn ghost small pm-csv">CSV</button></div>
    <div class="pm-wrap"><div class="pm-map card-panel"></div><div class="card-panel pm-list x-scroll"></div></div>
    <p class="x-faint">${T("The photos stay in your browser. Only the map tiles are loaded from OpenStreetMap.")}</p></div>`;
  const $ = s => root.querySelector(s);
  const dz = window.ImgKit.dropzone($(".pm-dz"), { multiple: true, accept: "image/jpeg,image/heic,image/heif,image/tiff,image/webp,image/png,.jpg,.jpeg,.heic,.tif,.tiff", title: T("Drop photos with location (from a phone or GPS camera)"), onFiles: add });
  function css() { if (document.querySelector("#lw-leaflet-css")) return; const l = document.createElement("link"); l.id = "lw-leaflet-css"; l.rel = "stylesheet"; l.href = "/static/vendor/leaflet/leaflet.css"; document.head.appendChild(l); }
  const leaflet = () => window.L ? Promise.resolve() : new Promise((ok, no) => { css(); const s = document.createElement("script"); s.src = "/static/vendor/leaflet/leaflet.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  async function gps(file) {
    const b = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()), dv = new DataView(b.buffer);
    let tiff = -1;
    if (b[0] === 0xFF && b[1] === 0xD8) { for (let p = 2; p < b.length - 10;) { if (b[p] !== 0xFF) break; const m = b[p + 1], len = dv.getUint16(p + 2); if (m === 0xE1 && String.fromCharCode(...b.subarray(p + 4, p + 8)) === "Exif") { tiff = p + 10; break; } p += 2 + len; } }
    else if ((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4D && b[1] === 0x4D)) tiff = 0;
    else { const i = new TextDecoder("latin1").decode(b).indexOf("Exif\0\0"); if (i >= 0) tiff = i + 6; }
    if (tiff < 0) return null;
    const le = b[tiff] === 0x49, u16 = o => dv.getUint16(tiff + o, le), u32 = o => dv.getUint32(tiff + o, le);
    const entry = (ifd, want) => { const n = u16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (tiff + e + 12 > b.length) return null; if (u16(e) === want) return e; } return null; };
    const rat3 = e => { const o = u32(e + 8); return [0, 1, 2].map(k => u32(o + k * 8) / (u32(o + k * 8 + 4) || 1)); };
    try {
      const ifd0 = u32(4), g = entry(ifd0, 0x8825); if (g == null) return null;
      const gi = u32(g + 8), la = entry(gi, 2), lo = entry(gi, 4), lar = entry(gi, 1), lor = entry(gi, 3), al = entry(gi, 6);
      if (la == null || lo == null) return null;
      const dms = a => a[0] + a[1] / 60 + a[2] / 3600;
      let lat = dms(rat3(la)), lon = dms(rat3(lo));
      if (lar != null && String.fromCharCode(b[tiff + lar + 8]) === "S") lat = -lat;
      if (lor != null && String.fromCharCode(b[tiff + lor + 8]) === "W") lon = -lon;
      const ex = entry(ifd0, 0x8769); let date = null;
      if (ex != null) { const d = entry(u32(ex + 8), 0x9003); if (d != null) { const s = String.fromCharCode(...b.subarray(tiff + u32(d + 8), tiff + u32(d + 8) + 19)); const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(s); if (m) date = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]); } }
      const alt = al != null ? u32(u32(al + 8)) / (u32(u32(al + 8) + 4) || 1) : null;
      return lat || lon ? { lat, lon, date, alt } : null;
    } catch { return null; }
  }
  async function thumb(file) {
    try { const bm = await createImageBitmap(file, { resizeWidth: 160, resizeQuality: "medium" }); const c = document.createElement("canvas"); c.width = bm.width; c.height = bm.height; c.getContext("2d").drawImage(bm, 0, 0); return c.toDataURL("image/jpeg", .75); }
    catch { return ""; }
  }
  async function add(files) {
    $(".pm-main").hidden = false; $(".pm-dz").hidden = true;
    for (const f of files) { const g = await gps(f); if (!g) { none++; continue; } photos.push({ name: f.name, ...g, thumb: await thumb(f), url: URL.createObjectURL(f) }); }
    photos.sort((a, b) => (a.date || 0) - (b.date || 0));
    await leaflet(); draw();
  }
  function draw() {
    $(".pm-sum").textContent = T("{n} photos on the map", { n: photos.length }) + (none ? " · " + T("{n} without location", { n: none }) : "");
    if (!map) {
      map = L.map($(".pm-map")); L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    }
    if (layer) layer.remove();
    layer = L.layerGroup().addTo(map);
    const pts = photos.map(p => [p.lat, p.lon]);
    if (pts.length > 1) L.polyline(pts, { color: "#9bc139", weight: 2, opacity: .6, dashArray: "4 6" }).addTo(layer);
    photos.forEach((p, i) => {
      const icon = L.divIcon({ className: "pm-pin", html: `<img src="${p.thumb}" alt="">`, iconSize: [46, 46], iconAnchor: [23, 23] });
      L.marker([p.lat, p.lon], { icon }).addTo(layer).bindPopup(`<a href="${p.url}" target="_blank"><img src="${p.thumb}" style="width:200px;border-radius:6px"></a><br><b>${esc(p.name)}</b><br>${p.date ? p.date.toLocaleString() : ""}<br>${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}${p.alt != null ? ` · ${Math.round(p.alt)} m` : ""}`);
      p.i = i;
    });
    if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(.2), { maxZoom: 15 }); else map.setView([51, 10], 5);
    setTimeout(() => map.invalidateSize(), 50);
    $(".pm-list").innerHTML = photos.map((p, i) => `<button type="button" class="pm-item" data-i="${i}"><img src="${p.thumb}" alt=""><span><b>${esc(p.name)}</b><small>${p.date ? p.date.toLocaleString() : T("no date")}</small></span></button>`).join("") || `<div class="x-empty">${T("None of these photos has a location saved. Turn on location in the phone's camera settings.")}</div>`;
  }
  const dl = (name, text, type) => window.Color.download(name, text, type);
  root.addEventListener("click", e => {
    const it = e.target.closest("[data-i]"); if (it) { const p = photos[+it.dataset.i]; map.setView([p.lat, p.lon], 16); layer.eachLayer(l => { if (l.getLatLng && l.getLatLng().lat === p.lat && l.getLatLng().lng === p.lon) l.openPopup(); }); }
    if (e.target.closest(".pm-add")) dz.open();
    if (e.target.closest(".pm-gpx")) dl("photos.gpx", `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="LocalWOW" xmlns="http://www.topografix.com/GPX/1/1">\n${photos.map(p => `  <wpt lat="${p.lat}" lon="${p.lon}">${p.alt != null ? `<ele>${p.alt}</ele>` : ""}${p.date ? `<time>${p.date.toISOString()}</time>` : ""}<name>${esc(p.name)}</name></wpt>`).join("\n")}\n  <trk><name>Photos</name><trkseg>\n${photos.map(p => `    <trkpt lat="${p.lat}" lon="${p.lon}">${p.date ? `<time>${p.date.toISOString()}</time>` : ""}</trkpt>`).join("\n")}\n  </trkseg></trk>\n</gpx>\n`, "application/gpx+xml");
    if (e.target.closest(".pm-geo")) dl("photos.geojson", JSON.stringify({ type: "FeatureCollection", features: photos.map(p => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: { name: p.name, date: p.date && p.date.toISOString(), altitude: p.alt } })) }, null, 1), "application/geo+json");
    if (e.target.closest(".pm-csv")) dl("photos.csv", "\ufeffname;latitude;longitude;altitude;date\r\n" + photos.map(p => [p.name, p.lat, p.lon, p.alt ?? "", p.date ? p.date.toISOString() : ""].join(";")).join("\r\n"), "text/csv");
  });
})();
