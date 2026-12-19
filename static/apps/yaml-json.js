// YAML <-> JSON: converted by the local server (PyYAML safe loader).
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel yj-bar">
      <div class="ik-chips"><button type="button" class="tab-btn" data-d="yaml2json">YAML → JSON</button><button type="button" class="tab-btn" data-d="json2yaml">JSON → YAML</button></div>
      <select class="yj-indent"><option value="2">${T("2 spaces")}</option><option value="4">${T("4 spaces")}</option></select>
      <button type="button" class="btn small ghost yj-open">${T("Open file")}</button><input type="file" hidden accept=".yaml,.yml,.json,.txt" class="yj-file">
      <button type="button" class="btn small ghost yj-copy">${T("Copy result")}</button><button type="button" class="btn small primary yj-dl">${T("Download")}</button>
    </div>
    <p class="yj-err"></p>
    <div class="md-grid"><textarea class="md-in yj-in" spellcheck="false"></textarea><textarea class="md-in yj-out" readonly spellcheck="false"></textarea></div>`;
  const $ = s => root.querySelector(s);
  let dir = "yaml2json";
  $(".yj-in").value = "site: LocalWOW\nfeatures:\n  - pdf\n  - image\n  - video\noffline: true\nlimits:\n  upload_mb: 2048\n";
  let timer;
  async function run() {
    root.querySelectorAll("[data-d]").forEach(b => b.classList.toggle("active", b.dataset.d === dir));
    const fd = new FormData(); fd.append("text", $(".yj-in").value); fd.append("direction", dir); fd.append("indent", $(".yj-indent").value);
    const r = await fetch("/api/util/yaml", { method: "POST", body: fd });
    const d = await r.json();
    $(".yj-err").className = "yj-err" + (r.ok ? "" : " error-line");
    $(".yj-err").textContent = r.ok ? "" : d.error;
    if (r.ok) $(".yj-out").value = d.result;
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(run, 250); };
  root.querySelectorAll("[data-d]").forEach(b => b.addEventListener("click", () => {
    if (b.dataset.d !== dir && $(".yj-out").value && !$(".yj-err").textContent) $(".yj-in").value = $(".yj-out").value;
    dir = b.dataset.d; run();
  }));
  $(".yj-in").addEventListener("input", later);
  $(".yj-indent").addEventListener("change", run);
  $(".yj-open").addEventListener("click", () => $(".yj-file").click());
  $(".yj-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    $(".yj-in").value = await f.text(); dir = /\.json$/i.test(f.name) ? "json2yaml" : "yaml2json"; run(); e.target.value = "";
  });
  $(".yj-copy").addEventListener("click", e => window.Color.copy($(".yj-out").value, e.target));
  $(".yj-dl").addEventListener("click", () => window.Color.download(dir === "yaml2json" ? "data.json" : "data.yaml", $(".yj-out").value));
  run();
})();
