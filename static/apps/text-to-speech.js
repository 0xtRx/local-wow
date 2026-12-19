// Text to speech with Piper voices that run on the server's CPU.
(() => {
  const { T, esc, get, post, poll } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="card-panel x-stack">
    <textarea class="ts-text" rows="10" placeholder="${T("Type or paste the text to read aloud…")}"></textarea>
    <div class="x-row"><span class="x-faint ts-count"></span><span style="flex:1"></span><button type="button" class="btn ghost small ts-file">${T("Load a text file")}</button><input type="file" class="ts-in" accept=".txt,.md,text/plain" hidden></div>
    <div class="x-fields"><label>${T("Voice")}<select class="ts-voice"></select></label>
      <label>${T("Speed")} <span class="ts-sv">1.0×</span><input type="range" class="ts-speed" min="0.5" max="2" step="0.1" value="1"></label>
      <label>${T("Format")}<select class="ts-fmt"><option value="mp3">MP3</option><option value="wav">WAV</option></select></label></div>
    <div class="x-row"><button type="button" class="btn primary ts-go">▶ ${T("Create speech")}</button><span class="x-faint ts-note"></span></div>
    <div class="ts-out"></div></div>`;
  const $ = s => root.querySelector(s);
  const count = () => { $(".ts-count").textContent = T("{n} characters", { n: $(".ts-text").value.length.toLocaleString() }); };
  $(".ts-text").addEventListener("input", count); count();
  $(".ts-speed").addEventListener("input", e => { $(".ts-sv").textContent = (+e.target.value).toFixed(1) + "×"; });
  $(".ts-file").addEventListener("click", () => $(".ts-in").click());
  $(".ts-in").addEventListener("change", async e => { const f = e.target.files[0]; if (f) { $(".ts-text").value = await f.text(); count(); } });
  get("/api/x/text-to-speech/voices").then(j => {
    const de = (window.LWX.lang || "").startsWith("de");
    const vs = [...j.voices].sort((a, b) => (b.id.startsWith(de ? "de" : "en") - a.id.startsWith(de ? "de" : "en")));
    $(".ts-voice").innerHTML = vs.map(v => `<option value="${esc(v.id)}">${esc(T(v.label))}${v.ready ? "" : " ⤓"}</option>`).join("");
    if (vs.some(v => !v.ready)) $(".ts-note").textContent = T("⤓ = downloaded on first use (about 60 MB).");
  }).catch(e => { $(".ts-out").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; });
  $(".ts-go").addEventListener("click", async () => {
    const btn = $(".ts-go"), out = $(".ts-out");
    btn.disabled = true;
    out.innerHTML = `<div class="x-progress"><div class="x-bar"><i style="width:0%"></i></div><div class="x-faint"></div></div>`;
    try {
      const { job } = await post("/api/x/text-to-speech/speak", { text: $(".ts-text").value, voice: $(".ts-voice").value, speed: $(".ts-speed").value, format: $(".ts-fmt").value });
      const r = await poll(`/api/x/text-to-speech/job/${job}`, j => {
        out.querySelector(".x-bar i").style.width = Math.round((j.progress || 0) * 100) + "%";
        out.querySelector(".x-faint").textContent = j.note ? T(j.note) : (j.progress ? Math.round(j.progress * 100) + " %" : T("Working…"));
      });
      out.innerHTML = `<audio controls autoplay src="${r.url}" style="width:100%"></audio><div class="x-row"><a class="btn primary" href="${r.url}?dl=1">⤓ ${T("Download {f}", { f: r.format.toUpperCase() })}</a></div>`;
      get("/api/x/text-to-speech/voices").then(j => j.voices.forEach(v => { const o = root.querySelector(`.ts-voice option[value="${v.id}"]`); if (o && v.ready) o.textContent = T(v.label); })).catch(() => {});
    } catch (e) { out.innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
    btn.disabled = false;
  });
})();
