// Docker Overview: containers, images, start/stop/restart and logs over the Docker socket.
(() => {
  const { T, esc, size, get, post, ago } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack"><div class="x-row"><div class="x-stats dk-stats" style="flex:1"></div></div>
      <div class="x-row"><input type="search" class="dk-q" placeholder="${T("Filter by name, image or project")}">
        <label class="check"><input type="checkbox" class="dk-stats-on"> ${T("CPU and memory")}</label>
        <label class="check"><input type="checkbox" class="dk-auto" checked> ${T("Refresh every 10 s")}</label>
        <button type="button" class="btn ghost small dk-reload">${T("Refresh")}</button></div>
      <p class="sn-err dk-err"></p></div>
    <div class="card-panel"><h3>${T("Containers")}</h3><div class="x-scroll dk-cons"><p class="hint-line">${T("Loading…")}</p></div></div>
    <div class="card-panel dk-logs" hidden><div class="x-row"><h3 style="flex:1;margin:0" class="dk-logs-title"></h3>
      <select class="dk-tail"><option value="200">200</option><option value="1000">1000</option><option value="5000">5000</option></select>
      <button type="button" class="btn ghost small dk-logs-reload">${T("Refresh")}</button><button type="button" class="btn ghost small dk-logs-close">${T("Close")}</button></div>
      <pre class="x-term dk-term"></pre></div>
    <div class="card-panel"><h3>${T("Images")}</h3><div class="x-scroll dk-imgs"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let data = null, logId = null;
  const stateBadge = c => c.state === "running" ? `<span class="x-badge ${c.health === "unhealthy" ? "bad" : "ok"}"><span class="x-dot ${c.health === "unhealthy" ? "bad" : "ok"}"></span>${c.health ? T(c.health) : T("running")}</span>`
    : c.state === "restarting" ? `<span class="x-badge warn">${T("restarting")}</span>` : c.state === "paused" ? `<span class="x-badge warn">${T("paused")}</span>`
    : `<span class="x-badge">${T("stopped")}</span>`;
  function render() {
    if (!data) return;
    const i = data.info;
    $(".dk-stats").innerHTML = [[i.running, T("running")], [i.stopped, T("stopped")], [i.images, T("Images")], [i.cpus, T("CPU cores")], [size(i.memory), T("Memory")], ["v" + (i.version || "?"), i.name || "Docker"]]
      .map(([b, s]) => `<div class="x-stat"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
    const q = $(".dk-q").value.toLowerCase();
    const cons = data.containers.filter(c => !q || (c.name + c.image + c.project).toLowerCase().includes(q))
      .sort((a, b) => (a.project || "~").localeCompare(b.project || "~") || a.name.localeCompare(b.name));
    $(".dk-cons").innerHTML = cons.length ? `<table class="x-table"><tr><th>${T("Name")}</th><th>${T("State")}</th><th>${T("Image")}</th><th>${T("Ports")}</th>
      ${$(".dk-stats-on").checked ? `<th class="num">CPU</th><th class="num">${T("Memory")}</th>` : ""}<th>${T("Status")}</th><th></th></tr>
      ${cons.map(c => `<tr class="${c.state === "running" ? "" : "dim"}"><td><b>${esc(c.name)}</b>${c.project ? `<div class="x-faint">${esc(c.project)}</div>` : ""}</td>
        <td>${stateBadge(c)}</td><td class="x-mono">${esc(c.image)}</td><td class="x-mono">${c.ports.map(esc).join("<br>")}</td>
        ${$(".dk-stats-on").checked ? `<td class="num">${c.cpu != null ? c.cpu + " %" : ""}</td><td class="num">${c.mem != null ? size(c.mem) : ""}</td>` : ""}
        <td class="x-faint">${esc(c.status)}</td>
        <td><div class="x-actions">${data.control ? (c.state === "running"
          ? `<button class="x-icon-btn" data-a="restart" data-id="${c.id}">${T("Restart")}</button><button class="x-icon-btn danger" data-a="stop" data-id="${c.id}">${T("Stop")}</button>`
          : `<button class="x-icon-btn" data-a="start" data-id="${c.id}">${T("Start")}</button>`) : ""}
          <button class="x-icon-btn" data-log="${c.id}" data-name="${esc(c.name)}">${T("Logs")}</button></div></td></tr>`).join("")}</table>`
      : `<p class="x-empty">${T("No containers.")}</p>`;
    $(".dk-imgs").innerHTML = `<table class="x-table"><tr><th>${T("Image")}</th><th class="num">${T("Size")}</th><th>${T("Created")}</th><th>ID</th></tr>
      ${data.images.map(im => `<tr class="${im.tags.length ? "" : "dim"}"><td class="x-mono">${im.tags.map(esc).join("<br>") || `&lt;${T("untagged")}&gt;`}</td><td class="num">${size(im.size)}</td><td>${ago(im.created)}</td><td class="x-mono x-faint">${im.id}</td></tr>`).join("")}</table>`;
  }
  async function load() {
    try {
      data = await get("/api/x/docker-manager/overview" + ($(".dk-stats-on").checked ? "?stats=1" : ""));
      $(".dk-err").textContent = "";
      render();
    } catch (e) { $(".dk-err").textContent = e.message; $(".dk-cons").innerHTML = ""; }
  }
  async function logs() {
    if (!logId) return;
    try {
      const j = await get(`/api/x/docker-manager/container/${logId}/logs?tail=${$(".dk-tail").value}`);
      const term = $(".dk-term");
      term.textContent = j.text || T("No log output.");
      term.scrollTop = term.scrollHeight;
    } catch (e) { $(".dk-term").textContent = e.message; }
  }
  root.addEventListener("click", async e => {
    const b = e.target.closest("[data-a]");
    if (b) {
      b.disabled = true; b.textContent = "…";
      try { await post(`/api/x/docker-manager/container/${b.dataset.id}/${b.dataset.a}`, {}); window.Color.toast(T("Done.")); }
      catch (err) { window.Color.toast(err.message); }
      load();
    }
    const l = e.target.closest("[data-log]");
    if (l) { logId = l.dataset.log; $(".dk-logs").hidden = false; $(".dk-logs-title").textContent = T("Logs") + ": " + l.dataset.name; logs(); $(".dk-logs").scrollIntoView({ behavior: "smooth" }); }
  });
  $(".dk-logs-close").addEventListener("click", () => { $(".dk-logs").hidden = true; logId = null; });
  $(".dk-logs-reload").addEventListener("click", logs);
  $(".dk-tail").addEventListener("change", logs);
  $(".dk-q").addEventListener("input", render);
  $(".dk-reload").addEventListener("click", load);
  $(".dk-stats-on").addEventListener("change", load);
  setInterval(() => { if ($(".dk-auto").checked && !document.hidden) load(); }, 10000);
  load();
})();
