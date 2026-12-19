// Chmod Calculator: checkboxes, octal and symbolic notation stay in sync.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const WHO = [["u", T("Owner")], ["g", T("Group")], ["o", T("Others")]], WHAT = [["r", T("Read"), 4], ["w", T("Write"), 2], ["x", T("Execute"), 1]];
  const SPECIAL = [["setuid", "setuid", 4], ["setgid", "setgid", 2], ["sticky", T("Sticky bit"), 1]];
  const PRESETS = [["644", T("Files (web)")], ["755", T("Folders and scripts")], ["600", T("Private file (SSH key)")], ["700", T("Private folder")], ["775", T("Shared group folder")], ["1777", "/tmp"], ["666", T("Everyone can write")], ["400", T("Read only for owner")]];
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <table class="ch-table"><thead><tr><th></th>${WHAT.map(w => `<th>${w[1]}</th>`).join("")}<th></th></tr></thead>
        <tbody>${WHO.map(([u, n]) => `<tr><th>${n}</th>${WHAT.map(([r]) => `<td><label class="ch-box"><input type="checkbox" data-b="${u}${r}"><span></span></label></td>`).join("")}<td class="ch-dig" data-d="${u}">0</td></tr>`).join("")}</tbody></table>
        <div class="ik-chips ch-special">${SPECIAL.map(([k, n]) => `<label class="check"><input type="checkbox" data-s="${k}"> ${n}</label>`).join("")}</div>
      </div>
      <div class="card-panel">
        <div class="opt"><label>${T("Octal")}</label><input type="text" class="fn-big ch-oct" maxlength="4" spellcheck="false"></div>
        <div class="opt"><label>${T("Symbolic")}</label><input type="text" class="fn-big ch-sym" maxlength="10" spellcheck="false"></div>
        <div class="opt"><label>${T("Command")}</label><div class="dn-row"><input type="text" class="code-out ch-cmd" readonly><button type="button" class="btn small ghost ch-copy">${T("Copy")}</button></div></div>
        <label class="check"><input type="checkbox" class="ch-rec"> ${T("Recursive (-R)")}</label>
        <p class="hint-line ch-explain"></p>
      </div>
    </div>
    <div class="card-panel"><h3>${T("Common values")}</h3><div class="ik-chips">${PRESETS.map(([v, n]) => `<button type="button" class="tab-btn" data-p="${v}"><b>${v}</b> · ${n}</button>`).join("")}</div></div>`;
  const $ = s => root.querySelector(s);
  let mode = 0o644;
  function render(skip) {
    WHO.forEach(([u], i) => { const shift = (2 - i) * 3; WHAT.forEach(([r, , v]) => { root.querySelector(`[data-b="${u}${r}"]`).checked = !!(mode >> shift & v); }); root.querySelector(`[data-d="${u}"]`).textContent = mode >> shift & 7; });
    SPECIAL.forEach(([k, , v]) => { root.querySelector(`[data-s="${k}"]`).checked = !!(mode >> 9 & v); });
    const sp = mode >> 9;
    const oct = (sp ? sp.toString() : "") + (mode & 0o777).toString(8).padStart(3, "0");
    let sym = "";
    WHO.forEach(([u], i) => { const b = mode >> (2 - i) * 3 & 7; sym += (b & 4 ? "r" : "-") + (b & 2 ? "w" : "-");
      const x = b & 1, s = i === 0 ? sp & 4 : i === 1 ? sp & 2 : sp & 1; sym += s ? (i === 2 ? (x ? "t" : "T") : (x ? "s" : "S")) : (x ? "x" : "-"); });
    if (skip !== "oct") $(".ch-oct").value = oct;
    if (skip !== "sym") $(".ch-sym").value = sym;
    $(".ch-cmd").value = `chmod ${$(".ch-rec").checked ? "-R " : ""}${oct} ${T("file")}`;
    const who = WHO.map(([, n], i) => { const b = mode >> (2 - i) * 3 & 7; const can = WHAT.filter(([, , v]) => b & v).map(w => w[1].toLowerCase()); return `${n}: ${can.length ? can.join(", ") : T("nothing")}`; });
    $(".ch-explain").textContent = who.join(" · ");
    $(".ch-oct").classList.remove("bad"); $(".ch-sym").classList.remove("bad");
  }
  root.querySelectorAll("[data-b], [data-s]").forEach(c => c.addEventListener("change", () => {
    mode = 0; WHO.forEach(([u], i) => WHAT.forEach(([r, , v]) => { if (root.querySelector(`[data-b="${u}${r}"]`).checked) mode |= v << (2 - i) * 3; }));
    SPECIAL.forEach(([k, , v]) => { if (root.querySelector(`[data-s="${k}"]`).checked) mode |= v << 9; }); render();
  }));
  $(".ch-oct").addEventListener("input", e => { const v = e.target.value.trim(); if (/^[0-7]{3,4}$/.test(v)) { mode = parseInt(v, 8); render("oct"); } else e.target.classList.add("bad"); });
  $(".ch-sym").addEventListener("input", e => {
    const v = e.target.value.trim().replace(/^[-dl]/, m => v.length === 10 ? "" : m);
    const s = v.length === 10 ? v.slice(1) : v;
    if (!/^[r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-]$/.test(s)) { e.target.classList.add("bad"); return; }
    mode = 0; for (let i = 0; i < 3; i++) { const c = s.slice(i * 3, i * 3 + 3); let b = (c[0] === "r" ? 4 : 0) | (c[1] === "w" ? 2 : 0) | (/[xst]/.test(c[2]) ? 1 : 0); mode |= b << (2 - i) * 3; if (/[sStT]/.test(c[2])) mode |= (i === 0 ? 4 : i === 1 ? 2 : 1) << 9; }
    render("sym");
  });
  $(".ch-rec").addEventListener("change", () => render());
  root.querySelectorAll("[data-p]").forEach(b => b.addEventListener("click", () => { mode = parseInt(b.dataset.p, 8); render(); }));
  $(".ch-copy").addEventListener("click", () => window.Color.copy($(".ch-cmd").value));
  render();
})();
