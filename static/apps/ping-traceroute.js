// Ping & Traceroute: streams the output of ping, TCP ping or traceroute from the server.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack">
      <div class="x-row"><input type="text" class="fn-big pt-host" placeholder="example.com / 192.168.1.1" spellcheck="false" style="flex:1"><button type="button" class="btn primary pt-go">${T("Start")}</button></div>
      <div class="x-row"><div class="x-tabs"><button type="button" class="tab-btn active" data-m="ping">Ping</button><button type="button" class="tab-btn" data-m="tcp">${T("TCP ping")}</button><button type="button" class="tab-btn" data-m="traceroute">Traceroute</button></div>
        <label class="x-lbl pt-count-l">${T("Count")} <input type="number" class="pt-count" value="4" min="1" max="50" style="width:80px"></label>
        <label class="x-lbl pt-port-l" hidden>${T("Port")} <input type="number" class="pt-port" value="443" min="1" max="65535" style="width:100px"></label></div>
      <p class="hint-line">${T("Runs on the LocalWOW server. TCP ping works where ICMP is blocked, e.g. to check a web server or SSH.")}</p></div>
    <div class="card-panel x-stack pt-out" hidden><div class="x-stats pt-stats"></div><pre class="x-term pt-term"></pre></div></div>`;
  const $ = s => root.querySelector(s);
  let mode = "ping", ctrl = null;
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => {
    mode = b.dataset.m; root.querySelectorAll("[data-m]").forEach(x => x.classList.toggle("active", x === b));
    $(".pt-port-l").hidden = mode !== "tcp"; $(".pt-count-l").hidden = mode === "traceroute";
  }));
  function stats(text) {
    const times = [...text.matchAll(/time[=<]([\d.]+)\s*ms|connected in ([\d.]+) ms/g)].map(m => +(m[1] || m[2]));
    const loss = /(\d+(?:\.\d+)?)% packet loss/.exec(text);
    if (mode === "traceroute") { const hops = text.trim().split("\n").filter(l => /^\s*\d+\s/.test(l)).length; $(".pt-stats").innerHTML = `<div class="x-stat"><b>${hops}</b><span>${T("hops")}</span></div>`; return; }
    if (!times.length) { $(".pt-stats").innerHTML = ""; return; }
    const avg = times.reduce((a, b) => a + b) / times.length;
    $(".pt-stats").innerHTML = [[times.length, T("replies")], [Math.min(...times).toFixed(1) + " ms", "min"], [avg.toFixed(1) + " ms", T("average")], [Math.max(...times).toFixed(1) + " ms", "max"],
      ...(loss ? [[loss[1] + " %", T("packet loss")]] : [])].map(([b, s]) => `<div class="x-stat"><b>${b}</b><span>${s}</span></div>`).join("");
  }
  async function go() {
    if (ctrl) { ctrl.abort(); return; }
    const host = $(".pt-host").value.trim();
    if (!host) return;
    $(".pt-out").hidden = false; $(".pt-term").textContent = ""; $(".pt-stats").innerHTML = "";
    ctrl = new AbortController(); $(".pt-go").textContent = T("Stop");
    let text = "";
    try {
      const r = await fetch(`/api/x/ping-traceroute/run?host=${encodeURIComponent(host)}&mode=${mode}&count=${$(".pt-count").value}&port=${$(".pt-port").value}`, { signal: ctrl.signal });
      const reader = r.body.getReader(), dec = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        text += dec.decode(value, { stream: true });
        $(".pt-term").textContent = text; $(".pt-term").scrollTop = 1e9; stats(text);
      }
    } catch (e) { if (e.name !== "AbortError") $(".pt-term").textContent += "\n" + e.message; }
    finally { ctrl = null; $(".pt-go").textContent = T("Start"); }
  }
  $(".pt-go").addEventListener("click", go);
  $(".pt-host").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
})();
