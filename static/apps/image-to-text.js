// Image to Text (OCR): Tesseract on the server reads photos, scans, screenshots and PDFs.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <div class="ocr-drop"></div>
        <div class="opt"><label>${T("Language of the text")}</label><select class="ocr-lang"></select></div>
        <p class="hint-line">${T("Works best with clear, printed text. Handwriting is usually not recognized.")}</p>
      </div>
      <div class="card-panel ocr-side">
        <div class="ocr-status hint-line">${T("Drop images or PDFs to read their text.")}</div>
        <div class="ik-chips"><button type="button" class="btn primary ocr-copy" disabled>${T("Copy all")}</button><button type="button" class="btn ghost ocr-dl" disabled>${T("Download .txt")}</button></div>
      </div>
    </div>
    <div class="ocr-out"></div>`;
  const $ = s => root.querySelector(s);
  let results = [];
  fetch("/api/ai/ocr-languages").then(r => r.json()).then(list => {
    const saved = localStorage.getItem("lw-ocr-lang"), sel = $(".ocr-lang");
    sel.innerHTML = list.map(l => `<option value="${l.value}">${K.esc(l.label)}</option>`).join("");
    sel.value = list.some(l => l.value === saved) ? saved : (list.find(l => l.value === "deu+eng") || list[0] || {}).value;
  });
  $(".ocr-lang").addEventListener("change", e => localStorage.setItem("lw-ocr-lang", e.target.value));
  const all = () => results.map(r => results.length > 1 ? `=== ${r.name} ===\n${r.text}` : r.text).join("\n\n");
  function render() {
    $(".ocr-out").innerHTML = results.map((r, i) => `<div class="card-panel ocr-item"><div class="ocr-head"><b>${K.esc(r.name)}</b><small>${T("{n} words", { n: r.words })}</small><span class="md-sp"></span>
      <button type="button" class="btn small ghost" data-c="${i}">${T("Copy")}</button></div>
      <textarea class="tx-area ocr-text" spellcheck="false">${K.esc(r.text)}</textarea></div>`).join("");
    root.querySelectorAll("[data-c]").forEach(b => b.addEventListener("click", () => window.Color.copy(root.querySelectorAll(".ocr-text")[+b.dataset.c].value)));
    root.querySelectorAll(".ocr-text").forEach((ta, i) => ta.addEventListener("input", () => results[i].text = ta.value));
    $(".ocr-copy").disabled = $(".ocr-dl").disabled = !results.length;
  }
  K.dropzone($(".ocr-drop"), { accept: "image/*,.heic,.heif,.pdf", multiple: true, title: T("Drop images or PDFs"), button: T("Choose files"), compact: true, onFiles: async files => {
    const fd = new FormData(); [...files].forEach(f => fd.append("files", f)); fd.append("language", $(".ocr-lang").value);
    $(".ocr-status").innerHTML = `<span class="spin-dot"></span> ${T("Reading the text of {n} file(s)…", { n: files.length })}`;
    try {
      const r = await fetch("/api/ai/ocr", { method: "POST", body: fd }), j = await r.json();
      if (j.error) { $(".ocr-status").innerHTML = `<span class="sn-err">${K.esc(j.error)}</span>`; return; }
      results = j.results.concat(results);
      const words = results.reduce((a, r) => a + r.words, 0);
      $(".ocr-status").textContent = words ? T("{n} words recognized.", { n: words }) : T("No text found.");
      render();
    } catch (e) { $(".ocr-status").innerHTML = `<span class="sn-err">${T("The server did not answer.")}</span>`; }
  } });
  $(".ocr-copy").addEventListener("click", () => window.Color.copy(all()));
  $(".ocr-dl").addEventListener("click", () => window.Color.download(results.length === 1 ? results[0].name.replace(/\.[^.]+$/, "") + ".txt" : "text.txt", all()));
})();
