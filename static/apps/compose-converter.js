// Docker Compose ⇄ docker run, converted on the server (YAML parsing and shell quoting).
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const EX = {
    compose2run: `services:\n  web:\n    image: nginx:alpine\n    container_name: web\n    restart: unless-stopped\n    ports:\n      - "8080:80"\n    volumes:\n      - ./html:/usr/share/nginx/html:ro\n    environment:\n      TZ: Europe/Berlin\n`,
    run2compose: `docker run -d --name localwow --restart unless-stopped -p 5000:5000 -v localwow-data:/data -e TZ=Europe/Berlin localwow:latest`,
  };
  root.innerHTML = `
    <div class="card-panel cf-bar"><div class="ik-chips"><button type="button" class="tab-btn active" data-d="compose2run">docker-compose.yml → docker run</button><button type="button" class="tab-btn" data-d="run2compose">docker run → docker-compose.yml</button></div>
      <span class="md-sp"></span><button type="button" class="btn small ghost cc2-ex">${T("Example")}</button><button type="button" class="btn small ghost cc2-swap">⇄ ${T("Swap")}</button></div>
    <div class="fd-grid">
      <div class="card-panel"><h3 class="cc2-l1"></h3><textarea class="tx-area cc2-in" spellcheck="false"></textarea></div>
      <div class="card-panel"><h3 class="cc2-l2"></h3><textarea class="tx-area cc2-out" spellcheck="false" readonly></textarea><p class="sn-err cc2-err"></p>
        <div class="ik-chips"><button type="button" class="btn small ghost cc2-copy">${T("Copy")}</button><button type="button" class="btn small ghost cc2-dl">${T("Download")}</button></div></div>
    </div>`;
  const $ = s => root.querySelector(s);
  let dir = "compose2run", t;
  function labels() {
    root.querySelectorAll("[data-d]").forEach(b => b.classList.toggle("active", b.dataset.d === dir));
    $(".cc2-l1").textContent = dir === "compose2run" ? "docker-compose.yml" : "docker run"; $(".cc2-l2").textContent = dir === "compose2run" ? "docker run" : "docker-compose.yml";
    $(".cc2-in").placeholder = EX[dir];
  }
  async function run() {
    $(".cc2-err").textContent = ""; const text = $(".cc2-in").value;
    if (!text.trim()) { $(".cc2-out").value = ""; return; }
    const fd = new FormData(); fd.append("text", text); fd.append("direction", dir);
    const j = await (await fetch("/api/util/compose", { method: "POST", body: fd })).json();
    if (j.error) { $(".cc2-err").textContent = j.error; return; }
    $(".cc2-out").value = j.result;
  }
  root.querySelectorAll("[data-d]").forEach(b => b.addEventListener("click", () => { dir = b.dataset.d; labels(); run(); }));
  $(".cc2-in").addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, 400); });
  $(".cc2-ex").addEventListener("click", () => { $(".cc2-in").value = EX[dir]; run(); });
  $(".cc2-swap").addEventListener("click", () => { const o = $(".cc2-out").value; dir = dir === "compose2run" ? "run2compose" : "compose2run"; labels(); if (o) $(".cc2-in").value = o; run(); });
  $(".cc2-copy").addEventListener("click", () => window.Color.copy($(".cc2-out").value));
  $(".cc2-dl").addEventListener("click", () => dir === "compose2run" ? window.Color.download("run.sh", "#!/bin/sh\n" + $(".cc2-out").value + "\n", "text/x-shellscript") : window.Color.download("docker-compose.yml", $(".cc2-out").value, "text/yaml"));
  labels();
})();
