// My IP & Headers: what the server sees about this browser, plus browser facts and the server's own addresses.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel mi-hero"><small>${T("Your IP address (as the server sees it)")}</small><div class="mi-ip">…</div>
      <div class="ik-chips"><button type="button" class="btn small ghost mi-copy">${T("Copy")}</button><button type="button" class="btn small ghost mi-pub">${T("Look up public IP")}</button></div><p class="mi-pubv hint-line"></p></div>
    <div class="tx-grid">
      <div class="card-panel"><h3>${T("Request headers")}</h3><table class="vm-table mi-h"></table></div>
      <div class="sc-outs">
        <div class="card-panel"><h3>${T("This browser")}</h3><table class="vm-table mi-b"></table></div>
        <div class="card-panel"><h3>${T("LocalWOW server")}</h3><table class="vm-table mi-s"></table></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const rows = o => (Array.isArray(o) ? o : Object.entries(o)).map(([k, v]) => `<tr><th>${K.esc(k)}</th><td>${K.esc(String(v))}</td></tr>`).join("");
  fetch("/api/whoami").then(r => r.json()).then(j => {
    $(".mi-ip").textContent = j.ip;
    $(".mi-h").innerHTML = rows(j.headers);
    $(".mi-s").innerHTML = rows({ [T("Host name")]: j.server.hostname, [T("Addresses")]: j.server.addresses.join(", "), [T("Port")]: j.server.port });
  });
  const n = navigator, c = n.connection || {};
  $(".mi-b").innerHTML = rows({
    [T("Browser")]: (n.userAgentData && n.userAgentData.brands ? n.userAgentData.brands.filter(b => !/Not/.test(b.brand)).map(b => b.brand + " " + b.version).join(", ") : "") || n.userAgent,
    [T("System")]: (n.userAgentData && n.userAgentData.platform) || n.platform, [T("Languages")]: (n.languages || [n.language]).join(", "),
    [T("Screen")]: `${screen.width} × ${screen.height} @${devicePixelRatio}x`, [T("Window")]: `${innerWidth} × ${innerHeight}`,
    [T("Time zone")]: Intl.DateTimeFormat().resolvedOptions().timeZone, [T("CPU cores")]: n.hardwareConcurrency || "?",
    ...(n.deviceMemory ? { [T("Memory")]: `≥ ${n.deviceMemory} GB` } : {}), ...(c.effectiveType ? { [T("Connection")]: `${c.effectiveType}${c.downlink ? `, ~${c.downlink} Mbit/s` : ""}` } : {}),
    Cookies: n.cookieEnabled ? T("on") : T("off"), "Do Not Track": n.doNotTrack === "1" ? T("on") : T("off"),
  });
  $(".mi-copy").addEventListener("click", () => window.Color.copy($(".mi-ip").textContent));
  $(".mi-pub").addEventListener("click", async () => {
    $(".mi-pubv").textContent = T("Looking up…");
    const j = await (await fetch("/api/util/public-ip", { method: "POST" })).json();
    $(".mi-pubv").textContent = j.error ? j.error : T("Public IP of the server's internet connection: {ip}", { ip: j.ip });
  });
})();
