// Image to Base64: data URL plus ready-to-paste snippets. Runs entirely in the browser.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel"><div class="b6-drop"></div></div>
    <div class="b6-out" hidden></div>
    <p class="hint-line">${T("Data URLs are about a third larger than the file. They are best for small images like icons and logos.")}</p>`;
  const $ = s => root.querySelector(s);
  const size = n => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(2) + " MB";
  K.dropzone($(".b6-drop"), { accept: "image/*,.svg,.ico", multiple: true, title: T("Drop images here"), button: T("Choose images"), compact: true, onFiles: show });
  async function show(files) {
    const out = $(".b6-out"); out.hidden = false; out.innerHTML = "";
    for (const f of files) {
      const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
      let w = "", h = "";
      try { const im = new Image(); im.src = url; await im.decode(); w = im.naturalWidth; h = im.naturalHeight; } catch (_) { }
      const alt = f.name.replace(/\.[^.]+$/, "").replace(/"/g, "");
      const snips = [
        [T("Data URL"), url],
        ["HTML", `<img src="${url}" alt="${alt}"${w ? ` width="${w}" height="${h}"` : ""}>`],
        ["CSS", `background-image: url("${url}");`],
        ["Markdown", `![${alt}](${url})`],
        [T("Base64 only"), url.split(",")[1] || ""],
      ];
      const box = document.createElement("div"); box.className = "card-panel b6-item";
      box.innerHTML = `<div class="b6-head"><img src="${url}" alt=""><div><b>${K.esc(f.name)}</b><small>${w ? w + " × " + h + " px · " : ""}${size(f.size)} → ${size(url.length)}</small></div></div>
        ${snips.map(([l, v], i) => `<div class="opt"><label>${l}<button type="button" class="btn small ghost b6-copy" data-i="${i}">${T("Copy")}</button></label><textarea class="code-out" rows="${i ? 2 : 3}" readonly>${K.esc(v)}</textarea></div>`).join("")}`;
      box.querySelectorAll(".b6-copy").forEach(b => b.addEventListener("click", () => window.Color.copy(snips[b.dataset.i][1])));
      out.appendChild(box);
    }
  }
})();
