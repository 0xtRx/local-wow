// Typing speed test: words per minute and accuracy, German or English words, best results kept in the browser.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  const WORDS = {
    en: "the be to of and a in that have it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any these give day most us great between need large often hand high place hold turn without house point world small number open seem together next white begin side play young move live light write car music river line state never study night early city tree story carry walk paper group always both mark book letter until mile watch far idea enough eat face",
    de: "der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei einer um am sind noch wie einem über einen so zum war haben nur oder aber vor zur bis mehr durch man sein wurde sei hier Zeit Jahr Haus Weg Tag Welt Leben Hand Kind Frau Mann Stadt Land Schule Arbeit Wasser Licht Musik Garten Fenster Tür Abend Morgen Woche Freund Bild Spiel immer schon heute wieder gut groß klein neu alt schnell langsam lernen machen gehen kommen sehen geben finden denken sagen spielen lesen schreiben fahren wohnen essen trinken Baum Fluss Berg Straße Brief Buch Papier Farbe Sonne Wolke Regen",
  };
  const best = JSON.parse(localStorage.getItem("lw-typing") || "[]");
  let lang = (window.LWX.lang || "en").startsWith("de") ? "de" : "en", secs = 60, words = [], pos = 0, typed = [], start = 0, timer = null, done = false, punct = false;
  root.innerHTML = `<div class="card-panel x-stack">
    <div class="x-row"><div class="x-tabs tt-lang"><button type="button" data-l="en">English</button><button type="button" data-l="de">Deutsch</button></div>
      <div class="x-tabs tt-time">${[15, 30, 60, 120].map(s => `<button type="button" data-s="${s}">${s} s</button>`).join("")}</div>
      <label class="check"><input type="checkbox" class="tt-punct"> ${T("Capitals and punctuation")}</label>
      <span style="flex:1"></span><button type="button" class="btn ghost small tt-restart">↻ ${T("Restart")} (Esc)</button></div>
    <div class="x-stats tt-live"></div>
    <div class="tt-words" tabindex="0"></div>
    <input type="text" class="tt-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${T("Start typing…")}">
    <div class="tt-result"></div></div>
    <div class="card-panel x-stack"><h3 style="margin:0">${T("Best results")}</h3><div class="tt-best"></div></div>`;
  const $ = s => root.querySelector(s), inp = $(".tt-input");
  function gen() {
    const list = WORDS[lang].split(" "), out = [];
    for (let i = 0; i < 400; i++) {
      let w = list[Math.floor(Math.random() * list.length)];
      if (punct) { if (Math.random() < .15) w = w[0].toUpperCase() + w.slice(1); if (Math.random() < .12) w += ",.?!;:"[Math.floor(Math.random() * 6)]; }
      out.push(w);
    }
    return out;
  }
  function reset() {
    clearInterval(timer); timer = null; done = false; words = gen(); pos = 0; typed = []; start = 0;
    inp.value = ""; inp.disabled = false; $(".tt-result").innerHTML = "";
    root.querySelectorAll(".tt-lang button").forEach(b => b.classList.toggle("active", b.dataset.l === lang));
    root.querySelectorAll(".tt-time button").forEach(b => b.classList.toggle("active", +b.dataset.s === secs));
    render(); live(); inp.focus();
  }
  function stats() {
    const el = start ? Math.min((Date.now() - start) / 1000, secs) : 0;
    let correctChars = 0, allChars = 0, right = 0;
    typed.forEach((t, i) => { allChars += t.length + 1; if (t === words[i]) { correctChars += t.length + 1; right++; } else { for (let k = 0; k < Math.min(t.length, words[i].length); k++) if (t[k] === words[i][k]) correctChars++; } });
    const min = Math.max(el, 1) / 60;
    return { el, wpm: Math.round(correctChars / 5 / min), raw: Math.round(allChars / 5 / min), acc: allChars ? Math.round(correctChars / allChars * 100) : 100, right, wrong: typed.length - right };
  }
  function live() {
    const s = stats();
    $(".tt-live").innerHTML = `<div><b>${start ? Math.max(0, Math.ceil(secs - s.el)) : secs}</b><span>${T("Seconds")}</span></div><div><b>${s.wpm}</b><span>${T("WPM")}</span></div><div><b>${s.acc} %</b><span>${T("Accuracy")}</span></div><div><b>${s.right}</b><span>${T("Correct words")}</span></div>`;
  }
  function render() {
    const cur = inp.value, from = Math.max(0, pos - 12);
    $(".tt-words").innerHTML = words.slice(from, pos + 40).map((w, j) => {
      const i = from + j;
      if (i < pos) return `<span class="${typed[i] === w ? "ok" : "bad"}">${esc(w)}</span>`;
      if (i === pos) return `<span class="cur ${w.startsWith(cur) ? "" : "bad"}">${[...w].map((c, k) => `<i class="${k < cur.length ? (cur[k] === c ? "ok" : "bad") : ""}">${esc(c)}</i>`).join("")}${cur.length > w.length ? `<i class="bad">${esc(cur.slice(w.length))}</i>` : ""}</span>`;
      return `<span>${esc(w)}</span>`;
    }).join(" ");
  }
  function finish() {
    clearInterval(timer); done = true; inp.disabled = true;
    const s = stats();
    best.push({ wpm: s.wpm, acc: s.acc, lang, secs, at: Date.now() });
    best.sort((a, b) => b.wpm - a.wpm); best.splice(10);
    localStorage.setItem("lw-typing", JSON.stringify(best));
    $(".tt-result").innerHTML = `<div class="x-note ok"><b style="font-size:22px">${T("{n} words per minute", { n: s.wpm })}</b><br>${T("Accuracy")}: ${s.acc} % · ${T("Raw speed")}: ${s.raw} ${T("WPM")} · ${T("Correct words")}: ${s.right} · ${T("Wrong words")}: ${s.wrong}</div>`;
    showBest();
  }
  function showBest() {
    $(".tt-best").innerHTML = best.length ? `<table class="x-table"><tr><th>#</th><th>${T("WPM")}</th><th>${T("Accuracy")}</th><th>${T("Language")}</th><th>${T("Time")}</th><th>${T("Date")}</th></tr>${best.map((b, i) => `<tr><td>${i + 1}</td><td><b>${b.wpm}</b></td><td>${b.acc} %</td><td>${b.lang.toUpperCase()}</td><td>${b.secs} s</td><td class="x-faint">${new Date(b.at).toLocaleDateString(window.LWX.lang)}</td></tr>`).join("")}</table>` : `<p class="x-faint">${T("No results yet.")}</p>`;
  }
  inp.addEventListener("input", () => {
    if (done) return;
    if (!start) { start = Date.now(); timer = setInterval(() => { live(); if ((Date.now() - start) / 1000 >= secs) finish(); }, 200); }
    let v = inp.value;
    if (v.endsWith(" ")) { v = v.trim(); if (v) { typed[pos] = v; pos++; } inp.value = ""; }
    render(); live();
  });
  inp.addEventListener("keydown", e => {
    if (e.key === "Escape") reset();
    if (e.key === "Backspace" && !inp.value && pos > 0 && typed[pos - 1] !== words[pos - 1]) { e.preventDefault(); pos--; inp.value = typed[pos]; typed.length = pos; render(); }
  });
  $(".tt-words").addEventListener("click", () => inp.focus());
  root.addEventListener("click", e => {
    const l = e.target.closest("[data-l]"), s = e.target.closest("[data-s]");
    if (l) { lang = l.dataset.l; reset(); } if (s) { secs = +s.dataset.s; reset(); }
    if (e.target.closest(".tt-restart")) reset();
  });
  $(".tt-punct").addEventListener("change", e => { punct = e.target.checked; reset(); });
  showBest(); reset();
})();
