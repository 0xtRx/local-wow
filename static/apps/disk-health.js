// Disk health: S.M.A.R.T. summary of every drive, with plain warnings and the raw attribute table.
(() => {
  const { T, esc, get, post, size, num } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-row"><button type="button" class="btn ghost small dh-reload">↻ ${T("Refresh")}</button><span class="x-faint dh-note"></span></div><div class="dh-list x-stack"><div class="x-empty">${T("Loading…")}</div></div>`;
  const $ = s => root.querySelector(s);
  const badge = st => `<span class="x-badge ${st === "ok" ? "ok" : st === "warn" ? "warn" : st === "bad" ? "bad" : ""}">${st === "ok" ? "✓ " + T("Healthy") : st === "warn" ? "⚠ " + T("Check") : st === "bad" ? "✗ " + T("Failing") : T("Unknown")}</span>`;
  async function load() {
    $(".dh-list").innerHTML = `<div class="x-empty">${T("Reading the drives… this can take a few seconds.")}</div>`;
    try {
      const j = await get("/api/x/disk-health/");
      $(".dh-note").textContent = j.note && j.drives.length ? T(j.note) : "";
      if (!j.drives.length) { $(".dh-list").innerHTML = `<div class="x-note warn">${esc(T(j.note || "No drives found."))}</div>`; return; }
      $(".dh-list").innerHTML = j.drives.map((d, i) => d.error ? `<div class="card-panel"><b>${esc(d.device)}</b> <span class="x-badge">${T("Unknown")}</span><p class="sn-err">${esc(d.error)}</p></div>` : `
        <div class="card-panel x-stack dh-drive">
          <div class="x-row"><span class="dh-kind">${esc(d.kind)}</span><div style="flex:1;min-width:0"><b>${esc(d.model || d.device)}</b><div class="x-faint">${esc(d.device)} · ${size(d.capacity)} · ${T("Serial")} ${esc(d.serial)} · FW ${esc(d.firmware)}</div></div>${badge(d.status)}</div>
          ${d.warnings.length ? `<div class="x-note ${d.status === "bad" ? "bad" : "warn"}">${d.warnings.map(w => esc(T(w))).join("<br>")}</div>` : ""}
          <div class="x-stats">
            <div><b>${d.temperature != null ? d.temperature + " °C" : "–"}</b><span>${T("Temperature")}</span></div>
            <div><b>${d.hours != null ? num(d.hours) + " h" : "–"}</b><span>${T("Power-on time")}${d.hours ? ` (${(d.hours / 8766).toFixed(1)} ${T("years")})` : ""}</span></div>
            <div><b>${d.life_left != null ? d.life_left + " %" : d.kind === "HDD" ? "–" : "?"}</b><span>${T("Life left")}</span></div>
            <div><b>${d.written ? size(d.written) : "–"}</b><span>${T("Data written")}</span></div>
            <div><b>${(d.reallocated ?? d.media_errors ?? 0)}</b><span>${d.kind === "NVMe" ? T("Media errors") : T("Bad sectors")}</span></div>
            <div><b>${d.cycles != null ? num(d.cycles) : "–"}</b><span>${T("Power cycles")}</span></div></div>
          <details><summary>${T("All attributes")} (${d.attributes.length})</summary><div class="x-scroll"><table class="x-table"><tr><th>ID</th><th>${T("Name")}</th><th>${T("Value")}</th><th>${T("Worst")}</th><th>${T("Threshold")}</th><th>${T("Raw")}</th></tr>
            ${d.attributes.map(a => `<tr class="${a.failing ? "dh-fail" : ""}"><td>${a.id ?? ""}</td><td>${esc(a.name)}</td><td>${a.value ?? ""}</td><td>${a.worst ?? ""}</td><td>${a.thresh ?? ""}</td><td class="mono">${esc(a.raw)}</td></tr>`).join("")}</table></div></details>
          <details class="dh-hist" data-key="${esc(d.serial || d.device)}"><summary>${T("History")}</summary><div class="dh-charts"></div></details>
          ${d.self_tests.length ? `<details><summary>${T("Self-tests")}</summary><table class="x-table">${d.self_tests.map(t => `<tr><td>${esc(t.type)}</td><td>${esc(t.status)}</td><td>${t.hours ?? ""} h</td></tr>`).join("")}</table></details>` : ""}
          <div class="x-row"><button type="button" class="btn ghost small" data-test="${esc(d.device)}" data-k="short">${T("Start short self-test (2 min)")}</button><button type="button" class="btn ghost small" data-test="${esc(d.device)}" data-k="long">${T("Start long self-test")}</button></div>
        </div>`).join("");
    } catch (e) { $(".dh-list").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  // ---- history: small line charts from the samples the server keeps ----
  let hist = null;
  function chart(samples, key, label, fmt) {
    const pts = samples.filter(s => s[key] != null).map(s => [s.t, s[key]]);
    if (pts.length < 2) return "";
    const W = 320, H = 110, P = 6, t0 = pts[0][0], t1 = pts[pts.length - 1][0], vs = pts.map(p => p[1]);
    let lo = Math.min(...vs), hi = Math.max(...vs); if (hi === lo) { hi += 1; lo = Math.max(0, lo - 1); }
    const X = t => P + (t - t0) / ((t1 - t0) || 1) * (W - P * 2), Y = v => H - 18 - (v - lo) / (hi - lo) * (H - 30);
    const path = pts.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join("");
    const last = pts[pts.length - 1][1], first = pts[0][1];
    return `<figure class="dh-chart" data-pts='${JSON.stringify(pts)}' data-lo="${lo}" data-hi="${hi}" data-fmt="${key}"><figcaption><span>${T(label)}</span><b>${fmt(last)}</b>${last !== first ? `<i class="x-faint">${last > first ? "▲" : "▼"} ${T("since {d}", { d: new Date(t0 * 1000).toLocaleDateString(window.LWX.lang) })}</i>` : ""}</figcaption>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="${P}" x2="${W - P}" y1="${H - 18}" y2="${H - 18}" class="dh-ax"/><path d="${path}" class="dh-line"/><line class="dh-cross" x1="0" x2="0" y1="4" y2="${H - 18}" hidden/><circle class="dh-dot" r="4" hidden/></svg>
      <div class="dh-tip" hidden></div><div class="dh-range x-faint"><span>${new Date(t0 * 1000).toLocaleDateString(window.LWX.lang)}</span><span>${fmt(lo)} – ${fmt(hi)}</span><span>${new Date(t1 * 1000).toLocaleDateString(window.LWX.lang)}</span></div></figure>`;
  }
  const FMT = { temperature: v => Math.round(v) + " °C", reallocated: v => num(v), pending: v => num(v), media_errors: v => num(v), crc_errors: v => num(v), life_left: v => Math.round(v) + " %", written: v => size(v), hours: v => num(v) + " h" };
  async function showHist(det) {
    const box = det.querySelector(".dh-charts");
    try {
      hist = hist || (await get("/api/x/disk-health/history")).drives;
      const h = hist[det.dataset.key];
      const s = h ? h.samples : [];
      const html = [["temperature", "Temperature"], ["reallocated", "Bad sectors"], ["pending", "Pending sectors"], ["media_errors", "Media errors"], ["crc_errors", "Cable errors (CRC)"], ["life_left", "Life left"], ["written", "Data written"]]
        .map(([k, l]) => chart(s, k, l, FMT[k])).join("");
      box.innerHTML = html || `<p class="x-faint">${T("Not enough data yet. LocalWOW reads the drives every 6 hours; the graphs fill up over the next days.")}</p>`;
    } catch (e) { box.innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  root.addEventListener("toggle", e => { if (e.target.matches(".dh-hist") && e.target.open) showHist(e.target); }, true);
  root.addEventListener("pointermove", e => {
    const f = e.target.closest(".dh-chart"); if (!f) return;
    const svg = f.querySelector("svg"), r = svg.getBoundingClientRect(), pts = JSON.parse(f.dataset.pts), lo = +f.dataset.lo, hi = +f.dataset.hi;
    const W = 320, H = 110, P = 6, t0 = pts[0][0], t1 = pts[pts.length - 1][0], u = (e.clientX - r.left) / r.width * W;
    const t = t0 + (u - P) / (W - P * 2) * (t1 - t0); let best = pts[0];
    for (const p of pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
    const x = P + (best[0] - t0) / ((t1 - t0) || 1) * (W - P * 2), y = H - 18 - (best[1] - lo) / (hi - lo) * (H - 30);
    const cr = f.querySelector(".dh-cross"), dot = f.querySelector(".dh-dot"), tip = f.querySelector(".dh-tip");
    cr.hidden = dot.hidden = tip.hidden = false; cr.setAttribute("x1", x); cr.setAttribute("x2", x); dot.setAttribute("cx", x); dot.setAttribute("cy", y);
    tip.textContent = `${new Date(best[0] * 1000).toLocaleString(window.LWX.lang, { dateStyle: "medium", timeStyle: "short" })} · ${FMT[f.dataset.fmt](best[1])}`;
    tip.style.left = Math.min(r.width - 150, Math.max(0, x / W * r.width - 70)) + "px";
  });
  root.addEventListener("pointerout", e => { const f = e.target.closest(".dh-chart"); if (f && !f.contains(e.relatedTarget)) f.querySelectorAll(".dh-cross,.dh-dot,.dh-tip").forEach(x => { x.hidden = true; }); });
  root.addEventListener("click", async e => {
    const b = e.target.closest("[data-test]");
    if (b) { try { await post("/api/x/disk-health/test", { device: b.dataset.test, kind: b.dataset.k }); window.Color.toast(T("The self-test runs in the drive. Refresh later to see the result.")); } catch (err) { window.Color.toast(err.message); } }
    if (e.target.closest(".dh-reload")) { hist = null; load(); }
  });
  load();
})();
