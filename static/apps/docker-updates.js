// Docker image updates: which containers run an image that has a newer version in its registry.
(() => {
  const { T, esc, get, post, ago } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack"><div class="x-row"><button type="button" class="btn primary du-check">↻ ${T("Check now")}</button>
      <label class="x-check"><input type="checkbox" class="du-auto"> ${T("Check automatically twice a day")}</label><span class="x-faint du-when"></span></div>
      <div class="x-stats du-stats"></div></div>
    <p class="sn-err du-err"></p><div class="du-list"></div>
    <div class="x-note">${T("After pulling, recreate the container so it uses the new image: in the folder of the compose file run")} <code>docker compose up -d</code>.
      ${T("Images that are pinned to a digest or built locally can't be checked.")}</div></div>`;
  const $ = s => root.querySelector(s);
  const LABEL = { update: ["warn", "Update available"], recreate: ["warn", "Pulled, recreate container"], current: ["ok", "Up to date"],
    error: ["bad", "Check failed"], local: ["", "Local image"], pinned: ["", "Pinned"] };
  let control = false;
  function show(j) {
    control = j.control;
    $(".du-auto").checked = j.auto !== false;
    $(".du-when").textContent = j.checked ? T("Last check: {t}", { t: ago(j.checked) }) : T("Not checked yet.");
    const rs = j.results || [], n = s => rs.filter(r => r.status === s).length;
    $(".du-stats").innerHTML = [[n("update") + n("recreate"), "Updates"], [n("current"), "Up to date"], [n("error"), "Failed"], [rs.length, "Images in use"]]
      .map(([v, l]) => `<div class="x-stat"><b>${v}</b><span>${T(l)}</span></div>`).join("");
    $(".du-list").innerHTML = rs.length ? `<div class="card-panel x-scroll"><table class="x-table"><tr><th>${T("Docker image")}</th><th>${T("Containers")}</th><th>${T("Status")}</th><th>${T("Digest")}</th><th></th></tr>
      ${rs.map((r, i) => { const [cls, txt] = LABEL[r.status] || ["", r.status]; return `<tr>
        <td class="x-mono">${esc(r.image)}${r.version ? `<div class="x-faint">${esc(r.version)}</div>` : ""}</td>
        <td>${r.containers.map(c => `<div>${esc(c.name)}${c.project ? ` <span class="x-faint">· ${esc(c.project)}</span>` : ""}</div>`).join("")}</td>
        <td><span class="x-badge ${cls}">${T(txt)}</span>${r.error ? `<div class="x-faint">${esc(r.error)}</div>` : ""}</td>
        <td class="x-mono x-faint" title="${esc((r.local || []).join("\n"))}">${r.local && r.local[0] ? esc(r.local[0].slice(7, 19)) : ""}${r.remote && !(r.local || []).includes(r.remote) ? ` → ${esc(r.remote.slice(7, 19))}` : ""}</td>
        <td>${r.status === "update" ? `<button type="button" class="btn small ${control ? "primary" : "ghost"} du-pull" data-i="${i}" ${control ? "" : `disabled title="${T("Switched off in settings.yaml (host_tools.docker_control).")}"`}>⬇ ${T("Pull")}</button>` : ""}</td></tr>`; }).join("")}</table></div>`
      : `<div class="card-panel x-empty">${j.checked ? T("No containers found.") : T("Press Check now to compare your images with their registries.")}</div>`;
    root.querySelectorAll(".du-pull").forEach(b => b.addEventListener("click", async () => {
      const r = rs[+b.dataset.i]; b.disabled = true; b.textContent = T("Pulling…");
      try { await post("/api/x/docker-updates/pull", { image: r.image }); b.textContent = "✓ " + T("Pulled"); window.Color.toast(T("{x} pulled. Now recreate the container.", { x: r.image })); }
      catch (e) { b.disabled = false; b.textContent = "⬇ " + T("Pull"); $(".du-err").textContent = e.message; }
    }));
  }
  async function load() { try { show(await get("/api/x/docker-updates/")); } catch (e) { $(".du-err").textContent = e.message; } }
  $(".du-check").addEventListener("click", async () => {
    const b = $(".du-check"); b.disabled = true; b.textContent = T("Checking…"); $(".du-err").textContent = "";
    try { show(await post("/api/x/docker-updates/check", {})); } catch (e) { $(".du-err").textContent = e.message; }
    finally { b.disabled = false; b.textContent = "↻ " + T("Check now"); }
  });
  $(".du-auto").addEventListener("change", e => post("/api/x/docker-updates/auto", { on: e.target.checked ? "1" : "0" }).catch(() => {}));
  load();
})();
