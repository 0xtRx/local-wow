// Chart Maker: paste a small table, pick a chart type and download it as an image.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("chart-root") || document.getElementById("app-root");
  // Categorical slots in fixed order (colorblind-checked); light and dark variants.
  const THEMES = {
    classic: { light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
      dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"] },
    brand: { light: ["#6f9a1e", "#3b6fe0", "#139c80", "#e8590c", "#c2418f", "#d99a00", "#7c5ce0", "#e03131"],
      dark: ["#8aad2c", "#4c84f0", "#15a487", "#f2711c", "#d65aa8", "#c99400", "#9b85f2", "#ef5350"] },
  };
  const BG = { light: { bg: "#ffffff", text: "#191919", muted: "#666666", grid: "#e6e6e6" },
    dark: { bg: "#202020", text: "#efefef", muted: "#9c9c9c", grid: "#383838" },
    transparent: { bg: null, text: "#191919", muted: "#666666", grid: "#e0e0e0" } };
  const SAMPLE = `Month,2025,2026\nJan,120,140\nFeb,135,160\nMar,150,155\nApr,142,190\nMay,170,210\nJun,182,236`;
  const st = { type: "bar", title: T("Monthly sales"), subtitle: "", yLabel: "", stacked: false, values: false, bg: "light", theme: "classic",
    w: 1600, h: 1000, colors: {} };
  root.innerHTML = `
    <div class="ik-grid">
      <div class="card-panel ik-stage-wrap"><div class="ik-stage ch-stage"><canvas class="ch-canvas"></canvas></div></div>
      <div class="card-panel ik-side">
        <h3>${T("Chart type")}</h3>
        <div class="ik-chips ch-types">${[["bar", T("Bars")], ["hbar", T("Horizontal bars")], ["line", T("Line")], ["area", T("Area")], ["pie", T("Pie")], ["doughnut", T("Doughnut")]]
          .map(([v, l]) => `<button type="button" class="tab-btn" data-t="${v}">${l}</button>`).join("")}</div>
        <h3>${T("Data")}</h3>
        <div class="opt"><textarea class="ch-data cp-input" rows="8" spellcheck="false"></textarea>
          <small>${T("First row: names of the series. First column: labels. Paste straight from Excel works too.")}</small></div>
        <div class="ik-fields">
          <div class="opt"><label>${T("Title")}</label><input type="text" class="ch-title"></div>
          <div class="opt"><label>${T("Subtitle")}</label><input type="text" class="ch-sub"></div>
          <div class="opt ch-yl"><label>${T("Axis title")}</label><input type="text" class="ch-ylabel"></div>
          <div class="opt"><label>${T("Colors")}</label><select class="ch-theme"><option value="classic">${T("Classic")}</option><option value="brand">LocalWOW</option></select></div>
          <div class="opt"><label>${T("Background")}</label><select class="ch-bg"><option value="light">${T("Light")}</option><option value="dark">${T("Dark")}</option><option value="transparent">${T("Transparent")}</option></select></div>
          <div class="opt"><label>${T("Size (px)")}</label><select class="ch-size"><option value="1600x1000">1600 × 1000</option><option value="1920x1080">1920 × 1080</option><option value="1200x1200">1200 × 1200</option><option value="1080x1350">1080 × 1350</option><option value="2400x1200">2400 × 1200</option></select></div>
        </div>
        <div class="ik-checks"><label class="check ch-stk"><input type="checkbox" class="ch-stacked"> ${T("Stacked")}</label>
          <label class="check"><input type="checkbox" class="ch-values"> ${T("Show values")}</label></div>
        <div class="ch-series"></div>
        <h3>${T("Download")}</h3>
        <div class="ik-save"></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const canvas = $(".ch-canvas"), ctx = canvas.getContext("2d");
  $(".ch-data").value = SAMPLE;

  function parse() {
    const text = $(".ch-data").value.trim();
    const sep = text.includes("\t") ? "\t" : text.split("\n")[0].includes(";") ? ";" : ",";
    const rows = text.split(/\r?\n/).filter(r => r.trim()).map(r => r.split(sep).map(c => c.trim()));
    if (rows.length < 2) return { labels: [], series: [] };
    const head = rows[0], body = rows.slice(1);
    const num = v => parseFloat(String(v || "").replace(/\s/g, "").replace(/,(?=\d{1,2}$)/, ".").replace(/[^\d.\-eE]/g, ""));
    const series = head.slice(1).map((name, j) => ({ name: name || `${T("Series")} ${j + 1}`, values: body.map(r => num(r[j + 1]) || 0) }));
    return { labels: body.map(r => r[0]), series: series.length ? series : [{ name: head[0], values: body.map(() => 0) }] };
  }
  const nice = max => { // round axis maximum and step
    if (max <= 0) return { max: 1, step: 0.25 };
    const raw = max / 5, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    return { max: Math.ceil(max / step) * step, step };
  };
  const fmt = v => Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : Math.abs(v) >= 1e4 ? (v / 1e3).toFixed(1).replace(/\.0$/, "") + "k" : (+v.toFixed(2)).toLocaleString();

  function render(c, W, H) {
    const d = parse(), pal = BG[st.bg], mode = st.bg === "dark" ? "dark" : "light";
    const base = THEMES[st.theme][mode], color = (i, name) => st.colors[name] || base[i % base.length];
    const u = Math.min(W, H) / 1000; // unit: 1 at 1000px
    c.clearRect(0, 0, W, H);
    if (pal.bg) { c.fillStyle = pal.bg; c.fillRect(0, 0, W, H); }
    const font = (wt, px) => `${wt} ${px * u}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
    let top = 60 * u;
    const left0 = 70 * u, right0 = W - 60 * u;
    c.textBaseline = "alphabetic"; c.textAlign = "left";
    if (st.title) { c.fillStyle = pal.text; c.font = font(700, 44); c.fillText(st.title, left0, top + 40 * u); top += 62 * u; }
    if (st.subtitle) { c.fillStyle = pal.muted; c.font = font(400, 28); c.fillText(st.subtitle, left0, top + 26 * u); top += 46 * u; }
    const pie = st.type === "pie" || st.type === "doughnut";
    // legend: >= 2 series, or categories for pie
    const items = pie ? foldPie(d).map((s, i) => ({ name: s.name, color: color(i, s.name) })) : d.series.map((s, i) => ({ name: s.name, color: color(i, s.name) }));
    if (items.length >= 2) {
      top += 18 * u;
      c.font = font(500, 26); let x = left0; const y = top + 14 * u;
      items.forEach(it => {
        const w = c.measureText(it.name).width + 70 * u;
        if (x + w > right0) { x = left0; top += 42 * u; }
        c.fillStyle = it.color; c.beginPath(); c.roundRect ? c.roundRect(x, top + 14 * u - 11 * u, 22 * u, 22 * u, 5 * u) : c.rect(x, top, 22 * u, 22 * u); c.fill();
        c.fillStyle = pal.text; c.textBaseline = "middle"; c.fillText(it.name, x + 32 * u, top + 14 * u); x += w;
      });
      void y; top += 52 * u;
    }
    top += 20 * u;
    const bottom = H - 50 * u;
    if (!d.labels.length) { c.fillStyle = pal.muted; c.font = font(500, 30); c.fillText(T("Add some data to see the chart."), left0, top + 40 * u); return; }
    if (pie) return drawPie(c, d, { x: left0, y: top, w: right0 - left0, h: bottom - top }, u, pal, color, font);

    const hb = st.type === "hbar", stack = st.stacked && (st.type === "bar" || hb || st.type === "area");
    const totals = d.labels.map((_, i) => d.series.reduce((a, s) => a + Math.max(0, s.values[i]), 0));
    const maxV = stack ? Math.max(...totals) : Math.max(...d.series.flatMap(s => s.values));
    const minV = Math.min(0, ...d.series.flatMap(s => s.values));
    const ax = nice(Math.max(maxV, 0)), axMin = minV < 0 ? -nice(-minV).max : 0;
    c.font = font(400, 24);
    const tickW = Math.max(...Array.from({ length: Math.round((ax.max - axMin) / ax.step) + 1 }, (_, i) => c.measureText(fmt(axMin + i * ax.step)).width));
    const labW = hb ? Math.min(W * 0.3, Math.max(...d.labels.map(l => c.measureText(l).width))) + 20 * u : tickW + 18 * u;
    const yl = st.yLabel ? 44 * u : 0;
    const P = { x: left0 + (hb ? labW : labW + yl), y: top, w: right0 - left0 - (hb ? labW : labW + yl), h: bottom - top - (hb ? 40 * u + yl : 44 * u) };
    const val = v => (v - axMin) / (ax.max - axMin);
    // grid + value axis
    c.strokeStyle = pal.grid; c.lineWidth = Math.max(1, u); c.fillStyle = pal.muted; c.font = font(400, 24);
    for (let v = axMin; v <= ax.max + 1e-9; v += ax.step) {
      if (hb) { const x = P.x + val(v) * P.w; line(c, x, P.y, x, P.y + P.h); c.textAlign = "center"; c.textBaseline = "top"; c.fillText(fmt(v), x, P.y + P.h + 12 * u); }
      else { const y = P.y + P.h - val(v) * P.h; line(c, P.x, y, P.x + P.w, y); c.textAlign = "right"; c.textBaseline = "middle"; c.fillText(fmt(v), P.x - 14 * u, y); }
    }
    if (st.yLabel) {
      c.save(); c.fillStyle = pal.muted; c.font = font(500, 24); c.textAlign = "center";
      if (hb) { c.textBaseline = "bottom"; c.fillText(st.yLabel, P.x + P.w / 2, bottom); }
      else { c.translate(left0 + 12 * u, P.y + P.h / 2); c.rotate(-Math.PI / 2); c.textBaseline = "middle"; c.fillText(st.yLabel, 0, 0); }
      c.restore();
    }
    const n = d.labels.length, band = (hb ? P.h : P.w) / n;
    // category labels (thinned if they would collide)
    c.fillStyle = pal.muted; c.font = font(400, 24);
    const every = hb ? 1 : Math.max(1, Math.ceil(Math.max(...d.labels.map(l => c.measureText(l).width)) / (band * 0.92)));
    d.labels.forEach((l, i) => {
      if (i % every) return;
      if (hb) { c.textAlign = "right"; c.textBaseline = "middle"; c.fillText(clip(c, l, labW - 20 * u), P.x - 14 * u, P.y + band * (i + 0.5)); }
      else { c.textAlign = "center"; c.textBaseline = "top"; c.fillText(l, P.x + band * (i + 0.5), P.y + P.h + 12 * u); }
    });
    const zero = val(0);
    if (st.type === "bar" || hb) {
      const groups = stack ? 1 : d.series.length, gap = 2 * u;
      const inner = band * 0.7, bw = Math.max(2 * u, (inner - gap * (groups - 1)) / groups);
      d.labels.forEach((_, i) => {
        let acc = 0;
        d.series.forEach((s, j) => {
          const v = s.values[i], from = stack ? acc : 0, to = stack ? acc + Math.max(0, v) : v;
          if (stack) acc = to;
          const off = band * i + (band - inner) / 2 + (stack ? 0 : j * (bw + gap));
          const isTop = !stack || j === d.series.length - 1 || d.series.slice(j + 1).every(t => !(t.values[i] > 0));
          c.fillStyle = color(j, s.name);
          const a = val(from), b = val(to), r = Math.min(4 * u * 2, bw / 2);
          if (hb) bar(c, P.x + Math.min(a, b) * P.w, P.y + off, Math.abs(b - a) * P.w, bw, isTop ? r : 0, v < 0 ? "left" : "right", stack && j > 0 ? gap : 0);
          else bar(c, P.x + off, P.y + P.h - Math.max(a, b) * P.h, bw, Math.abs(b - a) * P.h, isTop ? r : 0, v < 0 ? "bottom" : "top", stack && j > 0 ? gap : 0);
          if (st.values && (!stack || isTop)) {
            const shown = stack ? to : v;
            c.fillStyle = pal.text; c.font = font(600, 22);
            if (hb) { c.textAlign = "left"; c.textBaseline = "middle"; c.fillText(fmt(shown), P.x + b * P.w + 8 * u, P.y + off + bw / 2); }
            else { c.textAlign = "center"; c.textBaseline = "bottom"; c.fillText(fmt(shown), P.x + off + bw / 2, P.y + P.h - b * P.h - 6 * u); }
          }
        });
      });
    } else {
      const xs = i => P.x + band * (i + 0.5), ys = v => P.y + P.h - val(v) * P.h;
      const acc = d.labels.map(() => 0);
      d.series.forEach((s, j) => {
        const pts = s.values.map((v, i) => { const lo = stack ? acc[i] : 0, hi = stack ? acc[i] + v : v; return { x: xs(i), y: ys(hi), y0: ys(lo) }; });
        if (stack) s.values.forEach((v, i) => { acc[i] += v; });
        const col = color(j, s.name);
        if (st.type === "area") {
          c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y));
          pts.slice().reverse().forEach(p => c.lineTo(p.x, stack ? p.y0 : ys(0))); c.closePath();
          c.globalAlpha = stack ? 0.85 : 0.22; c.fillStyle = col; c.fill(); c.globalAlpha = 1;
        }
        c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y));
        c.strokeStyle = col; c.lineWidth = 4 * u; c.lineJoin = "round"; c.lineCap = "round"; c.stroke();
        if (st.type === "line" && n <= 40) pts.forEach(p => { c.beginPath(); c.arc(p.x, p.y, 7 * u, 0, Math.PI * 2); c.fillStyle = col; c.fill(); c.lineWidth = 3 * u; c.strokeStyle = pal.bg || "#fff"; c.stroke(); });
        if (st.values) { c.fillStyle = pal.text; c.font = font(600, 22); c.textAlign = "center"; c.textBaseline = "bottom"; pts.forEach((p, i) => c.fillText(fmt(stack ? acc[i] : s.values[i]), p.x, p.y - 12 * u)); }
      });
    }
    // baseline
    c.strokeStyle = pal.muted; c.lineWidth = 1.5 * u;
    if (hb) line(c, P.x + zero * P.w, P.y, P.x + zero * P.w, P.y + P.h); else line(c, P.x, P.y + P.h - zero * P.h, P.x + P.w, P.y + P.h - zero * P.h);
  }
  function line(c, x1, y1, x2, y2) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
  function clip(c, s, w) { if (c.measureText(s).width <= w) return s; while (s.length > 1 && c.measureText(s + "…").width > w) s = s.slice(0, -1); return s + "…"; }
  // Bar with rounded data-end only; `inset` leaves a surface gap between stacked segments.
  function bar(c, x, y, w, h, r, end, inset) {
    if (inset) { if (end === "top") h -= inset; else if (end === "right") { x += inset; w -= inset; } }
    if (w <= 0 || h <= 0) return;
    r = Math.min(r, w / 2, h / 2);
    const rr = { top: [r, r, 0, 0], bottom: [0, 0, r, r], right: [0, r, r, 0], left: [r, 0, 0, r] }[end];
    c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, rr) : c.rect(x, y, w, h); c.fill();
  }
  function foldPie(d) { // first series, at most 8 slices: the rest becomes "Other"
    const s = d.series[0] || { values: [] };
    let items = d.labels.map((l, i) => ({ name: l, v: Math.max(0, s.values[i] || 0) })).filter(x => x.v > 0);
    if (items.length > 8) { const rest = items.slice(7).reduce((a, x) => a + x.v, 0); items = [...items.slice(0, 7), { name: T("Other"), v: rest }]; }
    return items;
  }
  function drawPie(c, d, box, u, pal, color, font) {
    const items = foldPie(d), sum = items.reduce((a, x) => a + x.v, 0) || 1;
    const R = Math.min(box.w, box.h) / 2 - 50 * u, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    let a = -Math.PI / 2;
    items.forEach((it, i) => {
      const da = it.v / sum * Math.PI * 2;
      c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, a, a + da); c.closePath();
      c.fillStyle = color(i, it.name); c.fill();
      c.strokeStyle = pal.bg || "#fff"; c.lineWidth = 4 * u; c.stroke(); // surface gap between slices
      const mid = a + da / 2, pct = it.v / sum * 100;
      if (pct >= 4) {
        const lr = st.type === "doughnut" ? R * 0.8 : R * 0.66;
        c.fillStyle = "#fff"; c.font = font(700, 26); c.textAlign = "center"; c.textBaseline = "middle";
        c.shadowColor = "rgba(0,0,0,.35)"; c.shadowBlur = 4 * u;
        c.fillText(st.values ? fmt(it.v) : `${Math.round(pct)}%`, cx + Math.cos(mid) * lr, cy + Math.sin(mid) * lr);
        c.shadowColor = "transparent";
      }
      a += da;
    });
    if (st.type === "doughnut") {
      c.save(); if (pal.bg) c.fillStyle = pal.bg; else c.globalCompositeOperation = "destination-out"; c.beginPath(); c.arc(cx, cy, R * 0.58, 0, Math.PI * 2); c.fill(); c.restore();
      c.fillStyle = pal.text; c.font = font(800, 54); c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(fmt(sum), cx, cy - 6 * u);
      c.fillStyle = pal.muted; c.font = font(500, 24); c.fillText(T("Total"), cx, cy + 40 * u);
    }
  }

  function paint() {
    const wrap = $(".ch-stage").getBoundingClientRect();
    const f = K.fit(st.w, st.h, Math.max(200, wrap.width), Math.max(240, window.innerHeight * 0.7));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(f.w * dpr); canvas.height = Math.round(f.h * dpr);
    canvas.style.width = f.w + "px"; canvas.style.height = f.h + "px";
    ctx.setTransform(canvas.width / st.w, 0, 0, canvas.height / st.h, 0, 0);
    render(ctx, st.w, st.h);
    root.querySelectorAll(".ch-types .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.t === st.type));
    const pie = st.type === "pie" || st.type === "doughnut";
    $(".ch-stk").hidden = st.type === "line" || pie; $(".ch-yl").hidden = pie;
    $(".ch-stage").classList.toggle("checker", st.bg === "transparent");
    seriesColors();
  }
  function seriesColors() {
    const d = parse(), mode = st.bg === "dark" ? "dark" : "light", base = THEMES[st.theme][mode];
    const pie = st.type === "pie" || st.type === "doughnut";
    const names = pie ? foldPie(d).map(x => x.name) : d.series.map(s => s.name);
    const key = names.join("|") + st.theme + mode;
    const box = $(".ch-series");
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = `<h3>${T("Colors")}</h3><div class="ch-colors">${names.map((n, i) => `<label class="ch-col"><input type="color" data-n="${K.esc(n)}" value="${st.colors[n] || base[i % base.length]}"><span>${K.esc(n)}</span></label>`).join("")}</div>`;
    box.querySelectorAll("input").forEach(i => i.addEventListener("input", () => { st.colors[i.dataset.n] = i.value; paint(); }));
  }
  root.querySelectorAll(".ch-types .tab-btn").forEach(b => b.addEventListener("click", () => { st.type = b.dataset.t; paint(); }));
  const bind = (sel, ev, fn) => $(sel).addEventListener(ev, e => { fn(e.target); paint(); });
  bind(".ch-data", "input", () => {});
  bind(".ch-title", "input", t => { st.title = t.value; });
  bind(".ch-sub", "input", t => { st.subtitle = t.value; });
  bind(".ch-ylabel", "input", t => { st.yLabel = t.value; });
  bind(".ch-theme", "change", t => { st.theme = t.value; st.colors = {}; });
  bind(".ch-bg", "change", t => { st.bg = t.value; st.colors = {}; });
  bind(".ch-size", "change", t => { [st.w, st.h] = t.value.split("x").map(Number); });
  bind(".ch-stacked", "change", t => { st.stacked = t.checked; });
  bind(".ch-values", "change", t => { st.values = t.checked; });
  $(".ch-title").value = st.title;
  window.addEventListener("resize", paint);
  K.exportBar($(".ik-save"), () => {
    const c = document.createElement("canvas");
    c.width = st.w; c.height = st.h;
    render(c.getContext("2d"), st.w, st.h);
    return c;
  }, () => (st.title || "chart").replace(/[\\/:*?"<>|]+/g, "").trim() || "chart");
  requestAnimationFrame(paint);
  // Used by "CSV / Excel to Chart" to fill in data from a file.
  window.ChartMaker = {
    setData(text, title) {
      $(".ch-data").value = text;
      if (title != null) { st.title = title; $(".ch-title").value = title; }
      st.colors = {}; $(".ch-series").dataset.key = ""; paint();
    },
  };
})();
