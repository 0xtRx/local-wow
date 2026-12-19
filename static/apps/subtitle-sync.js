// Subtitle Sync & Shift: shift, stretch (two sync points) or change the frame rate of SRT/VTT subtitles.
(() => {
  const { T, esc, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack"><div class="ss-dz"></div>
      <div class="x-tabs"><button type="button" class="tab-btn active" data-m="shift">${T("Shift")}</button><button type="button" class="tab-btn" data-m="points">${T("Two sync points")}</button><button type="button" class="tab-btn" data-m="fps">${T("Frame rate")}</button></div>
      <div class="ss-m" data-for="shift"><div class="x-fields"><label>${T("Move by (seconds, negative = earlier)")}<input type="number" step="0.1" class="ss-off" value="0"></label>
        <label>${T("Only from subtitle no.")}<input type="number" class="ss-from" value="1" min="1"></label></div>
        <div class="ik-chips">${[-5, -1, -0.5, -0.1, 0.1, 0.5, 1, 5].map(v => `<button type="button" class="tab-btn" data-add="${v}">${v > 0 ? "+" : ""}${v} s</button>`).join("")}</div></div>
      <div class="ss-m" data-for="points" hidden><p class="hint-line">${T("Pick an early and a late subtitle and type when they really appear in the video. Everything in between is stretched to fit.")}</p>
        <div class="x-fields"><label>${T("Subtitle no.")}<input type="number" class="ss-a" value="1" min="1"></label><label>${T("Should appear at")}<input type="text" class="ss-at x-mono" placeholder="00:00:12,500"></label>
        <label>${T("Subtitle no.")}<input type="number" class="ss-b" value="2" min="1"></label><label>${T("Should appear at")}<input type="text" class="ss-bt x-mono" placeholder="01:32:05,000"></label></div></div>
      <div class="ss-m" data-for="fps" hidden><div class="x-fields"><label>${T("From")}<select class="ss-f1">${["23.976", "24", "25", "29.97", "30"].map(f => `<option ${f === "25" ? "selected" : ""}>${f}</option>`).join("")}</select></label>
        <label>${T("To")}<select class="ss-f2">${["23.976", "24", "25", "29.97", "30"].map(f => `<option ${f === "23.976" ? "selected" : ""}>${f}</option>`).join("")}</select></label></div></div>
      <div class="x-row"><label class="x-lbl">${T("Save as")}</label><select class="ss-out"><option value="same">${T("Same format")}</option><option value="srt">SRT</option><option value="vtt">VTT</option></select>
        <button type="button" class="btn primary ss-dl" disabled>${T("Download")}</button></div><p class="sn-err ss-err"></p></div>
    <div class="card-panel x-stack"><h3>${T("Preview")}</h3><div class="x-scroll ss-prev" style="max-height:70vh"><p class="hint-line">${T("Drop an SRT or VTT file.")}</p></div></div></div>`;
  const $ = s => root.querySelector(s);
  let cues = [], name = "subtitles", fmt = "srt", mode = "shift";
  const toMs = s => { const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/.exec(s.trim()); if (!m) return NaN; return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4].padEnd(3, "0"); };
  const fromMs = (ms, sep) => { ms = Math.max(0, Math.round(ms)); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}${sep}${String(ms % 1000).padStart(3, "0")}`; };
  function parse(text) {
    text = text.replace(/\r/g, "").replace(/^\uFEFF/, "");
    fmt = /^WEBVTT/.test(text) ? "vtt" : "srt";
    return text.split(/\n{2,}/).map(b => {
      const lines = b.split("\n"), i = lines.findIndex(l => l.includes("-->"));
      if (i < 0) return null;
      const [a, rest] = lines[i].split("-->"), [bb, ...settings] = rest.trim().split(/\s+/);
      return { start: toMs(a), end: toMs(bb), settings: settings.join(" "), text: lines.slice(i + 1).join("\n") };
    }).filter(c => c && !isNaN(c.start));
  }
  function apply() {
    if (mode === "shift") { const off = (+$(".ss-off").value || 0) * 1000, from = (+$(".ss-from").value || 1) - 1; return cues.map((c, i) => i >= from ? { ...c, start: c.start + off, end: c.end + off } : c); }
    if (mode === "fps") { const r = +$(".ss-f1").value / +$(".ss-f2").value; return cues.map(c => ({ ...c, start: c.start * r, end: c.end * r })); }
    const a = cues[+$(".ss-a").value - 1], b = cues[+$(".ss-b").value - 1], at = toMs($(".ss-at").value), bt = toMs($(".ss-bt").value);
    if (!a || !b || isNaN(at) || isNaN(bt) || a === b) return null;
    const k = (bt - at) / (b.start - a.start), map = t => at + (t - a.start) * k;
    return cues.map(c => ({ ...c, start: map(c.start), end: map(c.end) }));
  }
  function out(list, f) {
    if (f === "vtt") return "WEBVTT\n\n" + list.map(c => `${fromMs(c.start, ".")} --> ${fromMs(c.end, ".")}${c.settings ? " " + c.settings : ""}\n${c.text}`).join("\n\n") + "\n";
    return list.map((c, i) => `${i + 1}\n${fromMs(c.start, ",")} --> ${fromMs(c.end, ",")}\n${c.text}`).join("\n\n") + "\n";
  }
  function preview() {
    if (!cues.length) return;
    const res = apply();
    $(".ss-err").textContent = res ? "" : T("Enter both subtitle numbers and their times (e.g. 00:01:02,500).");
    const list = res || cues;
    $(".ss-prev").innerHTML = `<table class="x-table">${list.slice(0, 400).map((c, i) => `<tr><td class="x-faint">${i + 1}</td><td class="x-mono" style="white-space:nowrap">${fromMs(c.start, ",")}${res && c.start !== cues[i].start ? `<div class="x-faint">${T("was")} ${fromMs(cues[i].start, ",")}</div>` : ""}</td><td>${esc(c.text).replace(/\n/g, "<br>")}</td></tr>`).join("")}</table>`;
  }
  window.ImgKit.dropzone($(".ss-dz"), { accept: ".srt,.vtt", title: T("Drop an SRT or VTT file"), button: T("Choose file"), compact: true, onFiles: async f => {
    name = f[0].name.replace(/\.[^.]+$/, ""); cues = parse(await f[0].text());
    if (!cues.length) { $(".ss-err").textContent = T("No subtitles found in this file."); return; }
    $(".ss-b").value = cues.length; $(".ss-at").value = fromMs(cues[0].start, ","); $(".ss-bt").value = fromMs(cues[cues.length - 1].start, ",");
    $(".ss-dl").disabled = false; preview();
  } });
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => {
    mode = b.dataset.m; root.querySelectorAll("[data-m]").forEach(x => x.classList.toggle("active", x === b));
    root.querySelectorAll(".ss-m").forEach(x => { x.hidden = x.dataset.for !== mode; }); preview();
  }));
  root.querySelectorAll("[data-add]").forEach(b => b.addEventListener("click", () => { $(".ss-off").value = ((+$(".ss-off").value || 0) + +b.dataset.add).toFixed(1); preview(); }));
  root.addEventListener("input", e => { if (e.target.closest(".ss-m")) preview(); });
  root.addEventListener("change", e => { if (e.target.closest(".ss-m")) preview(); });
  $(".ss-dl").addEventListener("click", () => {
    const res = apply(); if (!res) return;
    const f = $(".ss-out").value === "same" ? fmt : $(".ss-out").value;
    save(`${name} (synced).${f}`, new Blob([out(res, f)], { type: "text/plain;charset=utf-8" }));
  });
})();
