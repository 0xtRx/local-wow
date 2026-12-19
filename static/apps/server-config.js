// Nginx & .htaccess Generator: pick common tasks, get a config for nginx and Apache side by side.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  const F = [
    ["https", T("Redirect HTTP to HTTPS"), true], ["www", T("Domain style"), "none"], ["proxy", T("Reverse proxy to an app"), false],
    ["spa", T("Single-page app fallback (index.html)"), false], ["gzip", T("Compression (gzip)"), true], ["cache", T("Cache images, CSS and JS"), true],
    ["headers", T("Security headers"), true], ["hidden", T("Block hidden files (.git, .env)"), true], ["noindex", T("Disable directory listing"), true],
    ["upload", T("Max upload size"), false], ["auth", T("Password protection (basic auth)"), false], ["cors", T("Allow CORS"), false],
  ];
  root.innerHTML = `
    <div class="tx-grid sc-grid">
      <div class="card-panel">
        <div class="ik-fields">
          <div class="opt"><label>${T("Domain")}</label><input type="text" class="sc-v" data-k="domain" value="example.com"></div>
          <div class="opt"><label>${T("Web root")}</label><input type="text" class="sc-v" data-k="root" value="/var/www/example"></div>
        </div>
        <label class="check"><input type="checkbox" data-c="https" checked> ${T("Redirect HTTP to HTTPS")}</label>
        <div class="opt sc-sub" data-for="https"><label>${T("Certificate folder")}</label><input type="text" class="sc-v" data-k="cert" value="/etc/letsencrypt/live/example.com"></div>
        <div class="opt"><label>${T("Domain style")}</label><select class="sc-v" data-k="www"><option value="none">${T("Leave as is")}</option><option value="nowww">${T("Redirect www to example.com")}</option><option value="www">${T("Redirect example.com to www")}</option></select></div>
        <label class="check"><input type="checkbox" data-c="proxy"> ${T("Reverse proxy to an app")}</label>
        <div class="opt sc-sub" data-for="proxy"><label>${T("App address")}</label><input type="text" class="sc-v" data-k="upstream" value="http://127.0.0.1:5000"><label class="check"><input type="checkbox" data-c="ws" checked> WebSockets</label></div>
        ${F.slice(3).map(([k, l, on]) => `<label class="check"><input type="checkbox" data-c="${k}"${on ? " checked" : ""}> ${l}</label>
          ${k === "upload" ? `<div class="opt sc-sub" data-for="upload"><label>MB</label><input type="number" class="sc-v" data-k="mb" value="100" min="1"></div>` : ""}
          ${k === "auth" ? `<div class="opt sc-sub" data-for="auth"><label>${T("Password file")}</label><input type="text" class="sc-v" data-k="htpasswd" value="/etc/nginx/.htpasswd"></div>` : ""}
          ${k === "cors" ? `<div class="opt sc-sub" data-for="cors"><label>${T("Allowed origin")}</label><input type="text" class="sc-v" data-k="origin" value="*"></div>` : ""}`).join("")}
      </div>
      <div class="sc-outs">
        <div class="card-panel"><h3>nginx <span class="md-sp"></span><button type="button" class="btn small ghost" data-copy="ng">${T("Copy")}</button><button type="button" class="btn small ghost" data-dl="ng">${T("Download")}</button></h3><pre class="code-out sc-ng"></pre></div>
        <div class="card-panel"><h3>Apache .htaccess <span class="md-sp"></span><button type="button" class="btn small ghost" data-copy="ap">${T("Copy")}</button><button type="button" class="btn small ghost" data-dl="ap">${T("Download")}</button></h3><pre class="code-out sc-ap"></pre>
          <p class="hint-line sc-apnote"></p></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const v = k => (root.querySelector(`.sc-v[data-k="${k}"]`).value || "").trim();
  const c = k => root.querySelector(`[data-c="${k}"]`).checked;
  function nginx() {
    const d = v("domain") || "example.com", www = v("www"), names = www === "none" ? `${d} www.${d}` : www === "www" ? `www.${d}` : d, other = www === "www" ? d : `www.${d}`;
    const out = [], ind = s => s.split("\n").map(l => l ? "    " + l : l).join("\n");
    const listen = c("https") ? "listen 443 ssl;\nlisten [::]:443 ssl;\nhttp2 on;" : "listen 80;\nlisten [::]:80;";
    if (c("https")) out.push(`server {\n    listen 80;\n    listen [::]:80;\n    server_name ${d} www.${d};\n    return 301 https://${www === "www" ? "www." + d : d}$request_uri;\n}\n`);
    if (www !== "none") out.push(`server {\n${ind(listen)}\n    server_name ${other};\n${c("https") ? ind(`ssl_certificate ${v("cert")}/fullchain.pem;\nssl_certificate_key ${v("cert")}/privkey.pem;`) + "\n" : ""}    return 301 ${c("https") ? "https" : "http"}://${www === "www" ? "www." + d : d}$request_uri;\n}\n`);
    const b = [listen, `server_name ${names};`];
    if (c("https")) b.push(`\nssl_certificate ${v("cert")}/fullchain.pem;\nssl_certificate_key ${v("cert")}/privkey.pem;\nssl_protocols TLSv1.2 TLSv1.3;`);
    if (!c("proxy")) b.push(`\nroot ${v("root")};\nindex index.html index.htm;`);
    if (c("upload")) b.push(`\nclient_max_body_size ${v("mb") || 100}M;`);
    if (c("gzip")) b.push(`\ngzip on;\ngzip_comp_level 5;\ngzip_min_length 256;\ngzip_types text/plain text/css application/javascript application/json image/svg+xml application/xml;`);
    if (c("headers")) b.push(`\nadd_header X-Content-Type-Options "nosniff" always;\nadd_header X-Frame-Options "SAMEORIGIN" always;\nadd_header Referrer-Policy "strict-origin-when-cross-origin" always;${c("https") ? '\nadd_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;' : ""}`);
    if (c("cors")) b.push(`\nadd_header Access-Control-Allow-Origin "${v("origin") || "*"}" always;`);
    if (c("noindex")) b.push(`\nautoindex off;`);
    if (c("auth")) b.push(`\nauth_basic "Restricted";\nauth_basic_user_file ${v("htpasswd")};`);
    if (c("hidden")) b.push(`\nlocation ~ /\\.(?!well-known) {\n    deny all;\n}`);
    if (c("cache") && !c("proxy")) b.push(`\nlocation ~* \\.(?:css|js|mjs|png|jpe?g|gif|webp|avif|svg|ico|woff2?)$ {\n    expires 30d;\n    add_header Cache-Control "public, max-age=2592000";\n    access_log off;\n}`);
    if (c("proxy")) b.push(`\nlocation / {\n    proxy_pass ${v("upstream")};\n    proxy_set_header Host $host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;${c("ws") ? "\n    proxy_http_version 1.1;\n    proxy_set_header Upgrade $http_upgrade;\n    proxy_set_header Connection \"upgrade\";" : ""}\n}`);
    else b.push(`\nlocation / {\n    try_files $uri $uri/ ${c("spa") ? "/index.html" : "=404"};\n}`);
    out.push(`server {\n${ind(b.join("\n"))}\n}`);
    return out.join("\n");
  }
  function htaccess() {
    const d = v("domain") || "example.com", www = v("www"), out = [], rw = [];
    if (c("https")) rw.push(`RewriteCond %{HTTPS} off\nRewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]`);
    if (www === "nowww") rw.push(`RewriteCond %{HTTP_HOST} ^www\\.(.+)$ [NC]\nRewriteRule ^ ${c("https") ? "https" : "http"}://%1%{REQUEST_URI} [L,R=301]`);
    if (www === "www") rw.push(`RewriteCond %{HTTP_HOST} !^www\\. [NC]\nRewriteRule ^ ${c("https") ? "https" : "http"}://www.%{HTTP_HOST}%{REQUEST_URI} [L,R=301]`);
    if (c("hidden")) rw.push(`RewriteRule (^|/)\\.(?!well-known) - [F]`);
    if (c("proxy")) rw.push(`# ${T("Needs mod_proxy and mod_proxy_http")}\nRewriteRule ^(.*)$ ${v("upstream")}/$1 [P,L]`);
    else if (c("spa")) rw.push(`RewriteCond %{REQUEST_FILENAME} !-f\nRewriteCond %{REQUEST_FILENAME} !-d\nRewriteRule ^ index.html [L]`);
    if (rw.length) out.push("RewriteEngine On\n\n" + rw.join("\n\n"));
    if (c("noindex")) out.push("Options -Indexes");
    if (c("gzip")) out.push(`<IfModule mod_deflate.c>\n    AddOutputFilterByType DEFLATE text/html text/plain text/css application/javascript application/json image/svg+xml application/xml\n</IfModule>`);
    if (c("cache") && !c("proxy")) out.push(`<IfModule mod_expires.c>\n    ExpiresActive On\n    ExpiresByType image/png "access plus 30 days"\n    ExpiresByType image/jpeg "access plus 30 days"\n    ExpiresByType image/webp "access plus 30 days"\n    ExpiresByType image/svg+xml "access plus 30 days"\n    ExpiresByType text/css "access plus 30 days"\n    ExpiresByType application/javascript "access plus 30 days"\n    ExpiresByType font/woff2 "access plus 30 days"\n</IfModule>`);
    const h = [];
    if (c("headers")) h.push(`Header always set X-Content-Type-Options "nosniff"`, `Header always set X-Frame-Options "SAMEORIGIN"`, `Header always set Referrer-Policy "strict-origin-when-cross-origin"`, ...(c("https") ? [`Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"`] : []));
    if (c("cors")) h.push(`Header always set Access-Control-Allow-Origin "${v("origin") || "*"}"`);
    if (h.length) out.push(`<IfModule mod_headers.c>\n    ${h.join("\n    ")}\n</IfModule>`);
    if (c("auth")) out.push(`AuthType Basic\nAuthName "Restricted"\nAuthUserFile ${v("htpasswd").replace("nginx", "apache2")}\nRequire valid-user`);
    if (c("upload")) out.push(`# ${T("Upload size for PHP:")}\nphp_value upload_max_filesize ${v("mb")}M\nphp_value post_max_size ${v("mb")}M\nLimitRequestBody ${(+v("mb") || 100) * 1048576}`);
    return out.join("\n\n") || "# " + T("Nothing selected");
  }
  function render() {
    root.querySelectorAll(".sc-sub").forEach(s => s.hidden = !c(s.dataset.for));
    $(".sc-ng").textContent = nginx(); $(".sc-ap").textContent = htaccess();
    $(".sc-apnote").textContent = c("https") ? T("The certificate itself is set in the Apache VirtualHost, not in .htaccess.") : "";
  }
  root.addEventListener("input", render); root.addEventListener("change", render);
  root.querySelectorAll("[data-copy]").forEach(b => b.addEventListener("click", () => window.Color.copy($(b.dataset.copy === "ng" ? ".sc-ng" : ".sc-ap").textContent)));
  root.querySelectorAll("[data-dl]").forEach(b => b.addEventListener("click", () => b.dataset.dl === "ng" ? window.Color.download(`${v("domain") || "site"}.conf`, $(".sc-ng").textContent, "text/plain") : window.Color.download(".htaccess", $(".sc-ap").textContent, "text/plain")));
  render();
})();
