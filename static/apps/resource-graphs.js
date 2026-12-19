// Resource graphs: CPU, memory, load, network, disk I/O and temperature, sampled by the server.
(() => {
  const { T, esc, get, size } = window.LWX;
  const root = document.getElementById("app-root");
  const BLUE = "#4f8ff7", AMBER = "#e0a43a";
  const CHARTS = [
    { key: "cpu", title: "CPU", unit: "%", max: 100, series: [["cpu", "CPU", BLUE]] },
    { key: "mem", title: "Memory", unit: "%", max: 100, series: [["mem", "RAM", BLUE], ["swap", "Swap", AMBER]] },
    { key: "load", title: "Load (1 min)", unit: "", series: [["load", "Load", BLUE]] },
    { key: "net", title: "Network", unit: "B/s", series: [["rx", "Download", BLUE], ["tx", "Upload", AMBER]] },
    { key: "io", title: "Disk activity", unit: "B/s", series: [["rd", "Read", BLUE], ["wr", "Write", AMBER]] },
    { key: "temp", title: "Temperature", unit: "°C", series: [["temp", "Hottest sensor", BLUE]] },
  ];
  root.innerHTML = `<div class="x-stack"><div class="x-row"><div class="x-tabs rg-range">${["1h", "6h", "24h", "7d", "30d"].map((r, i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-r="${r}">${r}</button>`).join("")}</div>
      <span class="x-faint rg-note" style="flex:1"></span></div>
    <div class="x-stats rg-now"></div><div class="rg-grid">${CHARTS.map(c => `<div class="card-panel rg-card" data-c="${c.key}"><div class="x-row"><h4 style="flex:1;margin:0">${T(c.title)}</h4>
      ${c.series.length > 1 ? `<span class="rg-legend">${c.series.map(s => `<span><i style="background:${s[2]}"></i>${T(s[1])}</span>`).join("")}</span>` : ""}</div>
      <div class="rg-plot"><canvas></canvas><div class="rg-tip" hidden></div></div></div>`).join("")}</div></div>`;
  const $ = s => root.querySelector(s);
  let range = "1h", data = null, hover = null, timer;
  const fmt = (v, unit) => v == null ? "–" : unit === "B/s" ? size(v) + "/s" : unit === "%" ? v.toFixed(1) + " %" : unit === "°C" ? v.toFixed(1) + " °C" : (+v).toFixed(2);
  const tfmt = t => new Date(t * 1000).toLocaleString(document.documentElement.lang, range === "7d" || range === "30d" ? { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
  function nice(max) { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)), n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
  function draw(c) {
    const card = root.querySelector(`[data-c="${c.key}"]`), cv = card.querySelector("canvas"), rows = data.rows;
    const W = cv.parentElement.clientWidth, H = 180, dpr = devicePixelRatio || 1, L = 58, R = 10, Tp = 8, B = 22;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + "px";
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement), ink = css.getPropertyValue("--faint").trim() || "#888", grid = css.getPropertyValue("--border").trim() || "#333";
    const has = rows.some(r => c.series.some(s => r[s[0]] != null));
    card.hidden = c.key === "temp" && !has;
    if (!rows.length || !has) { ctx.fillStyle = ink; ctx.font = "12px system-ui"; ctx.fillText(T("Collecting data… the first values appear after 15 seconds."), L, H / 2); return; }
    const now = data.now, span = { "1h": 3600, "6h": 21600, "24h": 86400, "7d": 604800, "30d": 2592000 }[range], t0 = now - span;
    const vmax = c.max || nice(Math.max(...rows.flatMap(r => c.series.map(s => r[s[0]] || 0))) * 1.1);
    const X = t => L + (t - t0) / span * (W - L - R), Y = v => Tp + (1 - v / vmax) * (H - Tp - B);
    ctx.font = "11px system-ui"; ctx.textAlign = "right"; ctx.strokeStyle = grid; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const v = vmax * i / 4, y = Y(v); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke(); ctx.fillStyle = ink; ctx.fillText(fmt(v, c.unit).replace(".0 ", " "), L - 6, y + 4); }
    ctx.textAlign = "center";
    for (let i = 0; i <= 4; i++) { const t = t0 + span * i / 4; ctx.fillText(tfmt(t), Math.min(W - R - 24, Math.max(L + 24, X(t))), H - 6); }
    const gap = data.interval * 3;
    c.series.forEach(([k, , col], si) => {
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineJoin = "round";
      let prev = null; ctx.beginPath();
      rows.forEach(r => { if (r[k] == null) { prev = null; return; } const x = X(r.t), y = Y(r[k]); if (prev && r.t - prev <= gap) ctx.lineTo(x, y); else ctx.moveTo(x, y); prev = r.t; });
      ctx.stroke();
      if (si === 0 && c.series.length === 1) { // soft area under a single line
        ctx.lineTo(X(rows[rows.length - 1].t), Y(0)); ctx.lineTo(X(rows.find(r => r[k] != null).t), Y(0)); ctx.closePath();
        ctx.fillStyle = col + "22"; ctx.fill();
      }
    });
    if (hover != null) {
      const r = rows.reduce((a, b) => Math.abs(b.t - hover) < Math.abs(a.t - hover) ? b : a);
      const x = X(r.t); ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, Tp); ctx.lineTo(x, H - B); ctx.stroke();
      c.series.forEach(([k, , col]) => { if (r[k] == null) return; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, Y(r[k]), 4, 0, 7); ctx.fill(); });
      const tip = card.querySelector(".rg-tip"); tip.hidden = false;
      tip.innerHTML = `<b>${tfmt(r.t)}</b>${c.series.map(([k, n, col]) => `<div><i style="background:${col}"></i>${T(n)}: ${fmt(r[k], c.unit)}</div>`).join("")}`;
      tip.style.left = Math.min(x + 12, W - 170) + "px";
    } else card.querySelector(".rg-tip").hidden = true;
    cv.onmousemove = e => { const b = cv.getBoundingClientRect(), mx = e.clientX - b.left; if (mx < L) return; hover = t0 + (mx - L) / (W - L - R) * span; CHARTS.forEach(draw); };
    cv.onmouseleave = () => { hover = null; CHARTS.forEach(draw); };
  }
  function now() {
    const r = data.rows[data.rows.length - 1] || {};
    const tiles = [["CPU", fmt(r.cpu, "%")], ["Memory", fmt(r.mem, "%") + (data.info.mem_total ? ` · ${size(data.info.mem_total)}` : "")], ["Load (1 min)", fmt(r.load) + ` / ${data.info.cores} ${T("cores")}`],
      ["Network", `↓ ${fmt(r.rx, "B/s")} ↑ ${fmt(r.tx, "B/s")}`], ["Disk", r.disk != null ? T("{p} % full", { p: r.disk }) : "–"]];
    if (r.temp != null) tiles.push(["Temperature", fmt(r.temp, "°C")]);
    $(".rg-now").innerHTML = tiles.map(([k, v]) => `<div class="x-stat"><b>${esc(v)}</b><span>${T(k)}</span></div>`).join("");
  }
  async function load() {
    try {
      data = await get(`/api/x/resource-graphs/data?range=${range}`);
      $(".rg-note").textContent = data.rows.length ? T("Updated {t}", { t: tfmt(data.now) }) : T("The server samples every 15 seconds while LocalWOW runs.");
      now(); CHARTS.forEach(draw);
    } catch (e) { $(".rg-note").textContent = e.message; }
  }
  root.addEventListener("click", e => { const b = e.target.closest("[data-r]"); if (!b) return; range = b.dataset.r; root.querySelectorAll("[data-r]").forEach(x => x.classList.toggle("active", x === b)); load(); });
  timer = setInterval(() => { if (!document.hidden && (range === "1h" || range === "6h")) load(); }, 15000);
  addEventListener("resize", () => data && CHARTS.forEach(draw));
  load();
})();
