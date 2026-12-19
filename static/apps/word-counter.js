// Word & Character Counter: live stats, reading time, top words and common length limits.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const LIMITS = [["X / Twitter post", 280], ["SMS", 160], ["Meta title", 60], ["Meta description", 160], ["Instagram caption", 2200], ["LinkedIn post", 3000]];
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel"><textarea class="tx-area wc-in" spellcheck="true" placeholder="${T("Type or paste your text here…")}"></textarea>
        <div class="ik-chips"><button type="button" class="btn small ghost wc-clear">${T("Clear")}</button><button type="button" class="btn small ghost wc-open">${T("Open file")}</button><input type="file" accept=".txt,.md,.csv,.html,.json" hidden class="wc-file"></div></div>
      <div class="card-panel">
        <div class="wc-stats"></div>
        <h3>${T("Limits")}</h3><div class="wc-limits"></div>
        <h3>${T("Most used words")}</h3><div class="wc-top"></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const ta = $(".wc-in");
  ta.value = localStorage.getItem("lw-wc") || "";
  const lang = document.documentElement.lang || "en";
  const STOP = new Set("the a an and or of to in is it that for on with as at by this be are was i you he she we they not but from der die das und oder ein eine ist zu in den von mit sich des auf für im dem nicht es an als auch er sie wir ich du".split(" "));
  function update() {
    localStorage.setItem("lw-wc", ta.value.slice(0, 500000));
    const t = ta.value;
    const words = t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
    const sentences = (t.match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g) || []).filter(s => /\p{L}/u.test(s)).length;
    const paragraphs = t.split(/\n\s*\n/).filter(p => p.trim()).length;
    const chars = [...t].length, noSpace = [...t.replace(/\s/g, "")].length;
    const mins = s => s < 1 ? `< 1 min` : `${Math.round(s)} min`;
    const n = x => x.toLocaleString(lang);
    const stats = [[T("Words"), n(words.length)], [T("Characters"), n(chars)], [T("Without spaces"), n(noSpace)], [T("Sentences"), n(sentences)],
      [T("Paragraphs"), n(paragraphs)], [T("Lines"), n(t ? t.split("\n").length : 0)], [T("Reading time"), mins(words.length / 230)], [T("Speaking time"), mins(words.length / 140)]];
    $(".wc-stats").innerHTML = stats.map(([l, v]) => `<div class="wc-s"><b>${v}</b><span>${l}</span></div>`).join("");
    $(".wc-limits").innerHTML = LIMITS.map(([l, max]) => {
      const pct = Math.min(100, chars / max * 100);
      return `<div class="wc-lim${chars > max ? " over" : ""}"><span>${T(l)}</span><div class="wc-bar"><i style="width:${pct}%"></i></div><small>${n(chars)} / ${n(max)}</small></div>`;
    }).join("");
    const freq = new Map();
    words.forEach(w => { w = w.toLowerCase(); if (w.length > 2 && !STOP.has(w)) freq.set(w, (freq.get(w) || 0) + 1); });
    const top = [...freq].sort((a, b) => b[1] - a[1]).slice(0, 12);
    $(".wc-top").innerHTML = top.length ? top.map(([w, c]) => `<span class="wc-w">${K.esc(w)} <b>${c}</b></span>`).join("") : `<p class="hint-line">–</p>`;
  }
  ta.addEventListener("input", update);
  $(".wc-clear").addEventListener("click", () => { ta.value = ""; update(); ta.focus(); });
  $(".wc-open").addEventListener("click", () => $(".wc-file").click());
  $(".wc-file").addEventListener("change", async e => { if (e.target.files[0]) { ta.value = await e.target.files[0].text(); update(); } e.target.value = ""; });
  update();
})();
