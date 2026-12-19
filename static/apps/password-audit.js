// Password strength auditor: pattern-based strength estimate, password-manager CSV audit, optional HIBP k-anonymity check.
(() => {
  const { T, esc, size } = window.LWX;
  const root = document.getElementById("app-root");
  const COMMON = ("123456 password 123456789 12345678 12345 qwerty 1234567 111111 123123 abc123 password1 1234 qwertyuiop 000000 iloveyou 1q2w3e4r 654321 666666 987654321 123321 1234567890 dragon monkey letmein " +
    "football baseball welcome admin login master hello freedom whatever qazwsx trustno1 sunshine princess shadow superman michael ashley bailey passw0rd 123qwe zaq12wsx starwars charlie donald " +
    "hallo passwort schatz ficken fussball hallo123 passwort1 qwertz qwertz123 asdfgh asdfghjkl yxcvbnm 1qay2wsx schalke bayern borussia sommer winter berlin hamburg muenchen killer soccer " +
    "lovely jordan hunter2 hunter batman thomas tigger robert daniel jessica pepper ginger summer secret test test123 guest changeme root toor raspberry ubuntu default pass1234 admin123 " +
    "administrator welcome1 p@ssw0rd p@ssword q1w2e3r4 1qaz2wsx 112233 121212 7777777 888888 999999 555555 147258369 159753 147258 a1b2c3 aa123456 abcd1234 computer internet " +
    "samsung google apple android cookie chocolate flower orange banana cheese tinkle mustang harley ranger buster jennifer hannah maggie loveme nicole").split(" ");
  const WORDS = ("love life time year people world house family friend money music summer winter spring autumn christmas happy lucky magic dragon tiger lion eagle angel devil heaven " +
    "liebe leben sonne mond stern katze hund maus haus baum blume freund familie gott engel teufel himmel herz schatz kind mama papa oma opa " +
    "admin user server network cloud home office company secret private public system linux windows docker nas router wifi").split(" ");
  const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "qwertzuiop", "yxcvbnm", "1234567890", "abcdefghijklmnopqrstuvwxyz", "1qaz2wsx3edc4rfv", "!@#$%^&*()"];
  const LEET = { "4": "a", "@": "a", "3": "e", "1": "i", "!": "i", "0": "o", "$": "s", "5": "s", "7": "t", "+": "t", "8": "b" };
  function pool(p) { let n = 0; if (/[a-z]/.test(p)) n += 26; if (/[A-Z]/.test(p)) n += 26; if (/\d/.test(p)) n += 10; if (/[^A-Za-z0-9]/.test(p)) n += 33; if (/[^\x00-\x7f]/.test(p)) n += 60; return n || 1; }
  function analyse(pw) {
    const found = [], low = pw.toLowerCase(), unleet = [...low].map(c => LEET[c] || c).join("");
    if (!pw) return null;
    const ci = COMMON.indexOf(low) >= 0 ? COMMON.indexOf(low) : COMMON.indexOf(unleet);
    if (ci >= 0) return { bits: Math.log2(ci + 2), found: [T("This is one of the most common passwords.")], score: 0, len: pw.length };
    // mark characters covered by weak patterns; each pattern adds only a few bits
    const cover = new Array(pw.length).fill(false); let extra = 0;
    const mark = (i, n, bits, msg) => { for (let k = i; k < i + n; k++) cover[k] = true; extra += bits; if (msg && !found.includes(msg)) found.push(msg); };
    for (const w of [...COMMON, ...WORDS].filter(w => w.length >= 4).sort((a, b) => b.length - a.length)) {
      let i = unleet.indexOf(w); while (i >= 0) { if (!cover.slice(i, i + w.length).some(Boolean)) mark(i, w.length, 10 + (pw.slice(i, i + w.length) !== low.slice(i, i + w.length) ? 1 : 0) + (unleet.slice(i, i + w.length) !== low.slice(i, i + w.length) ? 2 : 0), T("Contains a common word ({w}).", { w })); i = unleet.indexOf(w, i + 1); }
    }
    for (let i = 0; i < low.length - 2; i++) {
      for (const row of ROWS) {
        let n = 0; while (i + n < low.length && row.includes(low.slice(i, i + n + 1))) n++;
        if (n < 3) { const rev = [...row].reverse().join(""); n = 0; while (i + n < low.length && rev.includes(low.slice(i, i + n + 1))) n++; }
        if (n >= 3 && !cover[i]) { mark(i, n, 4 + Math.log2(n), T("Contains a keyboard or alphabet sequence.")); break; }
      }
    }
    const rep = /(.+?)\1{2,}|(.)\2{2,}/g; let m;
    while ((m = rep.exec(pw))) mark(m.index, m[0].length, 3 + Math.log2(m[0].length), T("Contains repeated characters or blocks."));
    const yr = /(19[4-9]\d|20[0-4]\d)/g; while ((m = yr.exec(pw))) if (!cover[m.index]) mark(m.index, 4, 6, T("Contains a year."));
    const dt = /(\d{1,2})[.\-/]?(\d{1,2})[.\-/]?(\d{2,4})/g; while ((m = dt.exec(pw))) if (m[0].length >= 6 && +m[1] <= 31 && +m[2] <= 12 && !cover[m.index]) mark(m.index, m[0].length, 15, T("Looks like a date."));
    const wr = /[a-z]{4,}/gi; // other word-like runs: guessed from a dictionary, ~16 bits each
    while ((m = wr.exec(pw))) if (/[aeiouy]/i.test(m[0]) && !cover.slice(m.index, m.index + m[0].length).some(Boolean)) mark(m.index, m[0].length, 16 + (/[A-Z]/.test(m[0]) ? 1 : 0), "");
    if (/^[A-Z][a-z]+\d{1,4}[!?.]?$/.test(pw)) found.push(T("Word + number + symbol is the pattern that cracking tools try first."));
    const rest = [...pw].filter((c, i) => !cover[i]).join("");
    let bits = rest.length * Math.log2(pool(rest || pw)) + extra;
    if (rest.length === 0 && found.length > 1) bits += found.length * 2;
    bits = Math.min(bits, pw.length * Math.log2(pool(pw)));
    if (pw.length < 8) found.push(T("Too short: use at least 12 characters."));
    else if (pw.length < 12 && bits < 50) found.push(T("Longer is better: 14+ characters or 4+ random words."));
    if (!found.length && bits >= 60) found.push(T("No weak patterns found."));
    const score = bits < 28 ? 0 : bits < 40 ? 1 : bits < 55 ? 2 : bits < 75 ? 3 : 4;
    return { bits, found, score, len: pw.length };
  }
  function crack(bits, rate) {
    const s = Math.pow(2, bits) / 2 / rate;
    if (s < 1) return T("instantly");
    const u = [[31536000 * 100, T("centuries")], [31536000, T("years")], [2592000, T("months")], [86400, T("days")], [3600, T("hours")], [60, T("minutes")], [1, T("seconds")]];
    for (const [d, n] of u) if (s >= d) { const v = s / d; return d === 31536000 * 100 ? (v > 1e6 ? T("forever") : T("centuries")) : `${v < 10 ? v.toFixed(1) : Math.round(v)} ${n}`; }
    return T("instantly");
  }
  const LABEL = () => [T("Very weak"), T("Weak"), T("Okay"), T("Strong"), T("Very strong")], CLS = ["bad", "bad", "warn", "ok", "ok"];
  root.innerHTML = `<div class="x-stack"><div class="x-tabs pa-tabs"><button type="button" class="tab-btn active" data-m="one">${T("Check a password")}</button><button type="button" class="tab-btn" data-m="csv">${T("Audit a password export")}</button></div>
    <div class="pa-one x-stack"><div class="card-panel x-stack"><div class="x-row"><input type="password" class="pa-in x-mono" style="flex:1" placeholder="${T("Type a password")}" autocomplete="off" spellcheck="false"><button type="button" class="btn ghost small pa-eye">👁</button></div>
      <div class="pa-meter"><i></i><i></i><i></i><i></i><i></i></div><div class="pa-res"></div></div></div>
    <div class="pa-csv x-stack" hidden><div class="card-panel x-stack"><p class="x-faint">${T("Export your vault as CSV (Bitwarden, 1Password, KeePass/KeePassXC, Chrome, Firefox, Edge) and open it here. The file is read only in this browser and never uploaded. Delete the export afterwards.")}</p>
      <div class="x-row"><label class="btn primary">${T("Open CSV export")}<input type="file" class="pa-file" accept=".csv,.txt" hidden></label>
      <label class="check"><input type="checkbox" class="pa-hibp"> ${T("Also check known data leaks (Have I Been Pwned)")}</label></div>
      <p class="x-faint pa-hibp-note">${T("Leak check: only the first 5 characters of each password's SHA-1 hash are sent to api.pwnedpasswords.com (k-anonymity). The passwords never leave this browser.")}</p></div>
      <div class="pa-out x-stack" hidden><div class="x-stats pa-stats"></div><div class="card-panel x-stack"><div class="x-row"><select class="pa-f" style="width:auto"><option value="all">${T("All")}</option><option value="weak">${T("Weak")}</option><option value="reused">${T("Reused")}</option><option value="pwned">${T("Leaked")}</option></select><span class="x-faint pa-prog"></span></div><div class="pa-list x-scroll"></div></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  function showOne() {
    const pw = $(".pa-in").value, a = analyse(pw);
    root.querySelectorAll(".pa-meter i").forEach((el, i) => { el.className = a && i <= a.score ? "on s" + a.score : ""; });
    if (!a) { $(".pa-res").innerHTML = `<p class="x-faint">${T("Nothing is sent anywhere: the check runs in this browser.")}</p>`; return; }
    $(".pa-res").innerHTML = `<div class="x-row"><span class="x-badge ${CLS[a.score]}">${LABEL()[a.score]}</span><span class="x-faint">≈ ${Math.round(a.bits)} ${T("bits of entropy")} · ${a.len} ${T("characters")}</span></div>
      <div class="x-stats">${[[T("Online, rate-limited"), 100 / 3600], [T("Online, no limit"), 10], [T("Offline, slow hash (bcrypt)"), 1e4], [T("Offline, fast hash (GPU)"), 1e10]].map(([n, r]) => `<div class="x-stat"><b>${crack(a.bits, r)}</b><span>${n}</span></div>`).join("")}</div>
      <ul class="pa-found">${a.found.map(f => `<li>${esc(f)}</li>`).join("")}</ul>`;
  }
  $(".pa-in").addEventListener("input", showOne);
  $(".pa-eye").addEventListener("click", () => { const i = $(".pa-in"); i.type = i.type === "password" ? "text" : "password"; });
  $(".pa-tabs").addEventListener("click", e => { const b = e.target.closest("[data-m]"); if (!b) return; root.querySelectorAll(".pa-tabs .tab-btn").forEach(x => x.classList.toggle("active", x === b)); $(".pa-one").hidden = b.dataset.m !== "one"; $(".pa-csv").hidden = b.dataset.m !== "csv"; });
  // ---- CSV audit ----
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, ""); const first = text.split("\n")[0], d = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const out = []; let row = [], cur = "", q = false;
    for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === d) { row.push(cur); cur = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; } else cur += c; }
    if (cur || row.length) { row.push(cur); out.push(row); }
    return out.filter(r => r.some(x => x));
  }
  let entries = [], filter = "all";
  function col(head, names) { const h = head.map(x => x.toLowerCase().trim()); for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i; } return -1; }
  async function audit(text) {
    const rows = parseCSV(text); if (rows.length < 2) return window.Color.toast(T("The file has no entries."));
    const head = rows.shift(), ip = col(head, ["password", "login_password", "kennwort", "passwort"]);
    if (ip < 0) return window.Color.toast(T("No password column found in this CSV."));
    const iname = col(head, ["name", "title", "account", "titel"]), iuser = col(head, ["username", "login_username", "user name", "benutzername", "login"]), iurl = col(head, ["url", "login_uri", "website", "web site"]);
    entries = rows.map(r => ({ name: r[iname] || r[iurl] || "", user: r[iuser] || "", url: r[iurl] || "", pw: r[ip] || "" })).filter(e => e.pw);
    const count = {}; entries.forEach(e => { count[e.pw] = (count[e.pw] || 0) + 1; });
    entries.forEach(e => { const a = analyse(e.pw); e.score = a.score; e.bits = a.bits; e.found = a.found; e.reused = count[e.pw]; e.pwned = null; });
    $(".pa-out").hidden = false; render();
    if ($(".pa-hibp").checked) await hibp();
  }
  async function hibp() {
    const uniq = [...new Set(entries.map(e => e.pw))], res = {};
    for (let i = 0; i < uniq.length; i++) {
      $(".pa-prog").textContent = T("Leak check {i} / {n}…", { i: i + 1, n: uniq.length });
      try {
        const h = window.LWCrypto.hex(await window.LWCrypto.hash("sha1", uniq[i])).toUpperCase(), pre = h.slice(0, 5), suf = h.slice(5);
        const r = await fetch(`https://api.pwnedpasswords.com/range/${pre}`, { headers: { "Add-Padding": "true" } });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const line = (await r.text()).split("\n").find(l => l.startsWith(suf)); res[uniq[i]] = line ? +line.split(":")[1] : 0;
      } catch (e) { $(".pa-prog").textContent = T("The leak check failed: {e}", { e: e.message }); render(); return; }
    }
    entries.forEach(e => { e.pwned = res[e.pw] ?? null; }); $(".pa-prog").textContent = T("Leak check done."); render();
  }
  function render() {
    const weak = entries.filter(e => e.score <= 1).length, reused = entries.filter(e => e.reused > 1).length, pwned = entries.filter(e => e.pwned > 0).length;
    $(".pa-stats").innerHTML = `<div class="x-stat"><b>${entries.length}</b><span>${T("Passwords")}</span></div><div class="x-stat"><b>${weak}</b><span>${T("Weak")}</span></div><div class="x-stat"><b>${reused}</b><span>${T("Reused")}</span></div><div class="x-stat"><b>${entries.some(e => e.pwned !== null) ? pwned : "–"}</b><span>${T("Leaked")}</span></div>`;
    const list = entries.filter(e => filter === "all" || (filter === "weak" && e.score <= 1) || (filter === "reused" && e.reused > 1) || (filter === "pwned" && e.pwned > 0)).sort((a, b) => (b.pwned || 0) - (a.pwned || 0) || a.score - b.score || b.reused - a.reused);
    $(".pa-list").innerHTML = `<table class="x-table"><tr><th>${T("Entry")}</th><th>${T("User")}</th><th>${T("Password")}</th><th>${T("Strength")}</th><th>${T("Problems")}</th></tr>${list.slice(0, 2000).map(e => `<tr><td>${esc(e.name)}</td><td class="x-faint">${esc(e.user)}</td><td class="x-mono pa-mask" data-pw="${esc(e.pw)}">••••••••</td><td><span class="x-badge ${CLS[e.score]}">${LABEL()[e.score]}</span></td><td>${[e.pwned > 0 ? `<span class="x-badge bad">${T("in {n} leaks", { n: e.pwned.toLocaleString() })}</span>` : "", e.reused > 1 ? `<span class="x-badge warn">${T("used {n}×", { n: e.reused })}</span>` : "", e.score <= 2 ? `<span class="x-faint">${esc(e.found[0] || "")}</span>` : ""].join(" ")}</td></tr>`).join("")}</table>`;
  }
  $(".pa-file").addEventListener("change", async e => { const f = e.target.files[0]; if (f) audit(await f.text()); e.target.value = ""; });
  $(".pa-f").addEventListener("change", e => { filter = e.target.value; render(); });
  $(".pa-list").addEventListener("click", e => { const m = e.target.closest(".pa-mask"); if (m) m.textContent = m.textContent.startsWith("•") ? m.dataset.pw : "••••••••"; });
  showOne();
})();
