// Guest Wi-Fi card: QR code plus network name and password in a printable design.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  const THEMES = { clean: ["#ffffff", "#202020", "#9bc139"], dark: ["#202020", "#f2f2f0", "#9bc139"], mint: ["#e8f7f2", "#16443a", "#1abc9c"], warm: ["#fff5e8", "#4a2c12", "#e8a07a"], night: ["#14213d", "#ffffff", "#fca311"] };
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack"><div class="x-fields">
      <label>${T("Network name (SSID)")}<input type="text" class="gw-ssid" value="${T("Guest network")}"></label>
      <label>${T("Password")}<div class="x-row"><input type="text" class="gw-pass" value="" style="flex:1"><button type="button" class="btn ghost small gw-gen" title="${T("New password")}">🎲</button></div></label>
      <label>${T("Security")}<select class="gw-enc"><option value="WPA">WPA / WPA2 / WPA3</option><option value="WEP">WEP</option><option value="nopass">${T("Open network (no password)")}</option></select></label>
      <label class="check"><input type="checkbox" class="gw-hid"> ${T("Hidden network")}</label>
      <label>${T("Heading")}<input type="text" class="gw-head" value="${T("Welcome! Join our Wi-Fi")}"></label>
      <label>${T("Small print (optional)")}<input type="text" class="gw-note" value="${T("Scan the code with your phone camera.")}"></label>
      <label>${T("Design")}<select class="gw-theme">${Object.keys(THEMES).map(k => `<option value="${k}">${T(k[0].toUpperCase() + k.slice(1))}</option>`).join("")}</select></label>
      <label>${T("Size")}<select class="gw-size"><option value="a6">A6 (${T("postcard")})</option><option value="card">${T("Business card")}</option><option value="a4">${T("A4 with 4 cards")}</option></select></label></div>
      <div class="x-row"><button type="button" class="btn primary gw-print">🖨 ${T("Print")}</button><button type="button" class="btn ghost gw-png">${T("Download PNG")}</button></div>
      <p class="x-faint" style="margin:0">${T("Tip: a separate guest network keeps visitors away from your own devices.")}</p></div>
    <div class="card-panel gw-prev"></div></div>`;
  const $ = s => root.querySelector(s);
  const escW = s => s.replace(/([\\;,:"])/g, "\\$1");
  let svg = "";
  $(".gw-pass").value = genPass();
  function genPass() { const w = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789", a = new Uint32Array(14); crypto.getRandomValues(a); return [...a].map(x => w[x % w.length]).join("").replace(/(.{4})(?=.)/g, "$1-"); }
  function card() {
    const [bg, fg, ac] = THEMES[$(".gw-theme").value], enc = $(".gw-enc").value;
    return `<div class="gw-card gw-s-${$(".gw-size").value}" style="--bg:${bg};--fg:${fg};--ac:${ac}"><div class="gw-wifi">📶</div><div class="gw-h">${esc($(".gw-head").value)}</div>
      <div class="gw-qr">${svg}</div><div class="gw-k">${T("Network")}</div><div class="gw-v">${esc($(".gw-ssid").value)}</div>
      ${enc !== "nopass" ? `<div class="gw-k">${T("Password")}</div><div class="gw-v mono">${esc($(".gw-pass").value)}</div>` : ""}<div class="gw-n">${esc($(".gw-note").value)}</div></div>`;
  }
  let t;
  function update() {
    clearTimeout(t);
    t = setTimeout(async () => {
      const enc = $(".gw-enc").value;
      const data = `WIFI:T:${enc};S:${escW($(".gw-ssid").value)};${enc !== "nopass" ? `P:${escW($(".gw-pass").value)};` : ""}${$(".gw-hid").checked ? "H:true;" : ""};`;
      const fd = new FormData(); fd.append("data", data); fd.append("kind", "svg"); fd.append("scale", "8"); fd.append("border", "1"); fd.append("dark", THEMES[$(".gw-theme").value][1]); fd.append("light", THEMES[$(".gw-theme").value][0]);
      const r = await fetch("/api/qr", { method: "POST", body: fd }); svg = r.ok ? await r.text() : "";
      $(".gw-prev").innerHTML = card();
    }, 200);
  }
  root.addEventListener("input", update); root.addEventListener("change", update);
  $(".gw-gen").addEventListener("click", () => { $(".gw-pass").value = genPass(); update(); });
  $(".gw-print").addEventListener("click", () => {
    const n = $(".gw-size").value === "a4" ? 4 : 1, css = [...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join("\n"); } catch { return ""; } }).join("\n");
    const w = window.open("", "_blank"); if (!w) { window.Color.toast(T("Allow pop-ups to print.")); return; }
    w.document.write(`<!doctype html><html><head><title>Wi-Fi</title><style>${css}@page{margin:10mm}body{background:#fff;margin:0}.gw-sheet{display:grid;grid-template-columns:repeat(${n > 1 ? 2 : 1},auto);gap:8mm;justify-content:center}</style></head><body><div class="gw-sheet">${card().repeat(n)}</div><script>setTimeout(()=>print(),300)<\/script></body></html>`); w.document.close();
  });
  $(".gw-png").addEventListener("click", async () => {
    const el = $(".gw-card"), W = el.offsetWidth * 3, H = el.offsetHeight * 3;
    const css = [...document.styleSheets].map(s => { try { return [...s.cssRules].filter(r => /gw-/.test(r.cssText)).map(r => r.cssText).join("\n"); } catch { return ""; } }).join("\n");
    const x = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject width="100%" height="100%" style="transform:scale(3);transform-origin:0 0"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css}</style>${el.outerHTML}</div></foreignObject></svg>`;
    const img = new Image(); img.onload = () => { const c = document.createElement("canvas"); c.width = W; c.height = H; c.getContext("2d").drawImage(img, 0, 0); c.toBlob(b => window.Color.download("wifi-card.png", b)); };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(x);
  });
  update();
})();
