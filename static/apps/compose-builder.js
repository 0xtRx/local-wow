// Docker Compose Builder: pick services, adjust ports, folders and passwords, download docker-compose.yml and .env.
(() => {
  const { T, esc, save } = window.LWX;
  const root = document.getElementById("app-root");
  const pw = () => { const a = new Uint8Array(18); crypto.getRandomValues(a); return btoa(String.fromCharCode(...a)).replace(/[+/=]/g, "x"); };
  // name, category, description, services
  const CAT = [
    ["nginx", "Web", "Web server / reverse proxy", { nginx: { image: "nginx:alpine", ports: ["80:80", "443:443"], volumes: ["./nginx/conf.d:/etc/nginx/conf.d:ro", "./nginx/html:/usr/share/nginx/html:ro"] } }],
    ["caddy", "Web", "Web server with automatic HTTPS", { caddy: { image: "caddy:2", ports: ["80:80", "443:443", "443:443/udp"], volumes: ["./caddy/Caddyfile:/etc/caddy/Caddyfile:ro", "./caddy/data:/data", "./caddy/config:/config"] } }],
    ["traefik", "Web", "Reverse proxy that reads Docker labels", { traefik: { image: "traefik:v3.1", command: ["--providers.docker=true", "--providers.docker.exposedbydefault=false", "--entrypoints.web.address=:80", "--entrypoints.websecure.address=:443", "--api.dashboard=true"], ports: ["80:80", "443:443", "8080:8080"], volumes: ["/var/run/docker.sock:/var/run/docker.sock:ro", "./traefik/letsencrypt:/letsencrypt"] } }],
    ["postgres", "Database", "PostgreSQL database", { postgres: { image: "postgres:16-alpine", env: { POSTGRES_USER: "app", POSTGRES_PASSWORD: "${POSTGRES_PASSWORD}", POSTGRES_DB: "app" }, volumes: ["./postgres:/var/lib/postgresql/data"], health: "pg_isready -U app" } }, ["POSTGRES_PASSWORD"]],
    ["mariadb", "Database", "MariaDB / MySQL database", { mariadb: { image: "mariadb:11", env: { MARIADB_ROOT_PASSWORD: "${MARIADB_ROOT_PASSWORD}", MARIADB_DATABASE: "app", MARIADB_USER: "app", MARIADB_PASSWORD: "${MARIADB_PASSWORD}" }, volumes: ["./mariadb:/var/lib/mysql"] } }, ["MARIADB_ROOT_PASSWORD", "MARIADB_PASSWORD"]],
    ["redis", "Database", "Redis cache", { redis: { image: "redis:7-alpine", volumes: ["./redis:/data"] } }],
    ["adminer", "Database", "Database web admin", { adminer: { image: "adminer", ports: ["8081:8080"] } }],
    ["nextcloud", "Files", "Cloud storage with MariaDB and Redis", { nextcloud: { image: "nextcloud:apache", ports: ["8082:80"], volumes: ["./nextcloud:/var/www/html"], env: { MYSQL_HOST: "nextcloud-db", MYSQL_DATABASE: "nextcloud", MYSQL_USER: "nextcloud", MYSQL_PASSWORD: "${NEXTCLOUD_DB_PASSWORD}", REDIS_HOST: "nextcloud-redis" }, depends: ["nextcloud-db", "nextcloud-redis"] },
      "nextcloud-db": { image: "mariadb:11", env: { MARIADB_ROOT_PASSWORD: "${NEXTCLOUD_DB_ROOT_PASSWORD}", MARIADB_DATABASE: "nextcloud", MARIADB_USER: "nextcloud", MARIADB_PASSWORD: "${NEXTCLOUD_DB_PASSWORD}" }, volumes: ["./nextcloud-db:/var/lib/mysql"], command: ["--transaction-isolation=READ-COMMITTED", "--binlog-format=ROW"] },
      "nextcloud-redis": { image: "redis:7-alpine" } }, ["NEXTCLOUD_DB_PASSWORD", "NEXTCLOUD_DB_ROOT_PASSWORD"]],
    ["filebrowser", "Files", "Web file manager", { filebrowser: { image: "filebrowser/filebrowser", ports: ["8083:80"], volumes: ["/srv:/srv", "./filebrowser/database.db:/database.db"] } }],
    ["syncthing", "Files", "Sync folders between devices", { syncthing: { image: "syncthing/syncthing", ports: ["8384:8384", "22000:22000/tcp", "22000:22000/udp", "21027:21027/udp"], volumes: ["./syncthing:/var/syncthing"], env: { PUID: "${PUID}", PGID: "${PGID}" } } }],
    ["paperless", "Files", "Document archive with OCR", { paperless: { image: "ghcr.io/paperless-ngx/paperless-ngx:latest", ports: ["8000:8000"], depends: ["paperless-redis"], volumes: ["./paperless/data:/usr/src/paperless/data", "./paperless/media:/usr/src/paperless/media", "./paperless/consume:/usr/src/paperless/consume"], env: { PAPERLESS_REDIS: "redis://paperless-redis:6379", PAPERLESS_OCR_LANGUAGE: "deu+eng", PAPERLESS_TIME_ZONE: "${TZ}", PAPERLESS_SECRET_KEY: "${PAPERLESS_SECRET_KEY}" } }, "paperless-redis": { image: "redis:7-alpine" } }, ["PAPERLESS_SECRET_KEY"]],
    ["minio", "Files", "S3-compatible object storage", { minio: { image: "minio/minio", command: ["server", "/data", "--console-address", ":9001"], ports: ["9000:9000", "9001:9001"], volumes: ["./minio:/data"], env: { MINIO_ROOT_USER: "admin", MINIO_ROOT_PASSWORD: "${MINIO_ROOT_PASSWORD}" } } }, ["MINIO_ROOT_PASSWORD"]],
    ["jellyfin", "Media", "Media server for films and music", { jellyfin: { image: "jellyfin/jellyfin", ports: ["8096:8096"], volumes: ["./jellyfin/config:/config", "./jellyfin/cache:/cache", "/srv/media:/media:ro"] } }],
    ["navidrome", "Media", "Music streaming server", { navidrome: { image: "deluan/navidrome", ports: ["4533:4533"], volumes: ["./navidrome:/data", "/srv/music:/music:ro"] } }],
    ["homeassistant", "Smart home", "Home automation", { homeassistant: { image: "ghcr.io/home-assistant/home-assistant:stable", network_mode: "host", volumes: ["./homeassistant:/config", "/etc/localtime:/etc/localtime:ro"], privileged: true } }],
    ["mosquitto", "Smart home", "MQTT broker", { mosquitto: { image: "eclipse-mosquitto:2", ports: ["1883:1883", "9001:9001"], volumes: ["./mosquitto/config:/mosquitto/config", "./mosquitto/data:/mosquitto/data"] } }],
    ["nodered", "Smart home", "Flow-based automation", { nodered: { image: "nodered/node-red", ports: ["1880:1880"], volumes: ["./nodered:/data"] } }],
    ["pihole", "Network", "Network-wide ad blocker and DNS", { pihole: { image: "pihole/pihole:latest", ports: ["53:53/tcp", "53:53/udp", "8084:80"], volumes: ["./pihole/etc-pihole:/etc/pihole"], env: { FTLCONF_webserver_api_password: "${PIHOLE_PASSWORD}", TZ: "${TZ}" } } }, ["PIHOLE_PASSWORD"]],
    ["adguard", "Network", "DNS ad blocker", { adguard: { image: "adguard/adguardhome", ports: ["53:53/tcp", "53:53/udp", "3000:3000", "8085:80"], volumes: ["./adguard/work:/opt/adguardhome/work", "./adguard/conf:/opt/adguardhome/conf"] } }],
    ["wg-easy", "Network", "WireGuard VPN with a web UI", { "wg-easy": { image: "ghcr.io/wg-easy/wg-easy", ports: ["51820:51820/udp", "51821:51821/tcp"], volumes: ["./wg-easy:/etc/wireguard"], cap_add: ["NET_ADMIN", "SYS_MODULE"], sysctls: ["net.ipv4.ip_forward=1", "net.ipv4.conf.all.src_valid_mark=1"], env: { WG_HOST: "vpn.example.com" } } }],
    ["vaultwarden", "Security", "Password manager (Bitwarden compatible)", { vaultwarden: { image: "vaultwarden/server", ports: ["8086:80"], volumes: ["./vaultwarden:/data"], env: { ADMIN_TOKEN: "${VAULTWARDEN_ADMIN_TOKEN}" } } }, ["VAULTWARDEN_ADMIN_TOKEN"]],
    ["gitea", "Developer", "Git server", { gitea: { image: "gitea/gitea", ports: ["3001:3000", "2222:22"], volumes: ["./gitea:/data"], env: { USER_UID: "${PUID}", USER_GID: "${PGID}" } } }],
    ["grafana", "Monitoring", "Dashboards", { grafana: { image: "grafana/grafana", ports: ["3002:3000"], volumes: ["./grafana:/var/lib/grafana"], env: { GF_SECURITY_ADMIN_PASSWORD: "${GRAFANA_PASSWORD}" } } }, ["GRAFANA_PASSWORD"]],
    ["prometheus", "Monitoring", "Metrics collection", { prometheus: { image: "prom/prometheus", ports: ["9090:9090"], volumes: ["./prometheus/prometheus.yml:/etc/prometheus/prometheus.yml:ro", "./prometheus/data:/prometheus"] } }],
    ["portainer", "Monitoring", "Docker management UI", { portainer: { image: "portainer/portainer-ce", ports: ["9443:9443"], volumes: ["/var/run/docker.sock:/var/run/docker.sock", "./portainer:/data"] } }],
    ["watchtower", "Monitoring", "Updates containers automatically", { watchtower: { image: "containrrr/watchtower", volumes: ["/var/run/docker.sock:/var/run/docker.sock"], command: ["--cleanup", "--schedule", "0 0 4 * * *"] } }],
    ["localwow", "Tools", "This tool collection", { localwow: { build: "./local-wow", ports: ["5000:5000"], volumes: ["./local-wow/data:/data"] } }],
  ];
  root.innerHTML = `<div class="x-split"><div class="x-stack"><div class="card-panel x-stack"><input type="search" class="cb-q" placeholder="${T("Search services")}"><div class="cb-cat"></div></div>
      <div class="card-panel x-stack"><h3>${T("Settings for all services")}</h3><div class="x-fields"><label>${T("Time zone")}<input type="text" class="cb-tz" value="${Intl.DateTimeFormat().resolvedOptions().timeZone}"></label>
        <label>PUID<input type="text" class="cb-puid" value="1000"></label><label>PGID<input type="text" class="cb-pgid" value="1000"></label>
        <label>${T("Restart")}<select class="cb-restart"><option>unless-stopped</option><option>always</option><option>on-failure</option><option>no</option></select></label></div></div>
      <div class="cb-sel x-stack"></div></div>
    <div class="card-panel x-stack cb-out"><div class="x-row"><h3 style="flex:1;margin:0">docker-compose.yml</h3><button type="button" class="btn ghost small cb-copy">${T("Copy")}</button><button type="button" class="btn primary small cb-dl">${T("Download")}</button></div>
      <pre class="code-out cb-yml"></pre><div class="x-row"><h3 style="flex:1;margin:0">.env</h3><button type="button" class="btn ghost small cb-dl-env">${T("Download")}</button></div><pre class="code-out cb-env"></pre>
      <p class="hint-line">${T("Put both files in one folder and run: docker compose up -d. Passwords were generated in your browser; keep the .env file private.")}</p></div></div>`;
  const $ = s => root.querySelector(s);
  let chosen = [], secrets = {};
  function catalog() {
    const q = $(".cb-q").value.toLowerCase(), groups = {};
    CAT.filter(c => !q || (c[0] + c[1] + T(c[2])).toLowerCase().includes(q)).forEach(c => (groups[c[1]] = groups[c[1]] || []).push(c));
    $(".cb-cat").innerHTML = Object.entries(groups).map(([g, list]) => `<div class="x-faint" style="margin-top:6px">${esc(T(g))}</div><div class="ik-chips">${list.map(c => `<button type="button" class="tab-btn ${chosen.some(x => x.id === c[0]) ? "active" : ""}" data-add="${c[0]}" title="${esc(T(c[2]))}">${esc(c[0])}</button>`).join("")}</div>`).join("");
  }
  function add(id) {
    const i = chosen.findIndex(x => x.id === id);
    if (i >= 0) { chosen.splice(i, 1); render(); return; }
    const c = CAT.find(x => x[0] === id);
    chosen.push({ id, services: JSON.parse(JSON.stringify(c[3])) });
    (c[4] || []).forEach(s => { if (!secrets[s]) secrets[s] = pw(); });
    render();
  }
  function render() {
    catalog();
    $(".cb-sel").innerHTML = chosen.map((c, ci) => Object.entries(c.services).map(([name, s]) => `<div class="card-panel x-stack"><div class="x-row"><b style="flex:1">${esc(name)}</b><span class="x-mono x-faint">${esc(s.image || "build: " + s.build)}</span>${name === c.id ? `<button class="x-icon-btn danger" data-add="${c.id}">${T("Remove")}</button>` : ""}</div>
      <div class="x-fields">${s.network_mode ? `<label class="wide x-faint">network_mode: ${esc(s.network_mode)}</label>` : `<label class="wide">${T("Ports (host:container, one per line)")}<textarea rows="2" data-c="${ci}" data-s="${esc(name)}" data-f="ports" class="x-mono">${esc((s.ports || []).join("\n"))}</textarea></label>`}
        <label class="wide">${T("Folders (host:container, one per line)")}<textarea rows="2" data-c="${ci}" data-s="${esc(name)}" data-f="volumes" class="x-mono">${esc((s.volumes || []).join("\n"))}</textarea></label></div></div>`).join("")).join("");
    out();
  }
  const q = v => /^[\w./:@-]+$/.test(v) && !/^(yes|no|true|false|on|off|null|\d+(\.\d+)?)$/i.test(v) ? v : JSON.stringify(v);
  function yml() {
    const r = $(".cb-restart").value, lines = ["services:"];
    chosen.forEach(c => Object.entries(c.services).forEach(([name, s]) => {
      lines.push(`  ${name}:`);
      if (s.image) lines.push(`    image: ${s.image}`); if (s.build) lines.push(`    build: ${s.build}`);
      lines.push(`    container_name: ${name}`, `    restart: ${r}`);
      if (s.network_mode) lines.push(`    network_mode: ${s.network_mode}`);
      if (s.privileged) lines.push("    privileged: true");
      if (s.command) lines.push("    command:", ...s.command.map(x => `      - ${q(x)}`));
      if (s.depends) lines.push("    depends_on:", ...s.depends.map(x => `      - ${x}`));
      if (!s.network_mode && s.ports?.length) lines.push("    ports:", ...s.ports.map(p => `      - "${p}"`));
      if (s.cap_add) lines.push("    cap_add:", ...s.cap_add.map(x => `      - ${x}`));
      if (s.sysctls) lines.push("    sysctls:", ...s.sysctls.map(x => `      - ${x}`));
      const env = { TZ: "${TZ}", ...(s.env || {}) };
      lines.push("    environment:", ...Object.entries(env).map(([k, v]) => `      ${k}: ${q(v)}`));
      if (s.volumes?.length) lines.push("    volumes:", ...s.volumes.map(v => `      - ${v}`));
      if (s.health) lines.push("    healthcheck:", `      test: ["CMD-SHELL", "${s.health}"]`, "      interval: 30s", "      retries: 5");
      lines.push("");
    }));
    return chosen.length ? lines.join("\n") : "# " + T("Pick services on the left.");
  }
  function env() {
    const used = new Set((yml().match(/\$\{(\w+)\}/g) || []).map(x => x.slice(2, -1)));
    const base = { TZ: $(".cb-tz").value, PUID: $(".cb-puid").value, PGID: $(".cb-pgid").value };
    return Object.entries({ ...base, ...secrets }).filter(([k]) => used.has(k) || k === "TZ").map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  }
  function out() { $(".cb-yml").textContent = yml(); $(".cb-env").textContent = env(); }
  root.addEventListener("click", e => { const a = e.target.closest("[data-add]"); if (a) add(a.dataset.add); });
  root.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.f) { chosen[t.dataset.c].services[t.dataset.s][t.dataset.f] = t.value.split("\n").map(x => x.trim()).filter(Boolean); out(); }
    if (t.classList.contains("cb-q")) catalog();
    if (t.closest(".x-fields") && !t.dataset.f) out();
  });
  root.addEventListener("change", e => { if (e.target.classList.contains("cb-restart")) out(); });
  $(".cb-copy").addEventListener("click", () => window.Color.copy(yml()));
  $(".cb-dl").addEventListener("click", () => save("docker-compose.yml", new Blob([yml()], { type: "text/yaml" })));
  $(".cb-dl-env").addEventListener("click", () => save(".env", new Blob([env()], { type: "text/plain" })));
  render();
})();
