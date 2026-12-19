// QR Code Generator: links, text, Wi-Fi, email, phone and contacts. Rendered by the local server (segno).
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const TYPES = {
    url: [T("Link"), [["url", T("Link"), "url", "https://"]]],
    text: [T("Text"), [["text", T("Text"), "area", ""]]],
    wifi: [T("Wi-Fi"), [["ssid", T("Network name (SSID)"), "text", ""], ["pass", T("Password"), "text", ""],
      ["enc", T("Security"), "select", "WPA", [["WPA", "WPA/WPA2/WPA3"], ["WEP", "WEP"], ["nopass", T("None")]]], ["hidden", T("Hidden network"), "check", ""]]],
    email: [T("Email"), [["to", T("To"), "text", ""], ["subject", T("Subject"), "text", ""], ["body", T("Message"), "area", ""]]],
    phone: [T("Phone"), [["tel", T("Phone number"), "text", ""]]],
    sms: ["SMS", [["tel", T("Phone number"), "text", ""], ["body", T("Message"), "area", ""]]],
    vcard: [T("Contact"), [["first", T("First name"), "text", ""], ["last", T("Last name"), "text", ""], ["tel", T("Phone number"), "text", ""],
      ["email", T("Email"), "text", ""], ["org", T("Company"), "text", ""], ["site", T("Website"), "text", ""]]],
  };
  const st = { type: "url", f: {}, dark: "#000000", light: "#ffffff", transparent: false, ecc: "m", scale: 12, border: 4 };
  root.innerHTML = `
    <div class="qr-grid">
      <div class="card-panel">
        <div class="ik-chips qr-types">${Object.entries(TYPES).map(([k, [l]]) => `<button type="button" class="tab-btn" data-t="${k}">${l}</button>`).join("")}</div>
        <div class="qr-fields"></div>
        <h3>${T("Design")}</h3>
        <div class="ik-fields">
          <div class="opt"><label>${T("Color")}</label><input type="color" class="qr-dark" value="#000000"></div>
          <div class="opt"><label>${T("Background")}</label><input type="color" class="qr-light" value="#ffffff"></div>
          <div class="opt"><label>${T("Error correction")}</label><select class="qr-ecc"><option value="l">${T("Low (7 %)")}</option><option value="m" selected>${T("Medium (15 %)")}</option><option value="q">${T("Quartile (25 %)")}</option><option value="h">${T("High (30 %)")}</option></select></div>
          <div class="opt"><label>${T("Size")} <b class="qr-scale-v"></b></label><input type="range" min="4" max="40" value="12" class="qr-scale"></div>
        </div>
        <label class="check"><input type="checkbox" class="qr-tr"> ${T("Transparent background")}</label>
      </div>
      <div class="card-panel qr-out">
        <div class="qr-img"><img alt="QR code"></div>
        <p class="hint-line qr-info"></p>
        <div class="ik-chips"><button type="button" class="btn primary qr-png">${T("Download PNG")}</button><button type="button" class="btn ghost qr-svg">${T("Download SVG")}</button></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  function fields() {
    root.querySelectorAll(".qr-types .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.t === st.type));
    $(".qr-fields").innerHTML = TYPES[st.type][1].map(([k, l, type, def, choices]) => {
      const v = st.f[k] ?? def;
      if (type === "area") return `<div class="opt"><label>${l}</label><textarea data-k="${k}" rows="3">${K.esc(v)}</textarea></div>`;
      if (type === "check") return `<label class="check"><input type="checkbox" data-k="${k}" ${v ? "checked" : ""}> ${l}</label>`;
      if (type === "select") return `<div class="opt"><label>${l}</label><select data-k="${k}">${choices.map(([cv, cl]) => `<option value="${cv}" ${cv === v ? "selected" : ""}>${cl}</option>`).join("")}</select></div>`;
      return `<div class="opt"><label>${l}</label><input type="${type === "url" ? "url" : "text"}" data-k="${k}" value="${K.esc(v)}" ${type === "url" ? 'placeholder="https://"' : ""}></div>`;
    }).join("");
    $(".qr-fields").querySelectorAll("[data-k]").forEach(el => el.addEventListener("input", () => { st.f[el.dataset.k] = el.type === "checkbox" ? el.checked : el.value; render(); }));
    render();
  }
  const esc = s => String(s || "").replace(/([\\;,:"])/g, "\\$1");
  function payload() {
    const f = k => (st.f[k] ?? (TYPES[st.type][1].find(x => x[0] === k) || [])[3] ?? "");
    switch (st.type) {
      case "url": { const u = String(f("url")).trim(); return u === "https://" ? "" : u; }
      case "text": return f("text");
      case "wifi": return f("ssid") ? `WIFI:T:${f("enc")};S:${esc(f("ssid"))};${f("enc") !== "nopass" ? `P:${esc(f("pass"))};` : ""}${f("hidden") ? "H:true;" : ""};` : "";
      case "email": { const q = [f("subject") && `subject=${encodeURIComponent(f("subject"))}`, f("body") && `body=${encodeURIComponent(f("body"))}`].filter(Boolean).join("&"); return f("to") ? `mailto:${f("to")}${q ? "?" + q : ""}` : ""; }
      case "phone": return f("tel") ? `tel:${String(f("tel")).replace(/[^\d+]/g, "")}` : "";
      case "sms": return f("tel") ? `SMSTO:${String(f("tel")).replace(/[^\d+]/g, "")}:${f("body")}` : "";
      case "vcard": return (f("first") || f("last")) ? ["BEGIN:VCARD", "VERSION:3.0", `N:${f("last")};${f("first")};;;`, `FN:${`${f("first")} ${f("last")}`.trim()}`,
        f("org") && `ORG:${f("org")}`, f("tel") && `TEL;TYPE=CELL:${f("tel")}`, f("email") && `EMAIL:${f("email")}`, f("site") && `URL:${f("site")}`, "END:VCARD"].filter(Boolean).join("\n") : "";
    }
    return "";
  }
  function form(kind) {
    const fd = new FormData();
    fd.append("data", payload()); fd.append("kind", kind); fd.append("ecc", st.ecc); fd.append("scale", st.scale);
    fd.append("dark", st.dark); fd.append("light", st.transparent ? "transparent" : st.light); fd.append("border", st.border);
    return fd;
  }
  let timer, url;
  function render() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const img = $(".qr-img img");
      if (!payload()) { img.hidden = true; $(".qr-info").textContent = T("Fill in the fields to see your QR code."); return; }
      const r = await fetch("/api/qr", { method: "POST", body: form("png") });
      if (!r.ok) { img.hidden = true; $(".qr-info").textContent = (await r.json()).error; return; }
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(await r.blob());
      img.src = url; img.hidden = false;
      img.onload = () => { $(".qr-info").textContent = `${img.naturalWidth} × ${img.naturalHeight} px · ${payload().length} ${T("characters")}`; };
    }, 200);
  }
  async function dl(kind) {
    if (!payload()) return;
    const r = await fetch("/api/qr", { method: "POST", body: form(kind) });
    if (r.ok) window.Color.download(`qr-code.${kind}`, await r.blob());
  }
  root.querySelectorAll(".qr-types .tab-btn").forEach(b => b.addEventListener("click", () => { st.type = b.dataset.t; fields(); }));
  $(".qr-dark").addEventListener("input", e => { st.dark = e.target.value; render(); });
  $(".qr-light").addEventListener("input", e => { st.light = e.target.value; render(); });
  $(".qr-tr").addEventListener("change", e => { st.transparent = e.target.checked; render(); });
  $(".qr-ecc").addEventListener("change", e => { st.ecc = e.target.value; render(); });
  $(".qr-scale").addEventListener("input", e => { st.scale = +e.target.value; $(".qr-scale-v").textContent = st.scale; render(); });
  $(".qr-scale-v").textContent = st.scale;
  $(".qr-png").addEventListener("click", () => dl("png"));
  $(".qr-svg").addEventListener("click", () => dl("svg"));
  fields();
})();
