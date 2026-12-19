// Audio & Video to Text: faster-whisper on the server as a background job; the transcript appears while it runs.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const MODELS = [["small", T("Balanced (small, recommended)")], ["base", T("Fast (base)")], ["tiny", T("Fastest (tiny, rough)")], ["medium", T("Accurate (medium, slow)")], ["large-v3-turbo", T("Most accurate (large turbo, very slow on CPU)")]];
  const LANGS = { auto: T("Detect automatically"), de: "Deutsch", en: "English", fr: "Français", es: "Español", it: "Italiano", nl: "Nederlands", pt: "Português", pl: "Polski", tr: "Türkçe", ru: "Русский", uk: "Українська", cs: "Čeština", sv: "Svenska", da: "Dansk", no: "Norsk", fi: "Suomi", el: "Ελληνικά", hu: "Magyar", ro: "Română", ja: "日本語", zh: "中文", ko: "한국어", ar: "العربية" };
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <div class="tr-drop"></div>
        <div class="ik-fields">
          <div class="opt"><label>${T("Model")}</label><select class="tr-model">${MODELS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>
          <div class="opt"><label>${T("Spoken language")}</label><select class="tr-lang">${Object.entries(LANGS).map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>
        </div>
        <label class="check"><input type="checkbox" class="tr-translate"> ${T("Translate into English")}</label>
        <p class="hint-line">${T("Runs on the server's CPU. The model is downloaded once on first use. Audio and video files both work.")}</p>
      </div>
      <div class="card-panel tr-side">
        <div class="tr-file hint-line">${T("Drop a recording to start.")}</div>
        <div class="st-bar tr-bar"><i></i></div>
        <div class="tr-info hint-line"></div>
        <div class="ik-chips"><button type="button" class="btn ghost tr-cancel" hidden>${T("Cancel")}</button></div>
        <div class="ik-chips tr-dls"><button type="button" class="btn primary" data-f="txt" disabled>${T("Download .txt")}</button><button type="button" class="btn ghost" data-f="srt" disabled>SRT</button>
          <button type="button" class="btn ghost" data-f="vtt" disabled>VTT</button><button type="button" class="btn ghost tr-copy" disabled>${T("Copy text")}</button></div>
        <label class="check"><input type="checkbox" class="tr-ts" checked> ${T("Show timestamps")}</label>
      </div>
    </div>
    <div class="card-panel tr-out" hidden><div class="tr-segs"></div></div>`;
  const $ = s => root.querySelector(s);
  let job = null, segs = [], name = "transcript", timer = null;
  const ts = (t, sep = ".") => { const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = Math.floor(t % 60), ms = Math.round((t % 1) * 1000); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}${sep}${String(ms).padStart(3, "0")}`; };
  const short = t => { const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = Math.floor(t % 60); return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); };
  const dur = s => s >= 3600 ? T("{h} h {m} min", { h: Math.floor(s / 3600), m: Math.round(s % 3600 / 60) }) : s >= 60 ? T("{m} min", { m: Math.round(s / 60) }) : T("{s} s", { s: Math.max(1, Math.round(s)) });
  const plain = () => segs.map(s => s.text).join(" ").replace(/\s+/g, " ").replace(/([.!?…])\s+/g, "$1\n").trim();
  const FORMATS = {
    txt: () => plain(),
    srt: () => segs.map((s, i) => `${i + 1}\n${ts(s.start, ",")} --> ${ts(s.end, ",")}\n${s.text}\n`).join("\n"),
    vtt: () => "WEBVTT\n\n" + segs.map(s => `${ts(s.start)} --> ${ts(s.end)}\n${s.text}\n`).join("\n"),
  };
  function drawSegs(fresh) {
    const box = $(".tr-segs"), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    for (const s of fresh) box.insertAdjacentHTML("beforeend", `<p><time>${short(s.start)}</time>${K.esc(s.text)}</p>`);
    if (atBottom) box.scrollTop = box.scrollHeight;
    $(".tr-out").hidden = !segs.length;
  }
  function setDone(on) { root.querySelectorAll("[data-f], .tr-copy").forEach(b => b.disabled = !on); }
  async function poll() {
    if (!job) return;
    let j;
    try { j = await (await fetch(`/api/ai/job/${job}?since=${segs.length}`)).json(); } catch (_) { timer = setTimeout(poll, 3000); return; }
    if (j.error && !j.status) { $(".tr-info").innerHTML = `<span class="sn-err">${K.esc(j.error)}</span>`; job = null; $(".tr-cancel").hidden = true; return; }
    segs.push(...j.segments); drawSegs(j.segments);
    $(".tr-bar i").style.width = (j.progress * 100).toFixed(1) + "%";
    const st = { queued: j.queue ? T("Waiting: {n} other file(s) first…", { n: j.queue }) : T("Starting…"), loading: T("Loading the model (the first time it is downloaded)…"),
      running: T("Transcribing… {p}%", { p: Math.round(j.progress * 100) }) + (j.eta != null && j.eta > 5 ? " · " + T("about {t} left", { t: dur(j.eta) }) : ""),
      done: T("Done."), cancelled: T("Cancelled."), error: "" }[j.status];
    $(".tr-info").innerHTML = j.status === "error" ? `<span class="sn-err">${K.esc(j.error)}</span>` : K.esc(st) + (j.language ? ` · ${T("Language")}: ${K.esc(LANGS[j.language] || j.language)}` : "") + (j.duration ? ` · ${dur(j.duration)}` : "");
    if (["done", "error", "cancelled"].includes(j.status)) { job = null; $(".tr-cancel").hidden = true; setDone(segs.length > 0); return; }
    setDone(segs.length > 0);
    timer = setTimeout(poll, 1500);
  }
  K.dropzone($(".tr-drop"), { accept: "audio/*,video/*,.mp3,.m4a,.wav,.ogg,.opus,.flac,.aac,.mp4,.mkv,.mov,.webm,.avi", title: T("Drop an audio or video file"), button: T("Choose file"), compact: true, onFiles: async files => {
    const f = files[0]; if (!f) return;
    if (job) await fetch(`/api/ai/job/${job}/cancel`, { method: "POST" });
    clearTimeout(timer); segs = []; $(".tr-segs").innerHTML = ""; $(".tr-out").hidden = true; setDone(false);
    name = f.name.replace(/\.[^.]+$/, "");
    $(".tr-file").innerHTML = `<b>${K.esc(f.name)}</b> · ${(f.size / 1048576).toFixed(1)} MB`;
    const fd = new FormData(); fd.append("file", f); fd.append("model", $(".tr-model").value); fd.append("language", $(".tr-lang").value);
    if ($(".tr-translate").checked) fd.append("task", "translate");
    const x = new XMLHttpRequest();
    x.upload.onprogress = e => { $(".tr-bar i").style.width = (e.loaded / e.total * 100).toFixed(1) + "%"; $(".tr-info").textContent = T("Uploading… {p}%", { p: Math.round(e.loaded / e.total * 100) }); };
    x.onload = () => {
      let j = {}; try { j = JSON.parse(x.responseText); } catch (_) { }
      if (!j.job) { $(".tr-info").innerHTML = `<span class="sn-err">${K.esc(j.error || T("The server did not answer."))}</span>`; return; }
      job = j.job; $(".tr-cancel").hidden = false; $(".tr-bar i").style.width = "0%"; poll();
    };
    x.onerror = () => { $(".tr-info").innerHTML = `<span class="sn-err">${T("The server did not answer.")}</span>`; };
    x.open("POST", "/api/ai/transcribe"); x.send(fd);
  } });
  $(".tr-cancel").addEventListener("click", async () => { if (job) await fetch(`/api/ai/job/${job}/cancel`, { method: "POST" }); });
  root.querySelectorAll("[data-f]").forEach(b => b.addEventListener("click", () => window.Color.download(`${name}.${b.dataset.f}`, FORMATS[b.dataset.f](), b.dataset.f === "vtt" ? "text/vtt" : "text/plain")));
  $(".tr-copy").addEventListener("click", () => window.Color.copy(plain()));
  $(".tr-ts").addEventListener("change", e => $(".tr-out").classList.toggle("no-ts", !e.target.checked));
  const m = localStorage.getItem("lw-tr-model"); if (m) $(".tr-model").value = m;
  $(".tr-model").addEventListener("change", e => localStorage.setItem("lw-tr-model", e.target.value));
  if ((document.documentElement.lang || "").startsWith("de")) $(".tr-lang").value = "de";
})();
