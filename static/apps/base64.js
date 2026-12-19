// Base64: text (UTF-8, URL-safe option) and files <-> Base64 / data URLs.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel">
      <div class="ik-chips b64-modes">
        <button type="button" class="tab-btn active" data-m="enc">${T("Encode text")}</button><button type="button" class="tab-btn" data-m="dec">${T("Decode text")}</button>
        <button type="button" class="tab-btn" data-m="file">${T("File → Base64")}</button><button type="button" class="tab-btn" data-m="tofile">${T("Base64 → File")}</button>
      </div>
      <label class="check b64-url-o"><input type="checkbox" class="b64-url"> ${T("URL-safe (- and _ instead of + and /)")}</label>
      <div class="b64-drop" hidden></div>
      <label class="check b64-data-o" hidden><input type="checkbox" class="b64-data" checked> ${T("As data URL (data:…;base64,)")}</label>
      <div class="b64-io">
        <div class="opt"><label class="b64-in-l"></label><textarea class="cp-input b64-in" rows="8" spellcheck="false"></textarea></div>
        <div class="opt"><label>${T("Result")}</label><textarea class="cp-input b64-out" rows="8" spellcheck="false" readonly></textarea></div>
      </div>
      <p class="b64-msg hint-line"></p>
      <div class="ik-chips"><button type="button" class="btn small primary b64-copy">${T("Copy result")}</button><button type="button" class="btn small ghost b64-dl">${T("Download")}</button></div>
      <img class="b64-prev" alt="" hidden>
    </div>`;
  const $ = s => root.querySelector(s);
  let mode = "enc", fileB64 = "", fileName = "", fileType = "", blob = null;
  K.dropzone($(".b64-drop"), {
    accept: "*/*", title: T("Drop any file here"), button: T("Choose file"), compact: true,
    onFiles: async ([f]) => {
      const buf = new Uint8Array(await f.arrayBuffer());
      fileB64 = bytesToB64(buf); fileName = f.name; fileType = f.type || "application/octet-stream";
      $(".b64-in").value = `${f.name} · ${f.size.toLocaleString()} B`; run();
    },
  });
  function bytesToB64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64ToBytes(b64) {
    b64 = b64.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const s = atob(b64), out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  const urlSafe = s => $(".b64-url").checked ? s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : s;
  function setMode(m) {
    mode = m;
    root.querySelectorAll(".b64-modes .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.m === m));
    $(".b64-drop").hidden = m !== "file"; $(".b64-data-o").hidden = m !== "file";
    $(".b64-in").readOnly = m === "file"; $(".b64-url-o").hidden = m === "file" || m === "tofile";
    $(".b64-in-l").textContent = { enc: T("Text"), dec: "Base64", file: T("File"), tofile: T("Base64 or data URL") }[m];
    $(".b64-in").value = ""; $(".b64-out").value = ""; fileB64 = ""; blob = null; $(".b64-prev").hidden = true; $(".b64-msg").textContent = "";
    $(".b64-out").closest(".opt").hidden = m === "tofile";
  }
  function run() {
    const v = $(".b64-in").value, msg = $(".b64-msg");
    msg.textContent = ""; msg.classList.remove("error-line"); $(".b64-prev").hidden = true; blob = null;
    try {
      if (mode === "enc") $(".b64-out").value = urlSafe(bytesToB64(new TextEncoder().encode(v)));
      if (mode === "dec") $(".b64-out").value = v.trim() ? new TextDecoder("utf-8", { fatal: true }).decode(b64ToBytes(v.replace(/^data:[^,]*,/, ""))) : "";
      if (mode === "file" && fileB64) {
        $(".b64-out").value = $(".b64-data").checked ? `data:${fileType};base64,${fileB64}` : fileB64;
        msg.textContent = T("{n} characters", { n: $(".b64-out").value.length.toLocaleString() });
      }
      if (mode === "tofile" && v.trim()) {
        const m = /^data:([^;,]+)?(;base64)?,/.exec(v.trim());
        const bytes = b64ToBytes(v.trim().replace(/^data:[^,]*,/, ""));
        const type = (m && m[1]) || sniff(bytes);
        blob = new Blob([bytes], { type });
        msg.textContent = `${type} · ${bytes.length.toLocaleString()} B`;
        if (type.startsWith("image/")) { const img = $(".b64-prev"); img.src = URL.createObjectURL(blob); img.hidden = false; }
      }
    } catch (e) {
      $(".b64-out").value = "";
      msg.textContent = mode === "dec" ? T("This is not valid Base64 text (or not UTF-8 text; use 'Base64 → File').") : T("This is not valid Base64.");
      msg.classList.add("error-line");
    }
  }
  function sniff(b) {
    const h = Array.from(b.slice(0, 4)).map(x => x.toString(16).padStart(2, "0")).join("");
    return h.startsWith("89504e47") ? "image/png" : h.startsWith("ffd8ff") ? "image/jpeg" : h.startsWith("47494638") ? "image/gif"
      : h.startsWith("25504446") ? "application/pdf" : h.startsWith("504b0304") ? "application/zip" : h === "52494646" ? "image/webp" : "application/octet-stream";
  }
  const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "application/pdf": "pdf", "application/zip": "zip", "image/svg+xml": "svg", "text/plain": "txt" };
  root.querySelectorAll(".b64-modes .tab-btn").forEach(b => b.addEventListener("click", () => setMode(b.dataset.m)));
  $(".b64-in").addEventListener("input", run);
  $(".b64-url").addEventListener("change", run);
  $(".b64-data").addEventListener("change", run);
  $(".b64-copy").addEventListener("click", e => $(".b64-out").value && window.Color.copy($(".b64-out").value, e.target));
  $(".b64-dl").addEventListener("click", () => {
    if (mode === "tofile") { if (blob) window.Color.download(`decoded.${EXT[blob.type] || "bin"}`, blob); return; }
    if ($(".b64-out").value) window.Color.download(mode === "file" ? `${fileName}.b64.txt` : mode === "enc" ? "encoded.txt" : "decoded.txt", $(".b64-out").value);
  });
  setMode("enc");
})();
