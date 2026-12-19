// Random Picker & Dice: pick names, shuffle, make teams, roll dice, flip coins. Secure random numbers.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const buf = new Uint32Array(1);
  const rand = n => { const lim = Math.floor(4294967296 / n) * n; let x; do { x = crypto.getRandomValues(buf)[0]; } while (x >= lim); return x % n; };
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  root.innerHTML = `
    <div class="card-panel cf-bar"><div class="ik-chips">
      <button type="button" class="tab-btn active" data-t="list">${T("Pick from a list")}</button><button type="button" class="tab-btn" data-t="dice">${T("Dice")}</button>
      <button type="button" class="tab-btn" data-t="coin">${T("Coin")}</button><button type="button" class="tab-btn" data-t="num">${T("Number")}</button></div></div>
    <div class="rp-pane" data-p="list"><div class="tx-grid">
      <div class="card-panel"><div class="opt"><label>${T("One entry per line")}</label><textarea class="tx-area rp-list" spellcheck="false"></textarea></div><small class="hint-line rp-cnt"></small></div>
      <div class="card-panel">
        <div class="rp-big rp-res">?</div>
        <div class="ik-chips"><button type="button" class="btn primary rp-pick">${T("Pick one")}</button><button type="button" class="btn ghost rp-shuf">${T("Shuffle")}</button>
          <button type="button" class="btn ghost rp-teams">${T("Make teams")}</button><input type="number" class="rp-tn" value="2" min="2" max="50" title="${T("Number of teams")}"></div>
        <label class="check"><input type="checkbox" class="rp-remove"> ${T("Remove the picked entry from the list")}</label>
        <div class="rp-out"></div>
      </div></div></div>
    <div class="rp-pane card-panel" data-p="dice" hidden>
      <div class="ik-chips"><label>${T("Dice")} <input type="number" class="rp-dn" value="2" min="1" max="20"></label><label>${T("Sides")} <select class="rp-ds">${[4, 6, 8, 10, 12, 20, 100].map(n => `<option${n === 6 ? " selected" : ""}>${n}</option>`).join("")}</select></label>
        <button type="button" class="btn primary rp-roll">${T("Roll")}</button></div>
      <div class="rp-dice"></div><div class="rp-sum hint-line"></div></div>
    <div class="rp-pane card-panel" data-p="coin" hidden><div class="rp-coin"><span>?</span></div><div class="ik-chips"><button type="button" class="btn primary rp-flip">${T("Flip")}</button></div><p class="hint-line rp-cstat"></p></div>
    <div class="rp-pane card-panel" data-p="num" hidden>
      <div class="ik-chips"><label>${T("From")} <input type="number" class="rp-a" value="1"></label><label>${T("to")} <input type="number" class="rp-b" value="100"></label><label>${T("How many")} <input type="number" class="rp-k" value="1" min="1" max="1000"></label>
        <label class="check"><input type="checkbox" class="rp-uniq" checked> ${T("No repeats")}</label><button type="button" class="btn primary rp-gen">${T("Generate")}</button></div>
      <div class="rp-big rp-nums">?</div></div>`;
  const $ = s => root.querySelector(s);
  const items = () => $(".rp-list").value.split("\n").map(s => s.trim()).filter(Boolean);
  $(".rp-list").value = localStorage.getItem("lw-picker") || ["Anna", "Ben", "Clara", "David", "Emma", "Felix"].join("\n");
  const cnt = () => { $(".rp-cnt").textContent = T("{n} entries", { n: items().length }); localStorage.setItem("lw-picker", $(".rp-list").value); };
  $(".rp-list").addEventListener("input", cnt); cnt();
  root.querySelectorAll("[data-t]").forEach(b => b.addEventListener("click", () => { root.querySelectorAll("[data-t]").forEach(x => x.classList.toggle("active", x === b)); root.querySelectorAll(".rp-pane").forEach(p => p.hidden = p.dataset.p !== b.dataset.t); }));
  $(".rp-pick").addEventListener("click", () => {
    const a = items(); if (!a.length) return; const res = $(".rp-res"); let n = 0; $(".rp-out").innerHTML = "";
    const final = a[rand(a.length)];
    const spin = () => { res.textContent = n < 14 ? a[rand(a.length)] : final; res.classList.toggle("spin", n < 14); if (n++ < 14) setTimeout(spin, 40 + n * 12); else if ($(".rp-remove").checked) { $(".rp-list").value = a.filter((x, i) => i !== a.indexOf(final)).join("\n"); cnt(); } };
    spin();
  });
  $(".rp-shuf").addEventListener("click", () => { const a = shuffle(items()); $(".rp-res").textContent = "🔀"; $(".rp-out").innerHTML = `<ol class="rp-ol">${a.map(x => `<li>${K.esc(x)}</li>`).join("")}</ol>`; });
  $(".rp-teams").addEventListener("click", () => {
    const a = shuffle(items()), n = Math.max(2, Math.min(a.length || 2, +$(".rp-tn").value || 2)), teams = Array.from({ length: n }, () => []);
    a.forEach((x, i) => teams[i % n].push(x)); $(".rp-res").textContent = "👥";
    $(".rp-out").innerHTML = `<div class="rp-teamgrid">${teams.map((t, i) => `<div class="rp-team"><b>${T("Team {n}", { n: i + 1 })}</b>${t.map(x => `<span>${K.esc(x)}</span>`).join("")}</div>`).join("")}</div>`;
  });
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  $(".rp-roll").addEventListener("click", () => {
    const n = Math.min(20, Math.max(1, +$(".rp-dn").value || 1)), s = +$(".rp-ds").value, v = Array.from({ length: n }, () => rand(s) + 1);
    $(".rp-dice").innerHTML = v.map(x => s === 6 ? `<div class="rp-die roll">${Array.from({ length: 9 }, (_, i) => `<i${PIPS[x].includes(i) ? ' class="on"' : ""}></i>`).join("")}</div>` : `<div class="rp-die num roll">${x}</div>`).join("");
    $(".rp-sum").textContent = n > 1 ? T("Total: {n}", { n: v.reduce((a, b) => a + b, 0) }) : "";
  });
  let heads = 0, tails = 0;
  $(".rp-flip").addEventListener("click", () => {
    const h = rand(2) === 0, c = $(".rp-coin"); c.classList.remove("flip"); void c.offsetWidth; c.classList.add("flip");
    setTimeout(() => { c.querySelector("span").textContent = h ? T("Heads") : T("Tails"); }, 300);
    h ? heads++ : tails++; $(".rp-cstat").textContent = `${T("Heads")}: ${heads} · ${T("Tails")}: ${tails}`;
  });
  $(".rp-gen").addEventListener("click", () => {
    let a = Math.round(+$(".rp-a").value), b = Math.round(+$(".rp-b").value); if (b < a) [a, b] = [b, a];
    const k = Math.min(1000, Math.max(1, +$(".rp-k").value || 1)), uniq = $(".rp-uniq").checked, span = b - a + 1;
    if (uniq && k > span) { $(".rp-nums").textContent = T("Only {n} different numbers exist in this range.", { n: span }); return; }
    const out = new Set(), arr = [];
    while (arr.length < k) { const x = a + rand(span); if (uniq) { if (out.has(x)) continue; out.add(x); } arr.push(x); }
    $(".rp-nums").textContent = arr.join(", ");
  });
})();
