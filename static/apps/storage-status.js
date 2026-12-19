// ZFS & RAID status: pools, devices with errors, datasets, mdadm arrays and Btrfs.
(() => {
  const { T, esc, get, post, size, num } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="x-row"><button type="button" class="btn ghost small st-reload">↻ ${T("Refresh")}</button><span class="x-faint st-note"></span></div><div class="st-out x-stack"><div class="x-empty">${T("Loading…")}</div></div></div>`;
  const $ = s => root.querySelector(s);
  const badge = s => { const ok = /^(ONLINE|active)$/i.test(s), bad = /(FAULTED|UNAVAIL|REMOVED|DEGRADED|SUSPENDED|OFFLINE|failed)/i.test(s); return `<span class="x-badge ${ok ? "ok" : bad ? "bad" : "warn"}">${esc(s)}</span>`; };
  async function load() {
    try {
      const d = await get("/api/x/storage-status/"), out = [];
      $(".st-note").textContent = "";
      for (const p of d.zfs?.pools || []) {
        const cap = p.size ? p.alloc / p.size * 100 : 0, errs = p.devices.filter(x => +x.read || +x.write || +x.cksum);
        out.push(`<div class="card-panel x-stack"><div class="x-row"><b class="cm-title" style="flex:1">ZFS · ${esc(p.name)}</b>${badge(p.health)}${d.can_change ? `<button type="button" class="btn ghost small" data-scrub="${esc(p.name)}">${T("Start scrub")}</button>` : ""}</div>
          <div class="x-row" style="flex-wrap:nowrap"><div class="x-bar ${cap > 90 ? "bad" : cap > 80 ? "warn" : ""}" style="flex:1"><i style="width:${cap.toFixed(1)}%"></i></div><span>${size(p.alloc)} / ${size(p.size)} · ${T("{x} free", { x: size(p.free) })} · ${T("fragmentation {f}", { f: esc(p.frag) })}</span></div>
          ${p.status ? `<div class="x-note warn">${esc(p.status)}${p.action ? `<br><span class="x-faint">${esc(p.action)}</span>` : ""}</div>` : ""}
          <div class="x-faint">${T("Last scrub")}: ${esc(p.scan || "–")} · ${T("Errors")}: ${esc(p.errors || "–")}</div>
          <table class="x-table"><tr><th>${T("Device")}</th><th>${T("State")}</th><th class="num">${T("Read")}</th><th class="num">${T("Write")}</th><th class="num">${T("Checksum")}</th><th></th></tr>
          ${p.devices.map(x => `<tr${errs.includes(x) ? ` class="st-err"` : ""}><td style="padding-left:${8 + x.depth * 18}px" class="x-mono">${esc(x.name)}</td><td>${badge(x.state)}</td><td class="num">${esc(x.read)}</td><td class="num">${esc(x.write)}</td><td class="num">${esc(x.cksum)}</td><td class="x-faint">${esc(x.note)}</td></tr>`).join("")}</table></div>`);
      }
      if (d.zfs?.datasets?.length) out.push(`<div class="card-panel"><h4>${T("Datasets")}</h4><div class="x-scroll"><table class="x-table"><tr><th>${T("Name")}</th><th class="num">${T("Used")}</th><th class="num">${T("Free")}</th><th class="num">${T("Compression")}</th><th class="num">${T("Snapshots")}</th><th>${T("Mounted at")}</th></tr>
        ${d.zfs.datasets.map(x => `<tr><td class="x-mono">${esc(x.name)}</td><td class="num">${size(x.used)}</td><td class="num">${size(x.avail)}</td><td class="num">${esc(x.ratio)}</td><td class="num">${num(x.snapshots)}</td><td class="x-faint">${esc(x.mount)}</td></tr>`).join("")}</table></div></div>`);
      if (d.zfs?.error) out.push(`<p class="sn-err">${esc(d.zfs.error)}</p>`);
      for (const a of d.md || []) out.push(`<div class="card-panel x-stack"><div class="x-row"><b class="cm-title" style="flex:1">RAID · ${esc(a.name)} <span class="x-faint">${esc(a.level)}</span></b>${a.degraded ? `<span class="x-badge bad">${T("degraded")}</span>` : `<span class="x-badge ok">${T("healthy")}</span>`}</div>
        <div class="st-disks">${a.disks.map(x => `<span class="x-badge ${x.failed ? "bad" : x.spare ? "" : "ok"}">${esc(x.name)}${x.failed ? " · " + T("failed") : x.spare ? " · " + T("spare") : ""}</span>`).join(" ")}</div>
        <div class="x-faint">${a.expected ? T("{w} of {e} disks working", { w: a.working, e: a.expected }) + ` [${esc(a.state)}]` : ""}${a.size_blocks ? " · " + size(a.size_blocks * 1024) : ""}</div>
        ${a.progress ? `<div class="x-note warn">${esc(a.progress)}</div>` : ""}</div>`);
      for (const b of d.btrfs) out.push(`<div class="card-panel x-stack"><div class="x-row"><b class="cm-title" style="flex:1">Btrfs · ${esc(b.mount)}</b>${Object.keys(b.errors).length ? `<span class="x-badge bad">${T("errors")}</span>` : `<span class="x-badge ok">${T("no errors")}</span>`}</div>
        <div class="x-faint">${esc(b.device)} · ${T("{x} free of {s}", { x: size(b.free), s: size(b.size) })}</div>${Object.entries(b.errors).map(([k, v]) => `<div class="x-bad">${esc(k)}: ${v}</div>`).join("")}${b.error ? `<p class="sn-err">${esc(b.error)}</p>` : ""}</div>`);
      $(".st-out").innerHTML = out.join("") || `<div class="card-panel x-empty">${T("No ZFS pools, mdadm RAID arrays or Btrfs file systems found on this server.")}</div>`;
    } catch (e) { $(".st-out").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  root.addEventListener("click", async e => {
    if (e.target.closest(".st-reload")) load();
    const s = e.target.closest("[data-scrub]");
    if (s && confirm(T("Start a scrub of {p}? It reads all data and can take hours, the pool stays usable.", { p: s.dataset.scrub }))) {
      try { await post("/api/x/storage-status/scrub", { pool: s.dataset.scrub }); window.Color.toast(T("Scrub started.")); load(); } catch (err) { window.Color.toast(err.message); }
    }
  });
  load();
})();
