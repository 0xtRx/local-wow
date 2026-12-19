// UUID Generator: v4 (random), v7 (time-ordered) and ULID, in bulk.
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <div class="ik-chips uu-v">${[["v4", "UUID v4"], ["v7", "UUID v7"], ["ulid", "ULID"]].map(([v, l]) => `<button type="button" class="tab-btn" data-v="${v}">${l}</button>`).join("")}</div>
        <p class="hint-line uu-help"></p>
        <div class="ik-fields"><div class="opt"><label>${T("How many")}</label><input type="number" class="uu-n" value="10" min="1" max="10000"></div></div>
        <div class="ik-checks"><label class="check"><input type="checkbox" class="uu-up"> ${T("Uppercase")}</label>
          <label class="check"><input type="checkbox" class="uu-dash" checked> ${T("With dashes")}</label>
          <label class="check"><input type="checkbox" class="uu-braces"> ${T("With braces {…}")}</label></div>
        <div class="ik-chips"><button type="button" class="btn primary uu-go">${T("Generate new")}</button><button type="button" class="btn ghost uu-copy">${T("Copy all")}</button>
          <button type="button" class="btn ghost uu-dl">${T("Download")}</button></div>
      </div>
      <div class="card-panel"><textarea class="tx-area uu-out" readonly spellcheck="false"></textarea></div>
    </div>`;
  const $ = s => root.querySelector(s);
  let v = "v4";
  const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  function v4() { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; return hex(b); }
  function v7() {
    const b = crypto.getRandomValues(new Uint8Array(16)), ms = Date.now();
    for (let i = 0; i < 6; i++) b[i] = Math.floor(ms / 2 ** (8 * (5 - i))) & 0xff;
    b[6] = (b[6] & 0x0f) | 0x70; b[8] = (b[8] & 0x3f) | 0x80; return hex(b);
  }
  const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  function ulid() {
    let ms = Date.now(), t = "";
    for (let i = 0; i < 10; i++) { t = B32[ms % 32] + t; ms = Math.floor(ms / 32); }
    const r = crypto.getRandomValues(new Uint8Array(16));
    return t + [...r].map(x => B32[x % 32]).join("");
  }
  function fmt(h) {
    let s = $(".uu-dash").checked ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : h;
    if ($(".uu-up").checked) s = s.toUpperCase();
    return $(".uu-braces").checked ? `{${s}}` : s;
  }
  function gen() {
    root.querySelectorAll(".uu-v .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.v === v));
    $(".uu-help").textContent = { v4: T("Random. The usual choice."), v7: T("Starts with the time, so they sort by creation time. Good for database keys."), ulid: T("26 characters, sortable by time, no dashes.") }[v];
    root.querySelectorAll(".uu-dash, .uu-braces").forEach(c => { c.closest("label").hidden = v === "ulid"; });
    const n = Math.max(1, Math.min(10000, +$(".uu-n").value || 1));
    $(".uu-out").value = Array.from({ length: n }, () => v === "ulid" ? ($(".uu-up").checked ? ulid() : ulid().toLowerCase()) : fmt(v === "v7" ? v7() : v4())).join("\n");
  }
  root.querySelectorAll(".uu-v .tab-btn").forEach(b => b.addEventListener("click", () => { v = b.dataset.v; gen(); }));
  [".uu-n", ".uu-up", ".uu-dash", ".uu-braces"].forEach(s => $(s).addEventListener("input", gen));
  $(".uu-go").addEventListener("click", gen);
  $(".uu-copy").addEventListener("click", e => window.Color.copy($(".uu-out").value, e.target));
  $(".uu-dl").addEventListener("click", () => window.Color.download(`${v}.txt`, $(".uu-out").value));
  gen();
})();
