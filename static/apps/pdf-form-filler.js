// PDF Form Filler: real inputs on top of the rendered pages, filled into the PDF on the server.
(() => {
  const { T, esc, upload, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="pf-dz"></div><p class="sn-err pf-err"></p></div>
    <div class="card-panel x-stack pf-bar" hidden><div class="x-row"><b class="pf-sum" style="flex:1"></b><label class="check"><input type="checkbox" class="pf-flat"> ${T("Flatten (fields can't be changed afterwards)")}</label>
      <button type="button" class="btn ghost small pf-clear">${T("Clear all")}</button><button type="button" class="btn primary pf-save">${T("Download filled PDF")}</button></div></div>
    <div class="pf-pages"></div></div>`;
  const $ = s => root.querySelector(s);
  let doc = null;
  function render() {
    const byPage = {};
    doc.fields.forEach(f => (byPage[f.page] = byPage[f.page] || []).push(f));
    $(".pf-pages").innerHTML = doc.pages.map((p, n) => `<div class="pf-page" style="aspect-ratio:${p.w}/${p.h}"><img src="/api/x/pdf-form-filler/${doc.token}/page/${n}.png" alt="" loading="lazy">
      ${(byPage[n] || []).map(f => { const [x0, y0, x1, y1] = f.rect, st = `left:${x0 / p.w * 100}%;top:${y0 / p.h * 100}%;width:${(x1 - x0) / p.w * 100}%;height:${(y1 - y0) / p.h * 100}%`;
        const tip = esc(f.label || f.name), ro = f.readonly ? "disabled" : "";
        if (f.type === "CheckBox") return `<input type="checkbox" class="pf-f" style="${st}" data-x="${f.xref}" title="${tip}" ${f.value && f.value !== "Off" ? "checked" : ""} ${ro}>`;
        if (f.type === "RadioButton") return `<input type="radio" class="pf-f" name="r-${esc(f.name)}" style="${st}" data-x="${f.xref}" title="${tip}" ${f.value && f.value !== "Off" && f.value === f.on ? "checked" : ""} ${ro}>`;
        if (f.type === "ComboBox" || f.type === "ListBox") return `<select class="pf-f" style="${st}" data-x="${f.xref}" title="${tip}" ${ro}><option value=""></option>${f.choices.map(c => `<option ${c === f.value ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>`;
        if (f.type === "Text" && f.multiline) return `<textarea class="pf-f" style="${st}" data-x="${f.xref}" title="${tip}" ${f.maxlen ? `maxlength="${f.maxlen}"` : ""} ${ro}>${esc(f.value || "")}</textarea>`;
        if (f.type === "Text") return `<input type="text" class="pf-f" style="${st}" data-x="${f.xref}" title="${tip}" value="${esc(f.value || "")}" ${f.maxlen ? `maxlength="${f.maxlen}"` : ""} ${ro}>`;
        return "";
      }).join("")}</div>`).join("");
    fit();
  }
  function fit() {  // font size follows the page width
    root.querySelectorAll(".pf-page").forEach((pg, n) => { const s = pg.clientWidth / doc.pages[n].w; pg.querySelectorAll("input[type=text], textarea, select").forEach(i => { i.style.fontSize = Math.max(8, Math.min(i.clientHeight * 0.62, 11 * s)) + "px"; }); });
  }
  function values() {
    const v = {};
    root.querySelectorAll(".pf-f").forEach(i => { v[i.dataset.x] = i.type === "checkbox" || i.type === "radio" ? (i.checked ? "on" : "") : i.value; });
    return v;
  }
  window.ImgKit.dropzone($(".pf-dz"), { accept: ".pdf", title: T("Drop a PDF form"), button: T("Choose file"), onFiles: async f => {
    $(".pf-err").textContent = "";
    try {
      doc = await upload("/api/x/pdf-form-filler/open", { file: f[0] });
      $(".pf-bar").hidden = false;
      $(".pf-sum").textContent = `${doc.name} · ${T("{n} fields", { n: doc.fields.length })}`;
      if (!doc.fields.length) $(".pf-err").innerHTML = `${T("This PDF has no form fields.")} <a href="/tool/add-text-pdf">${T("Use Add Text to PDF to write on it.")}</a>`;
      render();
    } catch (e) { $(".pf-err").textContent = e.message; }
  } });
  $(".pf-clear").addEventListener("click", () => root.querySelectorAll(".pf-f").forEach(i => { if (i.type === "checkbox" || i.type === "radio") i.checked = false; else i.value = ""; }));
  $(".pf-save").addEventListener("click", async () => {
    try { const r = await upload(`/api/x/pdf-form-filler/${doc.token}/fill`, { values: JSON.stringify(values()), flatten: $(".pf-flat").checked ? "on" : "" }, null, true); save(r.name, r.blob); }
    catch (e) { window.Color.toast(e.message); }
  });
  addEventListener("resize", () => doc && fit());
})();
