// Gradient Maker: linear / radial / conic with color stops, CSS + PNG export.
(() => {
  const T = window.T || (s => s);
  const C = window.Color;
  const root = document.getElementById("app-root");
  let state = { type: "linear", angle: 135, stops: [{ c: "#9bc139", p: 0 }, { c: "#1abc9c", p: 100 }] };
  try { const s = JSON.parse(localStorage.getItem("lw-grad")); if (s?.stops?.length >= 2) state = s; } catch (_) {}

  root.innerHTML = `
    <div class="gm-preview"><div class="gm-bar"></div></div>
    <div class="gm-grid">
      <div class="card-panel">
        <div class="opt"><label>${T("Gradient type")}</label>
          <div class="tabs-row">${["linear", "radial", "conic"].map(t => `<button type="button" class="tab-btn" data-type="${t}">${T(t[0].toUpperCase() + t.slice(1))}</button>`).join("")}</div></div>
        <div class="opt gm-angle"><label>${T("Angle")} <b class="gm-angle-v"></b></label><input type="range" min="0" max="360" class="gm-range"></div>
        <div class="opt"><label>${T("Color stops")}</label><div class="gm-stops"></div></div>
        <div class="actions left">
          <button type="button" class="btn small ghost" data-a="add">${T("+ Stop")}</button>
          <button type="button" class="btn small ghost" data-a="reverse">${T("Reverse")}</button>
          <button type="button" class="btn small ghost" data-a="random">${T("Random")}</button>
        </div>
      </div>
      <div class="card-panel">
        <div class="opt"><label>CSS</label><textarea class="code-out" readonly rows="4"></textarea></div>
        <div class="actions left">
          <button type="button" class="btn small primary" data-a="copy">${T("Copy CSS")}</button>
          <button type="button" class="btn small ghost" data-a="png">${T("Download PNG")}</button>
        </div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);

  const css = () => {
    const stops = [...state.stops].sort((a, b) => a.p - b.p).map(s => `${s.c} ${s.p}%`).join(", ");
    if (state.type === "radial") return `radial-gradient(circle, ${stops})`;
    if (state.type === "conic") return `conic-gradient(from ${state.angle}deg, ${stops})`;
    return `linear-gradient(${state.angle}deg, ${stops})`;
  };
  function render() {
    localStorage.setItem("lw-grad", JSON.stringify(state));
    $(".gm-preview").style.background = css();
    $(".gm-bar").style.background = `linear-gradient(90deg, ${[...state.stops].sort((a, b) => a.p - b.p).map(s => `${s.c} ${s.p}%`).join(", ")})`;
    $(".code-out").value = `background: ${state.stops[0].c};\nbackground: ${css()};`;
    $(".gm-range").value = state.angle;
    $(".gm-angle-v").textContent = `${state.angle}°`;
    $(".gm-angle").hidden = state.type === "radial";
    root.querySelectorAll("[data-type]").forEach(b => b.classList.toggle("active", b.dataset.type === state.type));
    $(".gm-stops").innerHTML = state.stops.map((s, i) => `<div class="gm-stop">
      <label class="cc-chip"><input type="color" value="${s.c}" data-i="${i}" data-k="c"></label>
      <input type="text" class="cp-input" value="${s.c.toUpperCase()}" data-i="${i}" data-k="t" spellcheck="false">
      <input type="range" min="0" max="100" value="${s.p}" data-i="${i}" data-k="p"><span class="gm-pct">${s.p}%</span>
      <button type="button" class="gm-del" data-del="${i}" ${state.stops.length <= 2 ? "hidden" : ""}>×</button></div>`).join("");
  }
  root.addEventListener("input", e => {
    const t = e.target;
    if (t.classList.contains("gm-range")) { state.angle = +t.value; render(); return; }
    const i = t.dataset.i;
    if (i === undefined) return;
    const s = state.stops[+i];
    if (t.dataset.k === "c") s.c = t.value;
    if (t.dataset.k === "t") { const c = C.parse(t.value); if (!c) return; s.c = C.toHex(c); }
    if (t.dataset.k === "p") s.p = +t.value;
    // Update without rebuilding the row being edited (keeps the slider grabbed).
    $(".gm-preview").style.background = css();
    $(".code-out").value = `background: ${state.stops[0].c};\nbackground: ${css()};`;
    t.parentElement.closest(".gm-stop").querySelector(".gm-pct").textContent = `${s.p}%`;
    localStorage.setItem("lw-grad", JSON.stringify(state));
  });
  root.addEventListener("change", e => { if (e.target.dataset.i !== undefined) render(); });
  root.addEventListener("click", e => {
    const ty = e.target.closest("[data-type]");
    if (ty) { state.type = ty.dataset.type; render(); }
    if (e.target.dataset.del !== undefined) { state.stops.splice(+e.target.dataset.del, 1); render(); }
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "add") {
      const s = [...state.stops].sort((x, y) => x.p - y.p);
      let gap = 0, at = 50;
      for (let i = 1; i < s.length; i++) if (s[i].p - s[i - 1].p > gap) { gap = s[i].p - s[i - 1].p; at = Math.round((s[i].p + s[i - 1].p) / 2); }
      state.stops.push({ c: "#ffffff", p: at }); render();
    }
    if (a === "reverse") { state.stops = state.stops.map(s => ({ ...s, p: 100 - s.p })); render(); }
    if (a === "random") {
      const h = Math.random() * 360;
      state.stops = [0, 100].map((p, i) => ({ c: C.toHex(C.oklchToRgb(0.55 + i * 0.2, 0.16, h + i * (40 + Math.random() * 80))), p }));
      state.angle = Math.round(Math.random() * 360); render();
    }
    if (a === "copy") C.copy(`background: ${css()};`);
    if (a === "png") {
      const cv = document.createElement("canvas"); cv.width = 1920; cv.height = 1080;
      const x = cv.getContext("2d");
      let g;
      const stops = [...state.stops].sort((p, q) => p.p - q.p);
      if (state.type === "radial") g = x.createRadialGradient(960, 540, 0, 960, 540, Math.hypot(960, 540));
      else if (state.type === "conic" && x.createConicGradient) g = x.createConicGradient((state.angle - 90) * Math.PI / 180, 960, 540);
      else {
        const r = (state.angle - 90) * Math.PI / 180, len = Math.abs(1920 * Math.cos(r)) + Math.abs(1080 * Math.sin(r));
        g = x.createLinearGradient(960 - Math.cos(r) * len / 2, 540 - Math.sin(r) * len / 2, 960 + Math.cos(r) * len / 2, 540 + Math.sin(r) * len / 2);
      }
      stops.forEach(s => g.addColorStop(s.p / 100, s.c));
      x.fillStyle = g; x.fillRect(0, 0, 1920, 1080);
      cv.toBlob(b => C.download("gradient.png", b));
    }
  });
  render();
})();
