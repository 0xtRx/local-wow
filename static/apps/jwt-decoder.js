// JWT Decoder: header, payload, time claims; optional HMAC signature check (Web Crypto).
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  const SAMPLE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkxvY2FsV09XIiwiaWF0IjoxNzY2MDUwMDAwLCJleHAiOjE5MDAwMDAwMDB9.8X56M6bRhb7xGNvKPlvsbRsXkBm7ewSAPO_OvqQ073U"; // secret: localwow-secret
  root.innerHTML = `
    <div class="card-panel"><div class="opt"><label>${T("Token")}</label><textarea class="cp-input jw-in" rows="4" spellcheck="false"></textarea></div>
      <div class="opt"><label>${T("Secret for signature check (optional, HS256/384/512)")}</label><input type="text" class="cp-input jw-secret" spellcheck="false" placeholder="localwow-secret"></div>
      <p class="jw-status"></p></div>
    <div class="jw-grid"><div class="card-panel"><h3>${T("Header")}</h3><pre class="jw-h"></pre></div>
      <div class="card-panel"><h3>${T("Payload")}</h3><pre class="jw-p"></pre><div class="jw-claims"></div></div></div>
    <p class="hint-line">${T("Decoded in your browser. The token is not sent anywhere.")}</p>`;
  const $ = s => root.querySelector(s);
  $(".jw-in").value = localStorage.getItem("lw-jwt") || SAMPLE;
  const b64 = s => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
  const json = s => JSON.parse(new TextDecoder().decode(b64(s)));
  const pretty = o => K.esc(JSON.stringify(o, null, 2));
  async function run() {
    const tok = $(".jw-in").value.trim().replace(/^Bearer\s+/i, "");
    localStorage.setItem("lw-jwt", tok);
    const st = $(".jw-status");
    const parts = tok.split(".");
    $(".jw-h").innerHTML = $(".jw-p").innerHTML = $(".jw-claims").innerHTML = "";
    if (!tok) { st.textContent = ""; return; }
    let h, p;
    try { if (parts.length !== 3) throw 0; h = json(parts[0]); p = json(parts[1]); }
    catch (_) { st.className = "jw-status error-line"; st.textContent = T("This is not a valid JWT (it needs three Base64URL parts separated by dots)."); return; }
    $(".jw-h").innerHTML = pretty(h); $(".jw-p").innerHTML = pretty(p);
    const now = Date.now() / 1000;
    const claims = [["iat", T("Issued")], ["nbf", T("Valid from")], ["exp", T("Expires")]].filter(([k]) => typeof p[k] === "number");
    $(".jw-claims").innerHTML = claims.map(([k, l]) => `<div class="jw-c"><b>${l} (${k})</b><span>${new Date(p[k] * 1000).toLocaleString(lang)}</span></div>`).join("");
    const msgs = [];
    let ok = true;
    if (typeof p.exp === "number" && p.exp < now) { msgs.push(T("Expired")); ok = false; }
    if (typeof p.nbf === "number" && p.nbf > now) { msgs.push(T("Not valid yet")); ok = false; }
    if (ok && typeof p.exp === "number") msgs.push(T("Valid for {x} more", { x: dur(p.exp - now) }));
    const secret = $(".jw-secret").value;
    if (secret) {
      const alg = { HS256: "SHA-256", HS384: "SHA-384", HS512: "SHA-512" }[h.alg];
      if (!alg) msgs.push(T("Signature check only works for HS256/384/512."));
      else if (!crypto.subtle) msgs.push(T("Signature check needs https or localhost."));
      else {
        const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: alg }, false, ["verify"]);
        const good = await crypto.subtle.verify("HMAC", key, b64(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
        msgs.push(good ? T("✓ Signature valid") : T("✗ Signature invalid")); if (!good) ok = false;
      }
    }
    st.className = "jw-status " + (ok ? "ok" : "bad");
    st.textContent = `${h.alg || "?"} · ${msgs.join(" · ") || T("Decoded")}`;
  }
  function dur(s) { const d = Math.floor(s / 86400), hh = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} d ${hh} h` : hh ? `${hh} h ${m} min` : `${m} min`; }
  $(".jw-in").addEventListener("input", run); $(".jw-secret").addEventListener("input", run);
  run();
})();
