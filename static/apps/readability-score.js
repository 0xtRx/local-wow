// Readability score: Flesch Reading Ease (English), Amstad (German), Wiener Sachtextformel,
// Flesch-Kincaid grade, LIX, plus reading time and the hardest sentences. Runs in the browser.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-split">
    <div class="card-panel x-stack"><div class="x-row"><label>${T("Language")} <select class="rs-lang"><option value="auto">${T("Detect")}</option><option value="de">Deutsch</option><option value="en">English</option></select></label></div>
      <textarea class="rs-text" rows="18" placeholder="${T("Paste your text…")}"></textarea></div>
    <div class="x-stack"><div class="card-panel x-stack rs-main"></div><div class="card-panel x-stack rs-hard"></div></div></div>`;
  const $ = s => root.querySelector(s);
  const de = (window.LWX.lang || "").startsWith("de");
  $(".rs-text").value = de
    ? "Lesbarkeit ist wichtig. Kurze Sätze helfen dem Leser. Lange Schachtelsätze, die mehrere Nebensätze enthalten und dabei auch noch viele zusammengesetzte Substantive wie Rechtschreibprüfungsprogramm verwenden, sind dagegen deutlich schwerer zu verstehen und sollten, wenn möglich, vermieden werden."
    : "Readability matters. Short sentences help the reader. Long, winding sentences that contain several subordinate clauses and also use many complicated, multisyllabic vocabulary items are considerably harder to understand and should, whenever possible, be avoided.";
  const DE_WORDS = /\b(der|die|das|und|ist|nicht|ein|eine|ich|sie|wir|mit|auf|für|auch|sich|dem|den|zu|von)\b/gi, EN_WORDS = /\b(the|and|is|not|a|an|of|to|in|that|it|with|for|on|you|this|be|are|was)\b/gi;
  function syllables(w, lang) {
    w = w.toLowerCase().replace(/[^a-zäöüßéèàáâêîôûç]/g, "");
    if (!w) return 0;
    if (lang === "de") {
      const m = w.match(/(äu|eu|ei|ie|au|ai|[aeiouyäöü])/g);
      return Math.max(1, m ? m.length : 1);
    }
    if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
    const m = w.match(/[aeiouy]{1,2}/g);
    return Math.max(1, m ? m.length : 1);
  }
  function analyse() {
    const text = $(".rs-text").value.trim();
    let lang = $(".rs-lang").value;
    if (lang === "auto") lang = ((text.match(DE_WORDS) || []).length + (/[äöüß]/i.test(text) ? 3 : 0)) >= (text.match(EN_WORDS) || []).length ? "de" : "en";
    const sentences = text.split(/(?<=[.!?…])\s+|\n{2,}/).map(s => s.trim()).filter(s => /\p{L}/u.test(s));
    const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
    if (!words.length) { $(".rs-main").innerHTML = `<div class="x-empty">${T("Paste a text to see its score.")}</div>`; $(".rs-hard").innerHTML = ""; return; }
    const W = words.length, S = Math.max(1, sentences.length);
    const syl = words.map(w => syllables(w, lang)), Sy = syl.reduce((a, b) => a + b, 0);
    const poly = syl.filter(s => s >= 3).length, mono = syl.filter(s => s === 1).length, long = words.filter(w => w.length > 6).length;
    const ASL = W / S, ASW = Sy / W;
    const fleschEn = 206.835 - 1.015 * ASL - 84.6 * ASW, amstad = 180 - ASL - 58.5 * ASW;
    const fk = 0.39 * ASL + 11.8 * ASW - 15.59;
    const ms = poly / W * 100, iw = long / W * 100, es = mono / W * 100;
    const wstf = 0.1935 * ms + 0.1672 * ASL + 0.1297 * iw - 0.0327 * es - 0.875;
    const lix = ASL + iw;
    const ease = lang === "de" ? amstad : fleschEn, e = Math.max(0, Math.min(100, ease));
    const band = e >= 80 ? [T("Very easy"), "ok"] : e >= 60 ? [T("Easy"), "ok"] : e >= 50 ? [T("Fairly difficult"), "warn"] : e >= 30 ? [T("Difficult"), "warn"] : [T("Very difficult"), "bad"];
    const audience = e >= 70 ? T("Easy for most readers (about 12 years and up).") : e >= 50 ? T("Fine for general readers; a bit demanding.") : e >= 30 ? T("Suited to students and specialists.") : T("Academic level; hard for most readers.");
    const mins = W / (lang === "de" ? 200 : 230);
    $(".rs-main").innerHTML = `<div class="rs-score"><div class="rs-ring" style="--p:${e}"><b>${Math.round(ease)}</b></div>
        <div><span class="x-badge ${band[1]}">${band[0]}</span><h3 style="margin:6px 0 2px">${lang === "de" ? T("Flesch reading ease (Amstad, German)") : T("Flesch reading ease")}</h3><p class="x-faint" style="margin:0">${audience}</p></div></div>
      <div class="x-stats">
        <div><b>${W.toLocaleString()}</b><span>${T("Words")}</span></div><div><b>${S}</b><span>${T("Sentences")}</span></div>
        <div><b>${ASL.toFixed(1)}</b><span>${T("Words per sentence")}</span></div><div><b>${ASW.toFixed(2)}</b><span>${T("Syllables per word")}</span></div>
        <div><b>${mins < 1 ? "< 1" : Math.round(mins)} min</b><span>${T("Reading time")}</span></div><div><b>${Math.round(mins * (lang === "de" ? 200 / 130 : 230 / 150))} min</b><span>${T("Speaking time")}</span></div></div>
      <table class="x-table">
        ${lang === "de" ? `<tr><td>${T("Wiener Sachtextformel")}</td><td><b>${wstf.toFixed(1)}</b></td><td class="x-faint">${T("School grade 4 (easy) to 15 (very hard)")}</td></tr>` : `<tr><td>Flesch-Kincaid</td><td><b>${fk.toFixed(1)}</b></td><td class="x-faint">${T("US school grade")}</td></tr>`}
        <tr><td>LIX</td><td><b>${lix.toFixed(0)}</b></td><td class="x-faint">${T("Under 40 easy, over 50 hard")}</td></tr>
        <tr><td>${T("Long words (over 6 letters)")}</td><td><b>${iw.toFixed(0)} %</b></td><td></td></tr>
        <tr><td>${T("Words with 3+ syllables")}</td><td><b>${ms.toFixed(0)} %</b></td><td></td></tr></table>`;
    const scored = sentences.map(s => { const w = s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []; const sy = w.reduce((a, x) => a + syllables(x, lang), 0); return { s, n: w.length, sc: w.length ? (lang === "de" ? 180 - w.length - 58.5 * sy / w.length : 206.835 - 1.015 * w.length - 84.6 * sy / w.length) : 100 }; })
      .filter(x => x.n >= 8).sort((a, b) => a.sc - b.sc).slice(0, 5);
    $(".rs-hard").innerHTML = `<h3 style="margin:0">${T("Hardest sentences")}</h3>` + (scored.length ? scored.map(x => `<div class="rs-sent"><span class="x-badge ${x.sc < 30 ? "bad" : x.sc < 50 ? "warn" : "ok"}">${Math.round(x.sc)}</span> ${esc(x.s)} <span class="x-faint">(${T("{n} words", { n: x.n })})</span></div>`).join("") : `<p class="x-faint">${T("No long sentences. Nice!")}</p>`);
  }
  let t; $(".rs-text").addEventListener("input", () => { clearTimeout(t); t = setTimeout(analyse, 250); });
  $(".rs-lang").addEventListener("change", analyse); analyse();
})();
