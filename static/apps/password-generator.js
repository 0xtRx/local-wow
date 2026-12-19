// Password Generator: crypto.getRandomValues with rejection sampling (no modulo bias).
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const SETS = { lower: "abcdefghijklmnopqrstuvwxyz", upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", digits: "0123456789", symbols: "!@#$%^&*()-_=+[]{};:,.<>/?~" };
  const AMBIG = /[Il1O0o|`'"]/g;
  const st = JSON.parse(localStorage.getItem("lw-pw") || "null") || { len: 20, lower: true, upper: true, digits: true, symbols: true, ambig: false, count: 5 };
  root.innerHTML = `
    <div class="fn-grid">
      <div class="card-panel">
        <div class="opt"><label>${T("Length")} <b class="pw-len-v"></b></label><input type="range" min="6" max="128" class="pw-len"></div>
        <div class="ik-checks">
          <label class="check"><input type="checkbox" data-k="lower"> a–z</label><label class="check"><input type="checkbox" data-k="upper"> A–Z</label>
          <label class="check"><input type="checkbox" data-k="digits"> 0–9</label><label class="check"><input type="checkbox" data-k="symbols"> !@#$…</label>
          <label class="check"><input type="checkbox" data-k="ambig"> ${T("Avoid look-alikes (l, 1, O, 0)")}</label>
        </div>
        <div class="opt"><label>${T("How many")}</label><select class="pw-count">${[1, 5, 10, 20].map(n => `<option>${n}</option>`).join("")}</select></div>
        <button type="button" class="btn primary pw-go">${T("Generate new")}</button>
      </div>
      <div class="card-panel">
        <div class="pw-strength"><div class="pw-meter"><i></i></div><span class="pw-label"></span></div>
        <div class="pw-list"></div>
        <p class="hint-line">${T("Generated in your browser. Nothing is sent or saved.")}</p>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  function randInt(n) { // uniform 0..n-1
    const max = Math.floor(0x100000000 / n) * n, buf = new Uint32Array(1);
    do crypto.getRandomValues(buf); while (buf[0] >= max);
    return buf[0] % n;
  }
  function make() {
    const sets = ["lower", "upper", "digits", "symbols"].filter(k => st[k]).map(k => st.ambig ? SETS[k].replace(AMBIG, "") : SETS[k]);
    if (!sets.length) return "";
    const all = sets.join("");
    // one character from every chosen set, the rest from all, then shuffle
    const chars = sets.map(s => s[randInt(s.length)]);
    while (chars.length < st.len) chars.push(all[randInt(all.length)]);
    for (let i = chars.length - 1; i > 0; i--) { const j = randInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
    return chars.slice(0, st.len).join("");
  }
  function gen() {
    localStorage.setItem("lw-pw", JSON.stringify(st));
    $(".pw-len").value = st.len; $(".pw-len-v").textContent = st.len; $(".pw-count").value = st.count;
    root.querySelectorAll("[data-k]").forEach(c => { c.checked = !!st[c.dataset.k]; });
    const pool = ["lower", "upper", "digits", "symbols"].filter(k => st[k]).reduce((a, k) => a + (st.ambig ? SETS[k].replace(AMBIG, "") : SETS[k]).length, 0);
    const bits = pool ? Math.round(st.len * Math.log2(pool)) : 0;
    const [lvl, label] = bits < 40 ? [1, T("Weak")] : bits < 64 ? [2, T("Okay")] : bits < 100 ? [3, T("Strong")] : [4, T("Very strong")];
    $(".pw-meter i").style.width = `${Math.min(100, bits / 1.28)}%`;
    $(".pw-meter").dataset.l = lvl;
    $(".pw-label").textContent = `${label} · ${bits} ${T("bits")}`;
    $(".pw-list").innerHTML = Array.from({ length: st.count }, () => make()).map(p => `<div class="pw-item"><code>${K.esc(p)}</code><button type="button" class="btn small ghost">${T("Copy")}</button></div>`).join("")
      || `<p class="hint-line">${T("Pick at least one character type.")}</p>`;
    root.querySelectorAll(".pw-item button").forEach(b => b.addEventListener("click", () => window.Color.copy(b.previousElementSibling.textContent, b)));
  }
  $(".pw-len").addEventListener("input", e => { st.len = +e.target.value; gen(); });
  $(".pw-count").addEventListener("change", e => { st.count = +e.target.value; gen(); });
  root.querySelectorAll("[data-k]").forEach(c => c.addEventListener("change", () => { st[c.dataset.k] = c.checked; gen(); }));
  $(".pw-go").addEventListener("click", gen);
  gen();
})();
