// Morse code and number-system translator, with Morse playback through the speakers.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  const M = { A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
    0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
    ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.", "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-", "+": ".-.-.", "-": "-....-", "_": "..--.-", '"': ".-..-.", "$": "...-..-", "@": ".--.-.",
    "Ä": ".-.-", "Ö": "---.", "Ü": "..--", "ß": "...--..", "CH": "----" };
  const R = Object.fromEntries(Object.entries(M).map(([k, v]) => [v, k]));
  root.innerHTML = `<div class="x-tabs mb-tabs"><button type="button" data-t="morse" class="active">${T("Morse code")}</button><button type="button" data-t="bin">${T("Binary & number systems")}</button></div>
    <div class="mb-morse x-split">
      <div class="card-panel x-stack"><label class="x-faint">${T("Text")}</label><textarea class="mb-text" rows="8">SOS Hello World</textarea></div>
      <div class="card-panel x-stack"><label class="x-faint">${T("Morse code")} <span>(${T("letters separated by spaces, words by /")})</span></label><textarea class="mb-code mono" rows="8"></textarea>
        <div class="x-row"><button type="button" class="btn primary mb-play">▶ ${T("Play")}</button><button type="button" class="btn ghost mb-stop">■ ${T("Stop")}</button>
          <label>${T("Speed")} <input type="number" class="mb-wpm" value="18" min="5" max="40" style="width:70px"> ${T("WPM")}</label>
          <label>${T("Tone")} <input type="number" class="mb-hz" value="650" min="200" max="1500" step="10" style="width:80px"> Hz</label>
          <button type="button" class="btn ghost mb-copy">${T("Copy")}</button></div>
        <div class="mb-lamp"></div></div></div>
    <div class="mb-bin x-stack" hidden>
      <div class="card-panel x-stack"><label class="x-faint">${T("Text")} (UTF-8)</label><textarea class="mb-btext" rows="4">Hi!</textarea>
        <div class="x-fields mb-enc"></div></div>
      <div class="card-panel x-stack"><h3 style="margin:0">${T("Number converter")}</h3><div class="x-fields mb-num">
        ${[["dec", T("Decimal"), 10], ["bin", T("Binary"), 2], ["oct", T("Octal"), 8], ["hex", T("Hexadecimal"), 16]].map(([k, l, b]) => `<label>${l}<input type="text" class="mono" data-base="${b}" data-k="${k}"></label>`).join("")}</div>
        <div class="x-faint mb-bits"></div></div></div>`;
  const $ = s => root.querySelector(s);
  const toMorse = t => t.toUpperCase().replace(/CH/g, "\u0001").split(/\s+/).filter(Boolean).map(w => [...w].map(c => c === "\u0001" ? M.CH : (M[c] || "")).filter(Boolean).join(" ")).join(" / ");
  const fromMorse = c => c.trim().split(/\s*[/|]\s*|\s{3,}/).map(w => w.split(/\s+/).map(x => R[x.replace(/·/g, ".").replace(/[−–—_]/g, "-")] || (x ? "�" : "")).join("")).join(" ");
  let lock = false;
  $(".mb-text").addEventListener("input", () => { if (lock) return; lock = true; $(".mb-code").value = toMorse($(".mb-text").value); lock = false; });
  $(".mb-code").addEventListener("input", () => { if (lock) return; lock = true; $(".mb-text").value = fromMorse($(".mb-code").value); lock = false; });
  $(".mb-code").value = toMorse($(".mb-text").value);
  $(".mb-copy").addEventListener("click", () => window.Color.copy($(".mb-code").value));
  let ctx = null, stopAt = 0, lampT = [];
  $(".mb-play").addEventListener("click", () => {
    stop();
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const unit = 1.2 / (+$(".mb-wpm").value || 18), osc = ctx.createOscillator(), g = ctx.createGain();
    osc.frequency.value = +$(".mb-hz").value || 650; g.gain.value = 0; osc.connect(g).connect(ctx.destination);
    let t = ctx.currentTime + .1; const t0 = t;
    const on = (len) => { g.gain.setTargetAtTime(.5, t, .004); g.gain.setTargetAtTime(0, t + len, .004);
      const a = (t - t0) * 1000, b = (t - t0 + len) * 1000; lampT.push(setTimeout(() => $(".mb-lamp").classList.add("on"), a + 100), setTimeout(() => $(".mb-lamp").classList.remove("on"), b + 100)); t += len + unit; };
    for (const ch of $(".mb-code").value.trim()) {
      if (ch === ".") on(unit); else if (ch === "-") on(unit * 3); else if (ch === " ") t += unit * 2; else if (ch === "/") t += unit * 2;
    }
    osc.start(); osc.stop(t + .1); stopAt = t;
  });
  function stop() { if (ctx) { ctx.close(); ctx = null; } lampT.forEach(clearTimeout); lampT = []; $(".mb-lamp").classList.remove("on"); }
  $(".mb-stop").addEventListener("click", stop);
  // binary text
  const encs = [["bin", T("Binary"), 2, 8], ["hex", T("Hexadecimal"), 16, 2], ["oct", T("Octal"), 8, 3], ["dec", T("Decimal"), 10, 0], ["b64", "Base64"]];
  $(".mb-enc").innerHTML = encs.map(([k, l]) => `<label style="grid-column:1/-1">${l}<textarea class="mono" rows="2" data-e="${k}"></textarea></label>`).join("");
  const bytesOf = s => new TextEncoder().encode(s);
  function encAll(skip) {
    const b = bytesOf($(".mb-btext").value);
    encs.forEach(([k, , base, pad]) => {
      if (k === skip) return;
      const el = root.querySelector(`[data-e="${k}"]`);
      el.value = k === "b64" ? btoa(String.fromCharCode(...b)) : [...b].map(x => x.toString(base).padStart(pad, "0")).join(" ");
    });
  }
  $(".mb-btext").addEventListener("input", () => encAll());
  root.querySelectorAll("[data-e]").forEach(el => el.addEventListener("input", () => {
    const k = el.dataset.e, e = encs.find(x => x[0] === k);
    try {
      let b;
      if (k === "b64") b = Uint8Array.from(atob(el.value.replace(/\s/g, "")), c => c.charCodeAt(0));
      else {
        let parts = el.value.trim().split(/[\s,]+/).filter(Boolean);
        if (parts.length === 1 && e[3] && parts[0].length > e[3]) parts = parts[0].match(new RegExp(`.{1,${e[3]}}`, "g"));
        b = Uint8Array.from(parts.map(p => { const n = parseInt(p, e[2]); if (isNaN(n) || n > 255) throw 0; return n; }));
      }
      $(".mb-btext").value = new TextDecoder().decode(b); el.classList.remove("bad"); encAll(k);
    } catch { el.classList.add("bad"); }
  }));
  encAll();
  // number converter (BigInt for big numbers)
  root.querySelectorAll(".mb-num input").forEach(el => el.addEventListener("input", () => {
    const base = +el.dataset.base, v = el.value.trim().replace(/[\s_]/g, "").replace(/^0[xbo]/i, "").toLowerCase();
    let n;
    try {
      if (!v) throw 0;
      const digits = "0123456789abcdef".slice(0, base);
      if (![...v.replace(/^-/, "")].every(c => digits.includes(c))) throw 0;
      const neg = v.startsWith("-");
      n = [...v.replace(/^-/, "")].reduce((a, c) => a * BigInt(base) + BigInt(digits.indexOf(c)), 0n);
      if (neg) n = -n;
      el.classList.remove("bad");
    } catch { el.classList.toggle("bad", !!v); return; }
    root.querySelectorAll(".mb-num input").forEach(o => { if (o !== el) o.value = n.toString(+o.dataset.base).toUpperCase(); });
    const bits = (n < 0n ? -n : n).toString(2).length;
    $(".mb-bits").textContent = T("{n} bits · fits in {t}", { n: bits, t: bits <= 8 ? "8 bit (1 byte)" : bits <= 16 ? "16 bit" : bits <= 32 ? "32 bit" : bits <= 64 ? "64 bit" : T("more than 64 bit") });
  }));
  const d = root.querySelector('[data-k="dec"]'); d.value = "2026"; d.dispatchEvent(new Event("input"));
  root.querySelector(".mb-tabs").addEventListener("click", e => {
    const b = e.target.closest("[data-t]"); if (!b) return;
    root.querySelectorAll(".mb-tabs button").forEach(x => x.classList.toggle("active", x === b));
    $(".mb-morse").hidden = b.dataset.t !== "morse"; $(".mb-bin").hidden = b.dataset.t !== "bin";
  });
})();
