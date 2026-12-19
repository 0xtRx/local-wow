// Home Assistant board: pinned entities as tiles, switches toggle, everything else searchable.
(() => {
  const { T, esc, get, post, ago } = window.LWX;
  const root = document.getElementById("app-root");
  let ents = [], canControl = false, url = "";
  const pins = () => JSON.parse(localStorage.getItem("lw-ha-pins") || "[]");
  const setPins = p => localStorage.setItem("lw-ha-pins", JSON.stringify(p));
  const ICON = { light: "💡", switch: "🔌", sensor: "📈", binary_sensor: "◉", climate: "🌡", cover: "🪟", lock: "🔒", media_player: "🎵", person: "👤", device_tracker: "📍", weather: "⛅", fan: "🌀", sun: "☀", camera: "📷", automation: "⚙", script: "▶", scene: "🎬", input_boolean: "⏻", button: "⏺", vacuum: "🧹" };
  const TOGGLE = ["light", "switch", "fan", "input_boolean", "script", "scene", "automation", "cover", "button", "lock"];
  root.innerHTML = `<div class="x-row"><b class="ha-title" style="flex:1"></b><span class="x-faint ha-upd"></span><button type="button" class="btn ghost small ha-reload">↻</button></div>
    <div class="ha-grid"></div>
    <div class="card-panel x-stack"><div class="x-row"><h3 style="margin:0;flex:1">${T("All entities")}</h3><select class="ha-dom"></select><input type="search" class="ha-q" placeholder="${T("Search")}"></div><div class="ha-all x-scroll"></div></div>`;
  const $ = s => root.querySelector(s);
  const val = e => e.domain === "climate" ? `${e.attrs.current_temperature ?? "–"} °C <small>→ ${e.attrs.temperature ?? "–"}</small>` : e.domain === "media_player" && e.attrs.media_title ? esc(e.attrs.media_title) : `${esc(T(e.state))}${e.unit ? " " + esc(e.unit) : ""}`;
  const on = e => ["on", "open", "home", "playing", "unlocked"].includes(e.state);
  async function load() {
    try {
      const j = await get("/api/x/home-assistant/states");
      ents = j.entities; canControl = j.can_control; url = j.url;
      $(".ha-title").innerHTML = `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>`;
      $(".ha-upd").textContent = T("Updated {t}", { t: new Date().toLocaleTimeString() });
      const doms = [...new Set(ents.map(e => e.domain))].sort();
      const cur = $(".ha-dom").value;
      $(".ha-dom").innerHTML = `<option value="">${T("All types")}</option>` + doms.map(d => `<option ${d === cur ? "selected" : ""}>${d}</option>`).join("");
      render();
    } catch (e) { $(".ha-grid").innerHTML = `<div class="x-note warn">${esc(e.message)}<br><span class="x-faint">${T("In settings.yaml under host_tools: home_assistant_url and home_assistant_token (Home Assistant › your profile › Security › Long-lived access tokens).")}</span></div>`; }
  }
  function tile(e) {
    const t = TOGGLE.includes(e.domain) && canControl;
    return `<div class="ha-tile ${on(e) ? "on" : ""} ${e.state === "unavailable" ? "na" : ""}" data-id="${esc(e.id)}"><div class="x-row"><span class="ha-ico">${ICON[e.domain] || "•"}</span><span class="ha-name">${esc(e.name)}</span><button type="button" class="x-icon-btn" data-pin="${esc(e.id)}" title="${T("Remove from board")}">✕</button></div>
      <div class="ha-val">${val(e)}</div><div class="x-row"><span class="x-faint">${e.changed ? ago(Date.parse(e.changed) / 1000) : ""}</span>${t ? `<button type="button" class="ha-sw ${on(e) ? "on" : ""}" data-t="${esc(e.id)}" data-s="${esc(e.state)}" aria-label="${T("Switch")}"></button>` : ""}</div></div>`;
  }
  function render() {
    const p = pins(), byId = Object.fromEntries(ents.map(e => [e.id, e]));
    $(".ha-grid").innerHTML = p.filter(id => byId[id]).map(id => tile(byId[id])).join("") || `<div class="card-panel x-empty">${T("Pin entities from the list below with ☆ to see them here.")}</div>`;
    const q = $(".ha-q").value.toLowerCase(), d = $(".ha-dom").value;
    const rows = ents.filter(e => (!d || e.domain === d) && (!q || (e.name + e.id).toLowerCase().includes(q))).slice(0, 400);
    $(".ha-all").innerHTML = `<table class="x-table">${rows.map(e => `<tr><td><button type="button" class="x-icon-btn" data-pin="${esc(e.id)}">${p.includes(e.id) ? "★" : "☆"}</button></td><td>${ICON[e.domain] || ""} ${esc(e.name)}<div class="x-faint">${esc(e.id)}</div></td><td>${val(e)}</td><td>${TOGGLE.includes(e.domain) && canControl ? `<button type="button" class="ha-sw ${on(e) ? "on" : ""}" data-t="${esc(e.id)}" data-s="${esc(e.state)}"></button>` : ""}</td></tr>`).join("")}</table>`;
  }
  root.addEventListener("click", async e => {
    const p = e.target.closest("[data-pin]");
    if (p) { const l = pins(), id = p.dataset.pin; setPins(l.includes(id) ? l.filter(x => x !== id) : [...l, id]); render(); return; }
    const t = e.target.closest("[data-t]");
    if (t) { t.classList.toggle("on"); try { await post("/api/x/home-assistant/toggle", { entity: t.dataset.t, state: t.dataset.s }); setTimeout(load, 700); } catch (err) { window.Color.toast(err.message); t.classList.toggle("on"); } }
    if (e.target.closest(".ha-reload")) load();
  });
  $(".ha-q").addEventListener("input", render); $(".ha-dom").addEventListener("change", render);
  load(); setInterval(() => { if (!document.hidden) load(); }, 15000);
})();
