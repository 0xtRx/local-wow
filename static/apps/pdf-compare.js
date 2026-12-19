// Compare PDF: two files side by side with highlighted word changes, a change list and a pixel view.
(() => {
  const { T, esc, upload, size } = window.LWX;
  const root = document.getElementById("app-root");
  let files = { a: null, b: null }, res = null, mode = "text";
  root.innerHTML = `<div class="pc-pick x-split"><div class="card-panel x-stack"><b>${T("Old version")}</b><div class="pc-dz" data-s="a"></div></div><div class="card-panel x-stack"><b>${T("New version")}</b><div class="pc-dz" data-s="b"></div></div></div>
    <div class="x-row"><button type="button" class="btn primary pc-go" disabled>${T("Compare")}</button><span class="x-faint pc-st"></span></div><div class="pc-out x-stack"></div>`;
  const $ = s => root.querySelector(s);
  root.querySelectorAll(".pc-dz").forEach(el => window.ImgKit.dropzone(el, { accept: ".pdf,application/pdf", title: T("Drop a PDF"), button: T("Choose PDF"), onFiles: f => { files[el.dataset.s] = f[0]; el.querySelector(".dz-title").textContent = `${f[0].name} (${size(f[0].size)})`; $(".pc-go").disabled = !(files.a && files.b); } }));
  $(".pc-go").addEventListener("click", async () => {
    $(".pc-go").disabled = true; $(".pc-st").textContent = T("Comparing…");
    try { res = await upload("/api/x/pdf-compare/open", { a: files.a, b: files.b }, p => { $(".pc-st").textContent = T("Uploading {n} %", { n: Math.round(p * 100) }); }); $(".pc-st").textContent = ""; render(); }
    catch (e) { $(".pc-st").textContent = ""; $(".pc-out").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
    $(".pc-go").disabled = false;
  });
  const marks = (side, n) => ((side === "a" ? res.marks_a : res.marks_b)[n] || []).map(m => `<span class="pc-m pc-${m.k}" style="left:${m.r[0] * 100}%;top:${m.r[1] * 100}%;width:${(m.r[2] - m.r[0]) * 100}%;height:${(m.r[3] - m.r[1]) * 100}%"></span>`).join("");
  function render() {
    const c = res.changes, cnt = k => c.filter(x => x.type === k).length, pages = Math.max(res.pages_a, res.pages_b);
    $(".pc-out").innerHTML = `<div class="card-panel x-row"><span class="x-badge ${res.same ? "ok" : "warn"}" style="font-size:14px">${res.same ? "✓ " + T("No text differences") : T("{n} changes", { n: c.length })}</span>
        ${res.same ? "" : `<span class="x-badge">${T("changed")}: ${cnt("changed")}</span><span class="x-badge ok">${T("added")}: ${cnt("added")}</span><span class="x-badge bad">${T("removed")}: ${cnt("removed")}</span>`}
        <span class="x-faint">${T("Pages")}: ${res.pages_a} → ${res.pages_b}</span><span style="flex:1"></span>
        <div class="x-tabs pc-mode"><button type="button" data-m="text" class="${mode === "text" ? "active" : ""}">${T("Text changes")}</button><button type="button" data-m="pixel" class="${mode === "pixel" ? "active" : ""}">${T("Pixel differences")}</button></div>
        <a class="btn ghost small" href="/api/x/pdf-compare/${res.token}/marked.zip">⤓ ${T("Marked PDFs")}</a></div>
      ${!res.text ? `<div class="x-note warn">${T("These PDFs contain no text (scans?). Use the pixel view, or run OCR PDF first.")}</div>` : ""}
      <div class="pc-body"><div class="card-panel pc-changes x-scroll">${c.map((x, i) => `<button type="button" class="pc-ch pc-ch-${x.type}" data-ch="${i}"><small>${T(x.type)} · ${T("page")} ${x.page_b}</small>${x.old ? `<del>${esc(x.old)}</del>` : ""}${x.new ? `<ins>${esc(x.new)}</ins>` : ""}</button>`).join("") || `<p class="x-faint">${T("No changes.")}</p>`}</div>
      <div class="pc-pages">${Array.from({ length: pages }, (_, n) => mode === "text" ? `<div class="pc-row" id="pc-p${n}"><div class="pc-pg">${n < res.pages_a ? `<img src="/api/x/pdf-compare/${res.token}/a/${n}.png" loading="lazy" alt="">${marks("a", n)}` : `<div class="x-empty">${T("no page")}</div>`}<span class="pc-no">${esc(res.name_a)} · ${n + 1}</span></div>
          <div class="pc-pg">${n < res.pages_b ? `<img src="/api/x/pdf-compare/${res.token}/b/${n}.png" loading="lazy" alt="">${marks("b", n)}` : `<div class="x-empty">${T("no page")}</div>`}<span class="pc-no">${esc(res.name_b)} · ${n + 1}</span></div></div>`
        : `<div class="pc-row pc-one" id="pc-p${n}"><div class="pc-pg"><img src="/api/x/pdf-compare/${res.token}/diff/${n}.png" loading="lazy" alt=""><span class="pc-no">${T("page")} ${n + 1}</span></div></div>`).join("")}</div></div>`;
  }
  root.addEventListener("click", e => {
    const m = e.target.closest("[data-m]"); if (m) { mode = m.dataset.m; render(); }
    const ch = e.target.closest("[data-ch]"); if (ch) { const x = res.changes[+ch.dataset.ch]; root.querySelector(`#pc-p${x.page_b - 1}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
})();
