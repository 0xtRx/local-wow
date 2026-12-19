// WireGuard Config Generator: server and client configs with keys and QR codes.
(() => {
  const { T, esc, post, zip, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><h3>${T("Server")}</h3>
      <div class="x-fields"><label>${T("Public address of the server (host or IP)")}<input type="text" class="wg-end" placeholder="vpn.example.com"></label>
        <label>${T("Port")}<input type="number" class="wg-port" value="51820"></label>
        <label>${T("VPN network")}<input type="text" class="wg-net" value="10.8.0.0/24"></label>
        <label>${T("Network interface for internet (NAT)")}<input type="text" class="wg-if" value="eth0"></label>
        <label class="wide">${T("Existing server private key (optional, else a new one is made)")}<input type="text" class="wg-spriv x-mono" spellcheck="false"></label></div>
      <h3>${T("Clients")}</h3>
      <div class="x-fields"><label class="wide">${T("Client names, one per line")}<textarea class="wg-peers" rows="4">laptop\nphone</textarea></label>
        <label>${T("Route through the VPN")}<select class="wg-route"><option value="all">${T("All traffic (0.0.0.0/0)")}</option><option value="lan">${T("Only the VPN and home network")}</option></select></label>
        <label class="wg-lan-l">${T("Home network")}<input type="text" class="wg-lan" value="192.168.1.0/24"></label>
        <label>DNS<input type="text" class="wg-dns" value="1.1.1.1"></label>
        <label>${T("Keepalive (seconds)")}<input type="number" class="wg-ka" value="25"></label>
        <label class="check"><input type="checkbox" class="wg-psk" checked> ${T("Preshared keys (extra protection)")}</label>
        <label class="check"><input type="checkbox" class="wg-v6"> ${T("Also route IPv6")}</label></div>
      <div class="x-row"><button type="button" class="btn primary wg-go">${T("Generate configs")}</button><button type="button" class="btn ghost wg-zip" disabled>${T("Download all as ZIP")}</button></div>
      <p class="hint-line">${T("Keys are created on the LocalWOW server and are not stored. Keep the private keys secret.")}</p><p class="sn-err wg-err"></p></div>
    <div class="wg-out x-stack"></div></div>`;
  const $ = s => root.querySelector(s);
  let files = [];
  const vis = () => { $(".wg-lan-l").hidden = $(".wg-route").value !== "lan"; };
  $(".wg-route").addEventListener("change", vis); vis();
  function ipAt(cidr, n) {
    const [ip, bits] = cidr.trim().split("/"), p = ip.split(".").map(Number);
    if (p.length !== 4 || p.some(x => isNaN(x) || x < 0 || x > 255) || !(+bits >= 8 && +bits <= 30)) throw new Error(T("The VPN network must look like 10.8.0.0/24."));
    const base = ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3], mask = (0xffffffff << (32 - bits)) >>> 0, v = ((base & mask) >>> 0) + n;
    if (n >= 2 ** (32 - bits) - 1) throw new Error(T("Too many clients for this network."));
    return [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255].join(".");
  }
  async function qr(text) {
    const fd = new FormData(); fd.append("data", text); fd.append("kind", "svg"); fd.append("scale", "6"); fd.append("border", "2");
    const r = await fetch("/api/qr", { method: "POST", body: fd });
    return r.ok ? await r.text() : "";
  }
  $(".wg-go").addEventListener("click", async () => {
    $(".wg-err").textContent = "";
    try {
      const names = $(".wg-peers").value.split("\n").map(s => s.trim().replace(/[^\w.-]+/g, "_")).filter(Boolean);
      if (!names.length) throw new Error(T("Add at least one client."));
      const end = $(".wg-end").value.trim();
      if (!end) throw new Error(T("Enter the public address of the server."));
      const net = $(".wg-net").value, bits = net.split("/")[1], port = +$(".wg-port").value || 51820, iface = $(".wg-if").value.trim() || "eth0";
      const k = await post("/api/x/wireguard-config/keys", { n: names.length + 1 });
      let server = k.keys[0];
      if ($(".wg-spriv").value.trim()) { const pub = await post("/api/x/wireguard-config/keys", { private: $(".wg-spriv").value.trim() }); server = { private: $(".wg-spriv").value.trim(), public: pub.public }; }
      const v6 = $(".wg-v6").checked, psk = $(".wg-psk").checked;
      const allowed = $(".wg-route").value === "all" ? "0.0.0.0/0" + (v6 ? ", ::/0" : "") : `${net.trim()}, ${$(".wg-lan").value.trim()}`;
      let srv = `# WireGuard server · LocalWOW\n[Interface]\nAddress = ${ipAt(net, 1)}/${bits}\nListenPort = ${port}\nPrivateKey = ${server.private}\n` +
        `PostUp = iptables -A FORWARD -i %i -j ACCEPT; iptables -A FORWARD -o %i -j ACCEPT; iptables -t nat -A POSTROUTING -o ${iface} -j MASQUERADE\n` +
        `PostDown = iptables -D FORWARD -i %i -j ACCEPT; iptables -D FORWARD -o %i -j ACCEPT; iptables -t nat -D POSTROUTING -o ${iface} -j MASQUERADE\n`;
      const peers = names.map((n, i) => {
        const key = k.keys[i + 1], ip = ipAt(net, i + 2);
        srv += `\n# ${n}\n[Peer]\nPublicKey = ${key.public}\n${psk ? `PresharedKey = ${key.psk}\n` : ""}AllowedIPs = ${ip}/32\n`;
        return { name: n, conf: `[Interface]\nPrivateKey = ${key.private}\nAddress = ${ip}/32\nDNS = ${$(".wg-dns").value.trim()}\n\n[Peer]\nPublicKey = ${server.public}\n${psk ? `PresharedKey = ${key.psk}\n` : ""}` +
          `Endpoint = ${end.includes(":") && !end.startsWith("[") ? end : `${end}:${port}`}\nAllowedIPs = ${allowed}\nPersistentKeepalive = ${+$(".wg-ka").value || 25}\n` };
      });
      files = [{ name: "wg0.conf", data: srv }, ...peers.map(p => ({ name: `${p.name}.conf`, data: p.conf }))];
      const qrs = await Promise.all(peers.map(p => qr(p.conf)));
      $(".wg-out").innerHTML = `<div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1;margin:0">wg0.conf · ${T("on the server")}</h3><button class="x-icon-btn" data-dl="0">${T("Download")}</button><button class="x-icon-btn" data-cp="0">${T("Copy")}</button></div>
        <pre class="code-out">${esc(srv)}</pre><p class="hint-line">${T("Save as /etc/wireguard/wg0.conf, enable IP forwarding (net.ipv4.ip_forward=1) and start with: systemctl enable --now wg-quick@wg0")}</p></div>
        ${peers.map((p, i) => `<div class="card-panel wg-peer"><div><div class="x-row"><h3 style="flex:1;margin:0">${esc(p.name)}.conf</h3><button class="x-icon-btn" data-dl="${i + 1}">${T("Download")}</button><button class="x-icon-btn" data-cp="${i + 1}">${T("Copy")}</button></div>
          <pre class="code-out">${esc(p.conf)}</pre></div><div class="wg-qr">${qrs[i]}<span class="x-faint">${T("Scan with the WireGuard app")}</span></div></div>`).join("")}`;
      $(".wg-zip").disabled = false;
    } catch (e) { $(".wg-err").textContent = e.message; }
  });
  root.addEventListener("click", e => {
    const t = e.target;
    if (t.dataset.dl) save(files[t.dataset.dl].name, new Blob([files[t.dataset.dl].data], { type: "text/plain" }));
    if (t.dataset.cp) window.Color.copy(files[t.dataset.cp].data);
  });
  $(".wg-zip").addEventListener("click", async () => save("wireguard-configs.zip", await zip(files)));
})();
