// Hash Generator: MD5 / SHA-1 / SHA-2 / SHA-3 of text or files (computed by the local server, streamed).
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const NAMES = { md5: "MD5", sha1: "SHA-1", sha256: "SHA-256", sha384: "SHA-384", sha512: "SHA-512", sha3_256: "SHA3-256" };
  root.innerHTML = `
    <div class="card-panel">
      <div class="ik-chips"><button type="button" class="tab-btn active" data-m="text">${T("Text")}</button><button type="button" class="tab-btn" data-m="file">${T("File")}</button></div>
      <div class="hg-text"><textarea class="hg-in cp-input" rows="5" spellcheck="false" placeholder="${T("Type or paste text…")}"></textarea></div>
      <div class="hg-file" hidden></div>
      <div class="opt"><label>${T("Compare with (optional)")}</label><input type="text" class="cp-input hg-cmp" spellcheck="false" placeholder="${T("Paste an expected checksum")}"></div>
      <label class="check"><input type="checkbox" class="hg-up"> ${T("Uppercase")}</label>
    </div>
    <div class="card-panel hg-out"></div>`;
  const $ = s => root.querySelector(s);
  let res = null, label = "";
  K.dropzone($(".hg-file"), { accept: "*/*", title: T("Drop any file here"), button: T("Choose file"), compact: true, onFiles: ([f]) => run(f) });
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => {
    root.querySelectorAll("[data-m]").forEach(x => x.classList.toggle("active", x === b));
    $(".hg-text").hidden = b.dataset.m !== "text"; $(".hg-file").hidden = b.dataset.m !== "file";
    if (b.dataset.m === "text") run();
  }));
  let timer;
  $(".hg-in").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => run(), 200); });
  $(".hg-cmp").addEventListener("input", show);
  $(".hg-up").addEventListener("change", show);
  async function run(file) {
    const fd = new FormData();
    if (file) { fd.append("file", file); label = `${file.name} · ${file.size.toLocaleString()} B`; $(".hg-out").innerHTML = `<p class="hint-line">${T("Calculating…")}</p>`; }
    else { fd.append("text", $(".hg-in").value); label = ""; }
    const r = await fetch("/api/hash", { method: "POST", body: fd });
    res = await r.json(); show();
  }
  function show() {
    if (!res) return;
    const up = $(".hg-up").checked, cmp = $(".hg-cmp").value.trim().toLowerCase().replace(/\s/g, "");
    const hit = cmp && Object.entries(res.hashes).find(([, h]) => h === cmp);
    $(".hg-out").innerHTML = (label ? `<p class="hint-line">${K.esc(label)}</p>` : "") +
      (cmp ? `<p class="hg-match ${hit ? "ok" : "bad"}">${hit ? T("✓ Matches {a}", { a: NAMES[hit[0]] }) : T("✗ No match")}</p>` : "") +
      Object.entries(res.hashes).map(([k, h]) => `<div class="hg-row${hit && hit[0] === k ? " hit" : ""}"><b>${NAMES[k]}</b><code>${up ? h.toUpperCase() : h}</code><button type="button" class="btn small ghost">${T("Copy")}</button></div>`).join("");
    root.querySelectorAll(".hg-row button").forEach(b => b.addEventListener("click", () => window.Color.copy(b.previousElementSibling.textContent, b)));
  }
  run();
})();
