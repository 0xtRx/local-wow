// Regex Tester: live highlighting, groups, replace preview (JavaScript flavor).
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const st = JSON.parse(localStorage.getItem("lw-rx") || "null") || {
    pattern: "(?<user>[\\w.+-]+)@(?<domain>[\\w-]+\\.[\\w.]+)", flags: "g",
    text: "Contact: anna@example.com, bob.smith@mail.example.org\nNot an email: hello@ world", replace: "$<user> at $<domain>",
  };
  const CHEAT = [[".", T("any character")], ["\\d \\w \\s", T("digit, word char, whitespace")], ["[abc] [^abc]", T("one of / none of")], ["^ $", T("start / end (of line with m)")],
    ["a* a+ a?", T("0+, 1+, 0 or 1")], ["a{2,5}", T("2 to 5 times")], ["(…) (?<name>…)", T("group / named group")], ["(?:…)", T("group without capture")],
    ["a|b", T("a or b")], ["(?=…) (?!…)", T("followed / not followed by")], ["\\b", T("word boundary")]];
  root.innerHTML = `
    <div class="card-panel rx-top">
      <div class="rx-pat"><span>/</span><input type="text" class="rx-p" spellcheck="false"><span>/</span><input type="text" class="rx-f" spellcheck="false" maxlength="7"></div>
      <div class="ik-chips rx-flags">${[["g", T("all matches")], ["i", T("ignore case")], ["m", T("multiline")], ["s", T("dot matches newline")], ["u", "unicode"]]
        .map(([f, l]) => `<label class="check"><input type="checkbox" data-f="${f}"> <code>${f}</code> ${l}</label>`).join("")}</div>
      <p class="rx-err error-line" hidden></p>
    </div>
    <div class="rx-grid">
      <div class="card-panel"><h3>${T("Test text")}</h3>
        <div class="rx-edit"><div class="rx-hl" aria-hidden="true"></div><textarea class="rx-t" spellcheck="false"></textarea></div>
        <h3>${T("Replace with")}</h3><input type="text" class="cp-input rx-r" spellcheck="false">
        <small class="hint-line">${T("Use $1, $2 or $<name> for groups, $& for the whole match.")}</small>
        <h3>${T("Result")}</h3><pre class="rx-res"></pre>
        <div class="ik-chips"><button type="button" class="btn small ghost rx-copy">${T("Copy result")}</button></div>
      </div>
      <div class="card-panel"><h3 class="rx-count"></h3><div class="rx-matches"></div>
        <h3>${T("Cheat sheet")}</h3><table class="vm-table rx-cheat">${CHEAT.map(([a, b]) => `<tr><th><code>${K.esc(a)}</code></th><td>${b}</td></tr>`).join("")}</table></div>
    </div>`;
  const $ = s => root.querySelector(s);
  $(".rx-p").value = st.pattern; $(".rx-f").value = st.flags; $(".rx-t").value = st.text; $(".rx-r").value = st.replace;
  function run() {
    Object.assign(st, { pattern: $(".rx-p").value, flags: $(".rx-f").value, text: $(".rx-t").value, replace: $(".rx-r").value });
    localStorage.setItem("lw-rx", JSON.stringify(st));
    root.querySelectorAll("[data-f]").forEach(c => { c.checked = st.flags.includes(c.dataset.f); });
    const err = $(".rx-err");
    let rx;
    try { rx = new RegExp(st.pattern, st.flags.includes("g") ? st.flags : st.flags + "g"); err.hidden = true; }
    catch (e) { err.hidden = false; err.textContent = e.message; $(".rx-hl").innerHTML = K.esc(st.text) + "\n"; $(".rx-matches").innerHTML = ""; $(".rx-count").textContent = ""; $(".rx-res").textContent = ""; return; }
    const ms = [];
    if (st.pattern) for (const m of st.text.matchAll(rx)) { ms.push(m); if (ms.length >= 5000 || (!st.flags.includes("g") && ms.length)) break; }
    let html = "", last = 0;
    ms.forEach((m, i) => { if (!m[0].length) return; html += K.esc(st.text.slice(last, m.index)) + `<mark class="c${i % 2}">${K.esc(m[0])}</mark>`; last = m.index + m[0].length; });
    $(".rx-hl").innerHTML = html + K.esc(st.text.slice(last)) + "\n";
    $(".rx-count").textContent = T("{n} matches", { n: ms.length });
    $(".rx-matches").innerHTML = ms.slice(0, 200).map((m, i) => `<div class="rx-m"><b>#${i + 1}</b> <code>${K.esc(m[0]) || "∅"}</code> <small>@${m.index}</small>
      ${m.length > 1 ? `<div class="rx-g">${m.slice(1).map((g, j) => {
        const name = m.groups ? Object.keys(m.groups).find(k => m.groups[k] === g) : null;
        return `<span>${name ? K.esc(name) : j + 1}: <code>${g == null ? "–" : K.esc(g)}</code></span>`;
      }).join("")}</div>` : ""}</div>`).join("");
    try { $(".rx-res").textContent = st.text.replace(new RegExp(st.pattern, st.flags), st.replace); } catch (_) { $(".rx-res").textContent = ""; }
  }
  const sync = () => { $(".rx-hl").scrollTop = $(".rx-t").scrollTop; };
  [".rx-p", ".rx-f", ".rx-t", ".rx-r"].forEach(s => $(s).addEventListener("input", run));
  $(".rx-t").addEventListener("scroll", sync);
  root.querySelectorAll("[data-f]").forEach(c => c.addEventListener("change", () => {
    const f = c.dataset.f; let fl = $(".rx-f").value.replace(f, ""); if (c.checked) fl += f;
    $(".rx-f").value = [..."gimsuy"].filter(x => fl.includes(x)).join(""); run();
  }));
  $(".rx-copy").addEventListener("click", e => window.Color.copy($(".rx-res").textContent, e.target));
  run();
})();
