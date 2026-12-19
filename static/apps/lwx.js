// Shared helpers for the server, file and office apps: requests, job polling, a folder picker,
// a tiny ZIP writer (store only) and formatting.
window.LWX = (() => {
  const T = window.T || (s => s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lang = document.documentElement.lang || "en";

  function size(n) {
    if (n == null) return "";
    const u = ["B", "KB", "MB", "GB", "TB", "PB"];
    let i = 0;
    while (Math.abs(n) >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(n < 10 ? 1 : 0) : n) + " " + u[i];
  }
  const num = n => Number(n).toLocaleString(lang);
  const when = ts => ts ? new Date(ts * 1000).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" }) : "–";
  function ago(ts) {
    if (!ts) return "–";
    const s = Math.round(Date.now() / 1000 - ts), rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
    if (Math.abs(s) < 60) return rtf.format(-s, "second");
    if (Math.abs(s) < 3600) return rtf.format(-Math.round(s / 60), "minute");
    if (Math.abs(s) < 86400) return rtf.format(-Math.round(s / 3600), "hour");
    return rtf.format(-Math.round(s / 86400), "day");
  }
  function dur(sec) {
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }

  function form(data) {
    if (data instanceof FormData) return data;
    const fd = new FormData();
    for (const [k, v] of Object.entries(data || {})) {
      if (v == null) continue;
      if (Array.isArray(v)) v.forEach(x => fd.append(k, x)); else fd.append(k, typeof v === "object" && !(v instanceof Blob) ? JSON.stringify(v) : v);
    }
    return fd;
  }
  async function json(resp) {
    let j;
    try { j = await resp.json(); } catch { throw new Error(T("The server sent an unexpected answer (HTTP {n}).", { n: resp.status })); }
    if (j && j.error) throw new Error(j.error);
    return j;
  }
  const get = async url => json(await fetch(url, { headers: { Accept: "application/json" } }));
  const post = async (url, data) => json(await fetch(url, { method: "POST", body: form(data) }));

  // Upload with progress (fetch has none). Resolves with JSON, or a Blob when asBlob.
  function upload(url, data, onProgress, asBlob = false) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("POST", url);
      if (asBlob) x.responseType = "blob";
      x.upload.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      x.onerror = () => reject(new Error(T("The connection to the server was lost.")));
      x.onload = async () => {
        if (asBlob && x.status < 300) {
          const cd = x.getResponseHeader("Content-Disposition") || "";
          const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)/i.exec(cd);
          resolve({ blob: x.response, name: m ? decodeURIComponent(m[1] || m[2]) : "download" });
          return;
        }
        let j = null;
        try { j = asBlob ? JSON.parse(await x.response.text()) : JSON.parse(x.responseText); } catch { /* not JSON */ }
        if (!j) return reject(new Error(T("The server sent an unexpected answer (HTTP {n}).", { n: x.status })));
        if (j.error) return reject(new Error(j.error));
        resolve(j);
      };
      x.send(form(data));
    });
  }

  // Poll a job until it is done. onTick({progress, note}).
  async function poll(url, onTick, ms = 700) {
    for (;;) {
      const j = await get(url);
      if (onTick) onTick(j);
      if (j.done) {
        if (j.error) throw new Error(j.error);
        return j.result;
      }
      await new Promise(r => setTimeout(r, ms));
    }
  }

  function save(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---- folder picker for the server folder tools ----
  async function folderPicker(el, { onChange, label } = {}) {
    let info;
    try { info = await get("/api/x/folders"); } catch (e) { el.innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; return null; }
    if (!info.folders.length) {
      el.innerHTML = `<div class="x-note warn">${T("No folders are set up. Add them under host_tools.folders in settings.yaml.")}<br><code>${esc((info.configured || []).join(", ") || "–")}</code></div>`;
      return null;
    }
    el.innerHTML = `<div class="x-fp"><label class="x-lbl">${esc(label || T("Folder"))}</label>
      <div class="x-row"><input type="text" class="x-fp-path" spellcheck="false"><button type="button" class="btn ghost small x-fp-browse">${T("Browse")}</button></div>
      <div class="x-fp-list" hidden></div></div>`;
    const input = el.querySelector(".x-fp-path"), list = el.querySelector(".x-fp-list");
    input.value = localStorage.getItem("lw-folder") || info.folders[0];
    const changed = () => { localStorage.setItem("lw-folder", input.value); onChange && onChange(input.value); };
    input.addEventListener("change", changed);
    async function show(path) {
      list.hidden = false;
      list.innerHTML = `<p class="hint-line">${T("Loading…")}</p>`;
      try {
        const j = await get("/api/x/folders/list?path=" + encodeURIComponent(path));
        input.value = j.path; changed();
        list.innerHTML = `<div class="x-fp-roots">${info.folders.map(f => `<button type="button" class="tab-btn" data-p="${esc(f)}">${esc(f)}</button>`).join("")}</div>
          <div class="x-fp-items">${j.parent ? `<button type="button" data-p="${esc(j.parent)}">↑ ..</button>` : ""}
          ${j.dirs.map(d => `<button type="button" data-p="${esc(j.path + "/" + d)}">📁 ${esc(d)}</button>`).join("") || `<span class="hint-line">${T("No subfolders")}</span>`}</div>
          <div class="x-row"><button type="button" class="btn primary small x-fp-done">${T("Use this folder")}</button></div>`;
        list.querySelectorAll("[data-p]").forEach(b => b.addEventListener("click", () => show(b.dataset.p)));
        list.querySelector(".x-fp-done").addEventListener("click", () => { list.hidden = true; });
      } catch (e) { list.innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
    }
    el.querySelector(".x-fp-browse").addEventListener("click", () => list.hidden ? show(input.value || info.folders[0]) : (list.hidden = true));
    return { get path() { return input.value.trim(); }, set path(v) { input.value = v; }, info };
  }

  // ---- minimal ZIP writer (no compression; photos and media are compressed already) ----
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  async function zip(entries) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    const now = new Date(), dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1),
      dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const e of entries) {
      const data = e.data instanceof Uint8Array ? e.data : new Uint8Array(await (e.data instanceof Blob ? e.data : new Blob([e.data])).arrayBuffer());
      const name = enc.encode(e.name), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(h, name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(c, name);
      offset += 30 + name.length + data.length;
    }
    const csize = central.reduce((s, p) => s + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: "application/zip" });
  }

  // ---- read a ZIP in the browser (for EPUB); uses DecompressionStream for deflate ----
  async function unzip(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer()), dv = new DataView(buf.buffer);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error(T("This is not a valid ZIP/EPUB file."));
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = new Map(), dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true),
        xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = dec.decode(buf.subarray(p + 46, p + 46 + nlen));
      files.set(name, { method, csize, off });
      p += 46 + nlen + xlen + clen;
    }
    async function read(name) {
      const f = files.get(name);
      if (!f) return null;
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
      const raw = buf.subarray(start, start + f.csize);
      if (f.method === 0) return raw;
      const ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(ds).arrayBuffer());
    }
    return { names: [...files.keys()], read, text: async n => { const b = await read(n); return b ? new TextDecoder().decode(b) : null; } };
  }

  return { T, esc, size, num, when, ago, dur, get, post, upload, poll, save, folderPicker, zip, unzip, crc32, lang };
})();
