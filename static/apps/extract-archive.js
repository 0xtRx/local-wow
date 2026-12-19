// Open Archive: unpack on the server, then browse and download single files or everything as ZIP.
(() => {
  const { T, esc, size, num, upload } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="ea-dz"></div>
      <div class="x-row"><input type="password" class="ea-pw" placeholder="${T("Password (only if the archive has one)")}" autocomplete="off"></div>
      <div class="x-progress ea-prog" hidden><div class="x-bar"><i style="width:0"></i></div><span class="x-faint"></span></div><p class="sn-err ea-err"></p></div>
    <div class="card-panel x-stack ea-out" hidden><div class="x-row"><b class="ea-sum" style="flex:1"></b><input type="search" class="ea-q" placeholder="${T("Filter")}"><a class="btn primary small ea-all">${T("Download all as ZIP")}</a></div>
      <div class="x-scroll ea-list"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let res = null, last = null;
  function render() {
    const q = $(".ea-q").value.toLowerCase();
    const items = res.entries.filter(e => !q || e.path.toLowerCase().includes(q));
    $(".ea-list").innerHTML = `<table class="x-table"><tr><th>${T("File")}</th><th class="num">${T("Size")}</th><th></th></tr>
      ${items.slice(0, 3000).map(e => { const i = e.path.lastIndexOf("/"); return `<tr><td class="x-mono">${i > 0 ? `<span class="x-faint">${esc(e.path.slice(0, i + 1))}</span>` : ""}${esc(e.path.slice(i + 1))}</td><td class="num">${size(e.size)}</td>
      <td><a class="x-icon-btn" href="/api/x/extract-archive/${res.token}/file?path=${encodeURIComponent(e.path)}">${T("Download")}</a></td></tr>`; }).join("")}</table>`;
  }
  async function open(file) {
    last = file; $(".ea-err").textContent = ""; $(".ea-prog").hidden = false;
    try {
      res = await upload("/api/x/extract-archive/open", { file, password: $(".ea-pw").value }, p => { $(".ea-prog i").style.width = (p * 100) + "%"; $(".ea-prog span").textContent = p < 1 ? T("Uploading… {p}%", { p: Math.round(p * 100) }) : T("Unpacking…"); });
      $(".ea-out").hidden = false;
      $(".ea-sum").textContent = `${res.name} · ${T("{n} files", { n: num(res.count) })} · ${size(res.total)}`;
      $(".ea-all").href = `/api/x/extract-archive/${res.token}/all.zip`;
      render();
    } catch (e) { $(".ea-err").textContent = e.message; if (/password/i.test(e.message) || /Passwort/i.test(e.message)) $(".ea-pw").focus(); }
    finally { $(".ea-prog").hidden = true; }
  }
  window.ImgKit.dropzone($(".ea-dz"), { accept: ".zip,.7z,.rar,.tar,.gz,.tgz,.bz2,.tbz2,.xz,.txz,.jar,.apk,.cbz,.epub,.docx,.xlsx,.pptx,.odt", title: T("Drop an archive"), button: T("Choose file"), onFiles: f => open(f[0]) });
  $(".ea-pw").addEventListener("keydown", e => { if (e.key === "Enter" && last) open(last); });
  $(".ea-q").addEventListener("input", render);
})();
