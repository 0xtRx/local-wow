// Contrast Checker (WCAG 2.x).
(() => {
  const T = window.T || (s => s);
  const C = window.Color;
  const root = document.getElementById("app-root");
  let fg = C.parse(localStorage.getItem("lw-cc-fg") || "#f2f2f0"), bg = C.parse(localStorage.getItem("lw-cc-bg") || "#2b2b2b");

  root.innerHTML = `
    <div class="cc-grid">
      <div class="card-panel cc-inputs">
        ${["fg", "bg"].map(k => `<div class="cc-field">
          <label>${k === "fg" ? T("Text color") : T("Background color")}</label>
          <div class="cp-row"><label class="cc-chip"><input type="color" data-k="${k}"></label><input type="text" class="cp-input" data-k="${k}" spellcheck="false"></div>
        </div>`).join("")}
        <button type="button" class="btn small ghost cc-swap">⇅ ${T("Swap colors")}</button>
        <div class="cc-ratio"><span class="cc-num"></span><span class="cc-label">${T("Contrast ratio")}</span></div>
        <div class="cc-badges"></div>
        <button type="button" class="btn small primary cc-fix" hidden>${T("Suggest a passing text color")}</button>
      </div>
      <div class="cc-preview">
        <h2>${T("The quick brown fox")}</h2>
        <p class="cc-large">${T("Large text: 24px regular or 18.7px bold.")}</p>
        <p>${T("Normal text needs a ratio of at least 4.5:1 for AA and 7:1 for AAA. Large text needs 3:1 for AA and 4.5:1 for AAA.")}</p>
        <div class="cc-ui"><button type="button" class="cc-demo-btn">${T("Button")}</button><span class="cc-demo-input">${T("Input field")}</span></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);

  function update(from) {
    const fh = C.toHex(fg), bh = C.toHex(bg);
    localStorage.setItem("lw-cc-fg", fh); localStorage.setItem("lw-cc-bg", bh);
    root.querySelectorAll("input[type=color]").forEach(i => { if (i !== from) i.value = i.dataset.k === "fg" ? fh : bh; });
    root.querySelectorAll(".cp-input").forEach(i => { if (i !== from) i.value = (i.dataset.k === "fg" ? fh : bh).toUpperCase(); });
    const ratio = C.contrast(fg, bg);
    $(".cc-num").textContent = `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1`;
    const pv = $(".cc-preview");
    pv.style.color = fh; pv.style.background = bh;
    pv.querySelector(".cc-demo-btn").style.cssText = `background:${fh};color:${bh}`;
    pv.querySelector(".cc-demo-input").style.borderColor = fh;
    const checks = [["AA", T("Normal text"), 4.5], ["AAA", T("Normal text"), 7], ["AA", T("Large text"), 3], ["AAA", T("Large text"), 4.5], ["AA", T("UI components"), 3]];
    $(".cc-badges").innerHTML = checks.map(([lvl, what, need]) => {
      const ok = ratio >= need;
      return `<div class="cc-badge ${ok ? "pass" : "fail"}"><b>${ok ? "✓" : "✕"} ${lvl}</b><span>${what}</span><small>${need}:1</small></div>`;
    }).join("");
    $(".cc-fix").hidden = ratio >= 4.5;
    $(".cc-num").className = "cc-num " + (ratio >= 7 ? "great" : ratio >= 4.5 ? "good" : ratio >= 3 ? "ok" : "bad");
  }
  root.addEventListener("input", e => {
    const k = e.target.dataset.k;
    if (!k) return;
    const c = C.parse(e.target.value);
    if (!c) return;
    if (k === "fg") fg = c; else bg = c;
    update(e.target);
  });
  $(".cc-swap").onclick = () => { [fg, bg] = [bg, fg]; update(); };
  // Move the text color's lightness (OKLCH) until it reaches 4.5:1, in the direction that needs the smallest change.
  $(".cc-fix").onclick = () => {
    const ok = C.rgbToOklch(fg);
    let best = null;
    for (const dir of [-1, 1]) {
      for (let L = ok.l; L >= 0 && L <= 1; L += dir * 0.005) {
        const c = C.oklchToRgb(L, ok.c, ok.h);
        if (C.contrast(c, bg) >= 4.5) { if (!best || Math.abs(L - ok.l) < best.d) best = { c, d: Math.abs(L - ok.l) }; break; }
      }
    }
    if (best) { fg = best.c; update(); C.toast(T("Text color adjusted")); }
  };
  update();
})();
