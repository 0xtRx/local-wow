// Reverse Proxy Generator: one list of domains and services, configs for Nginx, Caddy and Traefik.
(() => {
  const { T, esc, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-split"><div class="x-stack"><div class="card-panel x-stack"><h3>${T("Sites")}</h3><div class="rp-list x-stack"></div>
      <button type="button" class="btn ghost rp-add">+ ${T("Add site")}</button></div>
      <div class="card-panel x-stack"><h3>${T("Options")}</h3><div class="x-fields">
        <label>${T("HTTPS")}<select class="rp-tls"><option value="le">${T("Let's Encrypt (public domain)")}</option><option value="internal">${T("Self-signed / internal")}</option><option value="none">${T("HTTP only")}</option></select></label>
        <label>${T("Email for Let's Encrypt")}<input type="email" class="rp-mail" placeholder="admin@example.com"></label>
        <label class="check"><input type="checkbox" class="rp-hsts" checked> ${T("HSTS and security headers")}</label>
        <label class="check"><input type="checkbox" class="rp-gzip" checked> ${T("Compression")}</label></div></div></div>
    <div class="card-panel x-stack"><div class="x-row"><div class="x-tabs"><button type="button" class="tab-btn active" data-v="nginx">Nginx</button><button type="button" class="tab-btn" data-v="caddy">Caddy</button><button type="button" class="tab-btn" data-v="traefik">Traefik</button></div>
      <span style="flex:1"></span><button type="button" class="btn ghost small rp-copy">${T("Copy")}</button><button type="button" class="btn primary small rp-dl">${T("Download")}</button></div>
      <pre class="code-out rp-out" style="min-height:420px"></pre><p class="hint-line rp-hint"></p></div></div>`;
  const $ = s => root.querySelector(s);
  let sites = JSON.parse(localStorage.getItem("lw-rp") || "null") || [{ domain: "cloud.example.com", target: "http://192.168.1.10:8080", ws: true, body: "10G" }, { domain: "ha.example.com", target: "http://192.168.1.20:8123", ws: true, body: "" }];
  let view = "nginx";
  function list() {
    $(".rp-list").innerHTML = sites.map((s, i) => `<div class="rp-site x-fields"><label>${T("Domain")}<input type="text" data-i="${i}" data-k="domain" value="${esc(s.domain)}"></label>
      <label>${T("Forward to")}<input type="text" data-i="${i}" data-k="target" value="${esc(s.target)}" class="x-mono"></label>
      <label>${T("Max. upload")}<input type="text" data-i="${i}" data-k="body" value="${esc(s.body)}" placeholder="100M"></label>
      <label class="check"><input type="checkbox" data-i="${i}" data-k="ws" ${s.ws ? "checked" : ""}> WebSockets</label>
      <label class="check"><button type="button" class="x-icon-btn danger" data-del="${i}">${T("Remove")}</button></label></div>`).join("");
  }
  const up = s => { const t = s.target.trim(); return /^https?:\/\//.test(t) ? t : "http://" + t; };
  const name = s => s.domain.replace(/[^\w]+/g, "-");
  function nginx() {
    const tls = $(".rp-tls").value, hsts = $(".rp-hsts").checked;
    let out = `# Nginx reverse proxy · LocalWOW\n# Save as /etc/nginx/conf.d/proxy.conf, then: nginx -t && systemctl reload nginx\n`;
    if (sites.some(s => s.ws)) out += `\nmap $http_upgrade $connection_upgrade {\n    default upgrade;\n    ''      close;\n}\n`;
    sites.forEach(s => {
      const loc = `    location / {\n        proxy_pass ${up(s)};\n        proxy_set_header Host $host;\n        proxy_set_header X-Real-IP $remote_addr;\n        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n        proxy_set_header X-Forwarded-Proto $scheme;\n` +
        (s.ws ? `        proxy_http_version 1.1;\n        proxy_set_header Upgrade $http_upgrade;\n        proxy_set_header Connection $connection_upgrade;\n        proxy_read_timeout 3600s;\n` : "") + `    }\n`;
      const common = `${s.body ? `    client_max_body_size ${s.body};\n` : ""}${$(".rp-gzip").checked ? "    gzip on;\n    gzip_types text/css application/javascript application/json image/svg+xml;\n" : ""}`;
      if (tls === "none") { out += `\nserver {\n    listen 80;\n    server_name ${s.domain};\n${common}${loc}}\n`; return; }
      const cert = tls === "le" ? `    ssl_certificate /etc/letsencrypt/live/${s.domain}/fullchain.pem;\n    ssl_certificate_key /etc/letsencrypt/live/${s.domain}/privkey.pem;\n`
        : `    ssl_certificate /etc/nginx/ssl/${s.domain}.crt;\n    ssl_certificate_key /etc/nginx/ssl/${s.domain}.key;\n`;
      out += `\nserver {\n    listen 80;\n    server_name ${s.domain};\n    location /.well-known/acme-challenge/ { root /var/www/certbot; }\n    location / { return 301 https://$host$request_uri; }\n}\n` +
        `\nserver {\n    listen 443 ssl;\n    http2 on;\n    server_name ${s.domain};\n${cert}    ssl_protocols TLSv1.2 TLSv1.3;\n` +
        (hsts ? `    add_header Strict-Transport-Security "max-age=31536000" always;\n    add_header X-Content-Type-Options nosniff always;\n    add_header Referrer-Policy strict-origin-when-cross-origin always;\n` : "") + common + loc + `}\n`;
    });
    return out;
  }
  function caddy() {
    const tls = $(".rp-tls").value, mail = $(".rp-mail").value.trim();
    let out = `# Caddyfile · LocalWOW\n# Caddy gets and renews certificates by itself.\n`;
    if (mail && tls === "le") out += `{\n    email ${mail}\n}\n`;
    sites.forEach(s => {
      out += `\n${tls === "none" ? "http://" : ""}${s.domain} {\n${tls === "internal" ? "    tls internal\n" : ""}${$(".rp-gzip").checked ? "    encode zstd gzip\n" : ""}` +
        ($(".rp-hsts").checked && tls !== "none" ? `    header {\n        Strict-Transport-Security "max-age=31536000"\n        X-Content-Type-Options nosniff\n        Referrer-Policy strict-origin-when-cross-origin\n    }\n` : "") +
        (s.body ? `    request_body {\n        max_size ${s.body.replace(/([KMG])$/i, "$1B")}\n    }\n` : "") + `    reverse_proxy ${up(s).replace(/^http:\/\//, "")}\n}\n`;
    });
    return out;
  }
  function traefik() {
    const tls = $(".rp-tls").value, mail = $(".rp-mail").value.trim();
    let out = `# Traefik dynamic configuration (file provider) · LocalWOW\n# Save as dynamic/proxy.yml. Static config (traefik.yml) needs:\n#   entryPoints: { web: { address: ":80" }, websecure: { address: ":443" } }\n#   providers: { file: { directory: /etc/traefik/dynamic } }\n`;
    if (tls === "le") out += `#   certificatesResolvers: { le: { acme: { email: ${mail || "you@example.com"}, storage: /letsencrypt/acme.json, httpChallenge: { entryPoint: web } } } }\n`;
    out += `\nhttp:\n  routers:\n`;
    sites.forEach(s => { out += `    ${name(s)}:\n      rule: "Host(\`${s.domain}\`)"\n      entryPoints: [${tls === "none" ? "web" : "websecure"}]\n      service: ${name(s)}\n` + (tls === "le" ? "      tls:\n        certResolver: le\n" : tls === "internal" ? "      tls: {}\n" : "") +
      (($(".rp-hsts").checked && tls !== "none") || $(".rp-gzip").checked ? `      middlewares: [${[$(".rp-hsts").checked && tls !== "none" ? "secure-headers" : "", $(".rp-gzip").checked ? "compress" : ""].filter(Boolean).join(", ")}]\n` : ""); });
    out += `  services:\n`;
    sites.forEach(s => { out += `    ${name(s)}:\n      loadBalancer:\n        servers:\n          - url: "${up(s)}"\n`; });
    out += `  middlewares:\n    secure-headers:\n      headers:\n        stsSeconds: 31536000\n        contentTypeNosniff: true\n        referrerPolicy: strict-origin-when-cross-origin\n    compress:\n      compress: {}\n`;
    if (tls !== "none") out += `\n# ${T("HTTP to HTTPS redirect: add to the web entry point in traefik.yml:")}\n#   http: { redirections: { entryPoint: { to: websecure, scheme: https } } }\n`;
    if (sites.some(s => s.body)) out += `# ${T("Upload limits: Traefik has no limit by default.")}\n`;
    return out;
  }
  const HINT = { nginx: "For Let's Encrypt: certbot certonly --webroot -w /var/www/certbot -d <domain>", caddy: "Save as /etc/caddy/Caddyfile and run: systemctl reload caddy", traefik: "WebSockets work in Traefik without extra settings." };
  function out() {
    localStorage.setItem("lw-rp", JSON.stringify(sites));
    $(".rp-out").textContent = view === "nginx" ? nginx() : view === "caddy" ? caddy() : traefik();
    $(".rp-hint").textContent = T(HINT[view]);
  }
  root.addEventListener("input", e => { const t = e.target; if (t.dataset.k) { sites[t.dataset.i][t.dataset.k] = t.type === "checkbox" ? t.checked : t.value; } out(); });
  root.addEventListener("change", out);
  root.addEventListener("click", e => {
    const t = e.target;
    if (t.dataset.del) { sites.splice(+t.dataset.del, 1); list(); out(); }
    if (t.dataset.v) { view = t.dataset.v; root.querySelectorAll("[data-v]").forEach(b => b.classList.toggle("active", b === t)); out(); }
  });
  $(".rp-add").addEventListener("click", () => { sites.push({ domain: "app.example.com", target: "http://192.168.1.30:3000", ws: false, body: "" }); list(); out(); });
  $(".rp-copy").addEventListener("click", () => window.Color.copy($(".rp-out").textContent));
  $(".rp-dl").addEventListener("click", () => save({ nginx: "proxy.conf", caddy: "Caddyfile", traefik: "proxy.yml" }[view], new Blob([$(".rp-out").textContent], { type: "text/plain" })));
  list(); out();
})();
