// Checksum Verify: hashes files on the server (crypto.subtle needs HTTPS) and compares with the expected value.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const NAMES = { md5: "MD5", sha1: "SHA-1", sha256: "SHA-256", sha384: "SHA-384", sha512: "SHA-512", sha3_256: "SHA3-256" };
  const BYLEN = { 32: ["md5"], 40: ["sha1"], 64: ["sha256", "sha3_256"], 96: ["sha384"], 128: ["sha512"] };
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel"><h3>1. ${T("Files to check")}</h3><div class="cs-drop"></div></div>
      <div class="card-panel"><h3>2. ${T("Expected checksum")}</h3>
        <textarea class="cp-input cs-exp" rows="4" spellcheck="false" placeholder="${T("Paste the checksum from the download page, or the content of a SHA256SUMS file")}"></textarea>
        <div class="ik-chips"><button type="button" class="btn small ghost cs-sums">${T("Open checksum file")}</button><input type="file" hidden class="cs-file" accept=".txt,.sha256,.sha1,.md5,.sha512,.sum,.sums,*"></div>
        <p class="hint-line cs-det"></p></div>
    </div>
    <div class="cs-out"></div>`;
  const $ = s => root.querySelector(s);
  let results = [];
  // Parse "hash  filename", "SHA256 (file) = hash" or a bare hash.
  function expected() {
    const list = [];
    for (const raw of $(".cs-exp").value.split("\n")) {
      const l = raw.trim(); if (!l || l.startsWith("#")) continue;
      let m = l.match(/^([A-Z0-9-]+)\s*\((.+)\)\s*=\s*([0-9a-f]+)$/i);
      if (m) { list.push({ hash: m[3].toLowerCase(), file: m[2] }); continue; }
      m = l.match(/^([0-9a-f]{32,128})\s+\*?(.+)$/i);
      if (m) { list.push({ hash: m[1].toLowerCase(), file: m[2].trim() }); continue; }
      m = l.replace(/[\s:]/g, "").match(/^[0-9a-f]{32,128}$/i);
      if (m) list.push({ hash: m[0].toLowerCase(), file: "" });
    }
    return list;
  }
  function detect() {
    const ex = expected();
    $(".cs-det").textContent = !ex.length ? "" : ex.length === 1 ? T("Detected: {a}", { a: (BYLEN[ex[0].hash.length] || []).map(a => NAMES[a]).join(" / ") || T("unknown length") }) : T("{n} checksums found", { n: ex.length });
    render();
  }
  function hashFile(file, row) {
    return new Promise(res => {
      const fd = new FormData(); fd.append("file", file); const x = new XMLHttpRequest();
      x.upload.onprogress = e => { row.pct = e.loaded / e.total; render(); };
      x.onload = () => { try { res(JSON.parse(x.responseText)); } catch (_) { res({ error: T("The server did not answer.") }); } };
      x.onerror = () => res({ error: T("The server did not answer.") });
      x.open("POST", "/api/hash"); x.send(fd);
    });
  }
  K.dropzone($(".cs-drop"), { multiple: true, title: T("Drop files here"), button: T("Choose files"), compact: true, onFiles: async files => {
    for (const f of files) {
      const row = { name: f.name, size: f.size, pct: 0 }; results.push(row); render();
      const j = await hashFile(f, row); if (j.error) row.error = j.error; else row.hashes = j.hashes; row.pct = 1; render();
    }
  } });
  function verdict(row, ex) {
    if (!row.hashes) return null;
    const mine = ex.filter(e => !e.file || e.file.split(/[\\/]/).pop() === row.name);
    for (const e of mine) for (const [a, h] of Object.entries(row.hashes)) if (h === e.hash) return { ok: true, algo: a };
    if (mine.length) return { ok: false, algo: (BYLEN[mine[0].hash.length] || ["sha256"])[0] };
    return null;
  }
  function render() {
    const ex = expected();
    $(".cs-out").innerHTML = results.map((r, i) => {
      const v = verdict(r, ex);
      return `<div class="card-panel cs-row ${v ? (v.ok ? "ok" : "bad") : ""}">
        <div class="cs-head"><span class="cs-ic">${!r.hashes && !r.error ? "⏳" : v ? (v.ok ? "✔" : "✖") : "•"}</span><div><b>${K.esc(r.name)}</b><small>${(r.size / 1048576).toFixed(2)} MB</small></div><span class="md-sp"></span>
          <span class="cs-v">${r.error ? K.esc(r.error) : !r.hashes ? Math.round(r.pct * 100) + " %" : v ? (v.ok ? T("Matches ({a})", { a: NAMES[v.algo] }) : T("Does NOT match")) : T("Paste a checksum to compare")}</span></div>
        ${r.hashes ? `<table class="vm-table">${Object.entries(r.hashes).map(([a, h]) => `<tr class="${v && v.algo === a ? (v.ok ? "hit" : "miss") : ""}"><th>${NAMES[a]}</th><td><code>${h}</code></td><td><button type="button" class="btn small ghost" data-cp="${i}:${a}">${T("Copy")}</button></td></tr>`).join("")}</table>` : ""}
        ${v && !v.ok ? `<p class="hint-line">${T("The file is damaged, incomplete or a different version. Download it again.")}</p>` : ""}</div>`;
    }).join("");
    root.querySelectorAll("[data-cp]").forEach(b => b.addEventListener("click", () => { const [i, a] = b.dataset.cp.split(":"); window.Color.copy(results[i].hashes[a]); }));
  }
  $(".cs-exp").addEventListener("input", detect);
  $(".cs-sums").addEventListener("click", () => $(".cs-file").click());
  $(".cs-file").addEventListener("change", async e => { const f = e.target.files[0]; if (f) { $(".cs-exp").value = await f.text(); detect(); } e.target.value = ""; });
})();
