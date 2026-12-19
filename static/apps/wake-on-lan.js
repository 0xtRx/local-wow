// Wake-on-LAN: the server sends the magic packet. Devices are saved in this browser.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <h3>${T("Wake a device")}</h3>
        <div class="ik-fields">
          <div class="opt"><label>${T("Name")}</label><input type="text" class="wl-name" placeholder="${T("e.g. Gaming PC")}"></div>
          <div class="opt"><label>${T("MAC address")}</label><input type="text" class="wl-mac" placeholder="AA:BB:CC:DD:EE:FF" spellcheck="false"></div>
          <div class="opt"><label>${T("Broadcast address")}</label><input type="text" class="wl-bc" value="255.255.255.255" spellcheck="false"></div>
          <div class="opt"><label>${T("Port")}</label><select class="wl-port"><option>9</option><option>7</option></select></div>
        </div>
        <div class="ik-chips"><button type="button" class="btn primary wl-wake">${T("Wake up")}</button><button type="button" class="btn ghost wl-save">${T("Save device")}</button></div>
        <p class="sn-err wl-err"></p>
        <p class="hint-line">${T("The device must support Wake-on-LAN (BIOS and network card) and be connected by cable. In Docker, the container needs network_mode: host for the packet to reach your LAN.")}</p>
      </div>
      <div class="card-panel"><h3>${T("Saved devices")}</h3><div class="wl-list"></div></div>
    </div>`;
  const $ = s => root.querySelector(s);
  let devs = JSON.parse(localStorage.getItem("lw-wol") || "[]");
  const save = () => localStorage.setItem("lw-wol", JSON.stringify(devs));
  async function wake(d, btn) {
    $(".wl-err").textContent = "";
    const fd = new FormData(); fd.append("mac", d.mac); fd.append("broadcast", d.bc || ""); fd.append("port", d.port || 9);
    const j = await (await fetch("/api/util/wol", { method: "POST", body: fd })).json();
    if (j.error) { $(".wl-err").textContent = j.error; return; }
    window.Color.toast(T("Magic packet sent to {mac}", { mac: j.mac }));
    if (btn) { btn.classList.add("sent"); setTimeout(() => btn.classList.remove("sent"), 1500); }
  }
  const form = () => ({ name: $(".wl-name").value.trim() || $(".wl-mac").value.trim(), mac: $(".wl-mac").value.trim(), bc: $(".wl-bc").value.trim(), port: +$(".wl-port").value });
  function list() {
    $(".wl-list").innerHTML = devs.length ? devs.map((d, i) => `<div class="wl-dev"><div><b>${K.esc(d.name)}</b><small>${K.esc(d.mac)}${d.bc && d.bc !== "255.255.255.255" ? " · " + K.esc(d.bc) : ""}</small></div><span class="md-sp"></span>
      <button type="button" class="btn small primary" data-w="${i}">⏻ ${T("Wake")}</button><button type="button" class="btn small ghost" data-e="${i}">${T("Edit")}</button><button type="button" class="btn small ghost" data-x="${i}">✕</button></div>`).join("")
      : `<p class="hint-line">${T("No devices saved yet.")}</p>`;
    root.querySelectorAll("[data-w]").forEach(b => b.addEventListener("click", () => wake(devs[b.dataset.w], b)));
    root.querySelectorAll("[data-e]").forEach(b => b.addEventListener("click", () => { const d = devs[b.dataset.e]; $(".wl-name").value = d.name; $(".wl-mac").value = d.mac; $(".wl-bc").value = d.bc || "255.255.255.255"; $(".wl-port").value = d.port || 9; }));
    root.querySelectorAll("[data-x]").forEach(b => b.addEventListener("click", () => { devs.splice(+b.dataset.x, 1); save(); list(); }));
  }
  $(".wl-wake").addEventListener("click", () => wake(form()));
  $(".wl-save").addEventListener("click", () => {
    const d = form(); if (!/^([0-9a-f]{2}[:-]?){5}[0-9a-f]{2}$/i.test(d.mac.replace(/[.\s]/g, ""))) { $(".wl-err").textContent = T("Enter a valid MAC address."); return; }
    const i = devs.findIndex(x => x.mac.toLowerCase() === d.mac.toLowerCase()); if (i >= 0) devs[i] = d; else devs.push(d); save(); list();
  });
  list();
})();
