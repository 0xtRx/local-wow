// EXIF Photo Renamer: names photos by the date they were taken, in the browser.
(() => {
  const { T, esc, zip, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="er-dz"></div>
      <div class="x-fields"><label>${T("Name format")}<select class="er-fmt"><option value="YYYY-MM-DD_HH-mm-ss">2026-12-18_14-05-33</option><option value="YYYYMMDD_HHmmss">20261218_140533</option>
        <option value="YYYY-MM-DD HH.mm.ss">2026-12-18 14.05.33</option><option value="YYYY-MM-DD">2026-12-18</option><option value="YYYY/MM/YYYY-MM-DD_HH-mm-ss">${T("Folders by year and month")}</option></select></label>
        <label>${T("Text before (optional)")}<input type="text" class="er-pre" placeholder="${T("e.g. Holiday_")}"></label>
        <label class="check"><input type="checkbox" class="er-keep"> ${T("Keep the old name at the end")}</label>
        <label class="check"><input type="checkbox" class="er-lower" checked> ${T("Extension in lowercase")}</label></div>
      <p class="hint-line">${T("Reads the date the photo was taken from EXIF; files without EXIF use the file date. Everything happens in your browser.")}</p></div>
    <div class="card-panel x-stack er-out" hidden><div class="x-row"><b class="er-sum" style="flex:1"></b><button type="button" class="btn primary er-zip">${T("Download renamed photos (ZIP)")}</button></div>
      <div class="x-scroll er-table"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let list = [];
  async function exifDate(file) {
    const b = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()), dv = new DataView(b.buffer);
    let tiff = -1;
    if (b[0] === 0xFF && b[1] === 0xD8) {
      for (let p = 2; p < b.length - 10;) {
        if (b[p] !== 0xFF) break;
        const m = b[p + 1], len = dv.getUint16(p + 2);
        if (m === 0xE1 && String.fromCharCode(...b.subarray(p + 4, p + 8)) === "Exif") { tiff = p + 10; break; }
        p += 2 + len;
      }
    } else if ((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4D && b[1] === 0x4D)) tiff = 0;
    else { const i = new TextDecoder("latin1").decode(b).indexOf("Exif\0\0"); if (i >= 0) tiff = i + 6; }  // HEIC, PNG eXIf, WebP
    if (tiff < 0 || tiff + 8 > b.length) return null;
    const le = b[tiff] === 0x49, u16 = o => dv.getUint16(tiff + o, le), u32 = o => dv.getUint32(tiff + o, le);
    const read = (ifd, want) => {
      if (tiff + ifd + 2 > b.length) return null;
      const n = u16(ifd);
      for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (tiff + e + 12 > b.length) return null; if (u16(e) === want) return u16(e + 2) === 4 || u16(e + 2) === 3 && want === 0x8769 ? u32(e + 8) : u32(e + 8); }
      return null;
    };
    const str = off => off && tiff + off + 19 <= b.length ? String.fromCharCode(...b.subarray(tiff + off, tiff + off + 19)) : null;
    const ifd0 = u32(4), exif = read(ifd0, 0x8769);
    const s = (exif && str(read(exif, 0x9003))) || str(read(ifd0, 0x0132));
    const m = s && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(s);
    return m && m[1] !== "0000" ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
  }
  const p2 = n => String(n).padStart(2, "0");
  const fmt = (d, f) => f.replace("YYYY", d.getFullYear()).replace("YYYY", d.getFullYear()).replace("MM", p2(d.getMonth() + 1)).replace("MM", p2(d.getMonth() + 1)).replace("DD", p2(d.getDate()))
    .replace("HH", p2(d.getHours())).replace("mm", p2(d.getMinutes())).replace("ss", p2(d.getSeconds()));
  function names() {
    const used = new Set(), f = $(".er-fmt").value, pre = $(".er-pre").value;
    return [...list].sort((a, b) => a.date - b.date).map(x => {
      const dot = x.file.name.lastIndexOf("."), stem = dot > 0 ? x.file.name.slice(0, dot) : x.file.name;
      let ext = dot > 0 ? x.file.name.slice(dot) : ""; if ($(".er-lower").checked) ext = ext.toLowerCase();
      const parts = fmt(x.date, f).split("/"), last = parts.pop();
      const base = [...parts, pre + last + ($(".er-keep").checked ? "_" + stem : "")].join("/");
      let n = base + ext, k = 1;
      while (used.has(n.toLowerCase())) n = `${base}_${k++}${ext}`;
      used.add(n.toLowerCase());
      return { ...x, to: n };
    });
  }
  function render() {
    const rows = names();
    $(".er-out").hidden = false;
    $(".er-sum").textContent = T("{n} photos", { n: rows.length }) + " · " + T("{n} without EXIF date", { n: rows.filter(r => !r.exif).length });
    $(".er-table").innerHTML = `<table class="x-table"><tr><th>${T("Current name")}</th><th>${T("New name")}</th><th>${T("Date from")}</th></tr>
      ${rows.map(r => `<tr><td class="x-mono">${esc(r.file.name)}</td><td class="x-mono"><b>${esc(r.to)}</b></td><td>${r.exif ? `<span class="x-badge ok">EXIF</span>` : `<span class="x-badge warn">${T("file date")}</span>`}</td></tr>`).join("")}</table>`;
  }
  window.ImgKit.dropzone($(".er-dz"), { multiple: true, accept: "image/*,.heic,.dng,.cr2,.nef,.arw", title: T("Drop photos"), button: T("Choose photos"), onFiles: async files => {
    list = [];
    for (const f of files) { let d = null; try { d = await exifDate(f); } catch { d = null; } list.push({ file: f, date: d || new Date(f.lastModified), exif: !!d }); }
    render();
  } });
  root.querySelectorAll(".er-fmt, .er-pre, .er-keep, .er-lower").forEach(e => e.addEventListener("input", () => list.length && render()));
  $(".er-zip").addEventListener("click", async () => save("photos-renamed.zip", await zip(names().map(r => ({ name: r.to, data: r.file })))));
})();
