// Speed Test: ping, download and upload between this browser and the LocalWOW server.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel st">
      <div class="st-gauges">
        <div class="st-g"><small>${T("Ping")}</small><b class="st-ping">–</b><span>ms</span><em class="st-jit"></em></div>
        <div class="st-g"><small>${T("Download")}</small><b class="st-down">–</b><span>Mbit/s</span></div>
        <div class="st-g"><small>${T("Upload")}</small><b class="st-up">–</b><span>Mbit/s</span></div>
      </div>
      <div class="st-bar"><i></i></div>
      <div class="ik-chips st-ctl"><button type="button" class="btn primary st-go">${T("Start test")}</button>
        <label>${T("Test size")} <select class="st-size"><option value="25">25 MB</option><option value="100" selected>100 MB</option><option value="250">250 MB</option><option value="500">500 MB</option></select></label></div>
      <p class="hint-line">${T("Measures the connection between this device and the server, not your internet speed. Good for testing Wi-Fi, cables and switches.")}</p>
    </div>
    <div class="card-panel st-hist-w" hidden><h3>${T("Results")}</h3><table class="vm-table st-hist"></table></div>`;
  const $ = s => root.querySelector(s);
  const bar = p => $(".st-bar i").style.width = (p * 100).toFixed(1) + "%";
  const hist = JSON.parse(localStorage.getItem("lw-speed") || "[]");
  function showHist() {
    $(".st-hist-w").hidden = !hist.length;
    $(".st-hist").innerHTML = `<tr><th>${T("Time")}</th><th>${T("Ping")}</th><th>${T("Download")}</th><th>${T("Upload")}</th></tr>` + hist.slice(0, 10).map(h => `<tr><td>${new Date(h.t).toLocaleString()}</td><td>${h.ping} ms</td><td>${h.down} Mbit/s</td><td>${h.up} Mbit/s</td></tr>`).join("");
  }
  async function ping() {
    const xs = [];
    for (let i = 0; i < 12; i++) { const t = performance.now(); await fetch("/api/speed/ping?" + Math.random(), { cache: "no-store" }); xs.push(performance.now() - t); }
    xs.shift(); xs.sort((a, b) => a - b); const m = xs[Math.floor(xs.length / 2)];
    const jit = xs.slice(1).reduce((s, x, i) => s + Math.abs(x - xs[i]), 0) / (xs.length - 1);
    return { m, jit };
  }
  async function down(mb) {
    const r = await fetch(`/api/speed/down?mb=${mb}&r=${Math.random()}`, { cache: "no-store" }), rd = r.body.getReader();
    let n = 0; const t0 = performance.now(), total = mb * 1048576;
    for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; bar(n / total * .5); $(".st-down").textContent = (n * 8 / ((performance.now() - t0) / 1000) / 1e6).toFixed(0); }
    return n * 8 / ((performance.now() - t0) / 1000) / 1e6;
  }
  function up(mb) {
    return new Promise((res, rej) => {
      const chunk = new Uint8Array(1048576); for (let i = 0; i < chunk.length; i += 65536) crypto.getRandomValues(chunk.subarray(i, i + 65536));
      const blob = new Blob(Array(mb).fill(chunk)), x = new XMLHttpRequest(); let t0 = 0;
      x.upload.onloadstart = () => t0 = performance.now();
      x.upload.onprogress = e => { bar(.5 + e.loaded / e.total * .5); if (t0 && performance.now() - t0 > 200) $(".st-up").textContent = (e.loaded * 8 / ((performance.now() - t0) / 1000) / 1e6).toFixed(0); };
      x.onload = () => res(blob.size * 8 / ((performance.now() - t0) / 1000) / 1e6); x.onerror = rej;
      x.open("POST", "/api/speed/up"); t0 = performance.now(); x.send(blob);
    });
  }
  $(".st-go").addEventListener("click", async () => {
    const b = $(".st-go"); b.disabled = true; ["ping", "down", "up"].forEach(k => $(".st-" + k).textContent = "–"); $(".st-jit").textContent = ""; bar(0);
    try {
      const mb = +$(".st-size").value;
      b.textContent = T("Ping…"); const p = await ping(); $(".st-ping").textContent = p.m.toFixed(1); $(".st-jit").textContent = T("Jitter {n} ms", { n: p.jit.toFixed(1) });
      b.textContent = T("Download…"); const d = await down(mb); $(".st-down").textContent = d.toFixed(0);
      b.textContent = T("Upload…"); const u = await up(Math.min(mb, 200)); $(".st-up").textContent = u.toFixed(0);
      hist.unshift({ t: Date.now(), ping: +p.m.toFixed(1), down: Math.round(d), up: Math.round(u) }); localStorage.setItem("lw-speed", JSON.stringify(hist.slice(0, 20))); showHist();
    } catch (e) { window.Color.toast(T("The test failed: {e}", { e: e.message || e })); }
    finally { b.disabled = false; b.textContent = T("Start test"); bar(1); }
  });
  showHist();
})();
