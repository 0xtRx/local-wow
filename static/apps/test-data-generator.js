// Test Data Generator: fake but realistic rows (EN or DE), exported as CSV, JSON or SQL. Runs in the browser.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const D = {
    en: { first: "James Mary John Patricia Robert Jennifer Michael Linda William Elizabeth David Barbara Richard Susan Joseph Jessica Thomas Sarah Charles Karen Daniel Emily Matthew Olivia Anthony Emma Mark Sophia Steven Ava".split(" "),
      last: "Smith Johnson Williams Brown Jones Garcia Miller Davis Wilson Anderson Taylor Thomas Moore Jackson Martin Lee Thompson White Harris Clark Lewis Walker Hall Young King Wright Scott Green Baker Adams".split(" "),
      street: "Main St|Oak Ave|Maple Dr|Cedar Ln|Pine St|Elm St|Washington Ave|Lake Rd|Hill St|Park Ave|River Rd|Sunset Blvd".split("|"),
      city: "New York|Los Angeles|Chicago|Houston|Phoenix|Seattle|Denver|Boston|Austin|Portland|Atlanta|Miami|San Diego|Nashville".split("|"),
      country: "United States", company: "Acme|Globex|Initech|Umbrella|Stark Industries|Wayne Enterprises|Hooli|Vandelay|Wonka|Cyberdyne".split("|"), suffix: ["Inc.", "LLC", "Corp.", "Ltd."],
      job: "Software Engineer|Product Manager|Designer|Accountant|Sales Manager|Data Analyst|Nurse|Teacher|Consultant|Support Agent|Marketing Lead|DevOps Engineer".split("|"),
      mail: ["example.com", "example.org", "test.local", "mail.example"], phone: () => `+1 ${r(200, 989)}-${r(200, 999)}-${String(r(0, 9999)).padStart(4, "0")}`, zip: () => String(r(10000, 99999)), addr: (s, n) => `${n} ${s}` },
    de: { first: "Lukas Anna Leon Lena Finn Mia Jonas Emma Paul Hannah Felix Sophie Elias Laura Noah Marie Ben Lea Luis Emilia Max Johanna Tim Clara Jan Lina Moritz Julia Tom Sarah".split(" "),
      last: "Müller Schmidt Schneider Fischer Weber Meyer Wagner Becker Schulz Hoffmann Schäfer Koch Bauer Richter Klein Wolf Schröder Neumann Schwarz Zimmermann Braun Krüger Hofmann Hartmann Lange Schmitt Werner Krause Meier Lehmann".split(" "),
      street: "Hauptstraße|Schulstraße|Gartenstraße|Bahnhofstraße|Dorfstraße|Bergstraße|Lindenstraße|Kirchstraße|Waldstraße|Ringstraße|Am Markt|Goethestraße".split("|"),
      city: "Berlin|Hamburg|München|Köln|Frankfurt am Main|Stuttgart|Düsseldorf|Leipzig|Dortmund|Essen|Bremen|Dresden|Hannover|Nürnberg".split("|"),
      country: "Deutschland", company: "Müller|Schmidt & Partner|Nordlicht|Bergmann|Sonnenschein|Rheintal|Alpenblick|Hansetec|Waldner|Lindner".split("|"), suffix: ["GmbH", "AG", "KG", "GmbH & Co. KG"],
      job: "Softwareentwickler/in|Projektleiter/in|Designer/in|Buchhalter/in|Vertriebsleiter/in|Datenanalyst/in|Pfleger/in|Lehrer/in|Berater/in|Kundenservice|Marketing|Systemadministrator/in".split("|"),
      mail: ["example.de", "beispiel.de", "test.local", "mail.example"], phone: () => `+49 ${r(151, 179)} ${r(1000000, 9999999)}`, zip: () => String(r(1067, 99998)).padStart(5, "0"), addr: (s, n) => `${s} ${n}` },
  };
  const LOREM = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat".split(" ");
  const buf = new Uint32Array(1);
  const rnd = () => (crypto.getRandomValues(buf)[0] / 4294967296);
  const r = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = a => a[Math.floor(rnd() * a.length)];
  const ascii = s => s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "");
  const iban = () => { const blz = String(r(10000000, 99999999)), acc = String(r(0, 9999999999)).padStart(10, "0"); const num = BigInt(blz + acc + "131400"); const chk = String(98n - num % 97n).padStart(2, "0"); return `DE${chk}${blz}${acc}`; };
  const luhn = p => { let s = 0; const d = (p + "0").split("").reverse().map(Number); d.forEach((x, i) => { if (i % 2) { x *= 2; if (x > 9) x -= 9; } s += x; }); return p + (10 - s % 10) % 10; };
  const date = (y1, y2) => { const t = new Date(r(y1, y2), r(0, 11), r(1, 28)); return t.toISOString().slice(0, 10); };
  // Each field: label, generator(row ctx). ctx keeps first/last consistent within a row.
  const FIELDS = {
    id: [T("ID"), (c, i) => i + 1], uuid: ["UUID", () => crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, ch => { const v = r(0, 15); return (ch === "x" ? v : (v & 3 | 8)).toString(16); })],
    first: [T("First name"), c => c.first], last: [T("Last name"), c => c.last], name: [T("Full name"), c => `${c.first} ${c.last}`],
    email: [T("Email"), c => `${ascii(c.first)}.${ascii(c.last)}${rnd() < .3 ? r(1, 99) : ""}@${pick(c.L.mail)}`], user: [T("Username"), c => ascii(c.first).slice(0, 1) + ascii(c.last) + r(1, 999)],
    phone: [T("Phone"), c => c.L.phone()], street: [T("Street"), c => c.L.addr(pick(c.L.street), r(1, 180))], zip: [T("ZIP code"), c => c.L.zip()], city: [T("City"), c => pick(c.L.city)], country: [T("Country"), c => c.L.country],
    company: [T("Company"), c => `${pick(c.L.company)} ${pick(c.L.suffix)}`], job: [T("Job title"), c => pick(c.L.job)],
    birthday: [T("Birthday"), () => date(1950, 2006)], date: [T("Date"), () => date(2020, 2026)], datetime: [T("Date and time"), () => new Date(Date.UTC(r(2020, 2026), r(0, 11), r(1, 28), r(0, 23), r(0, 59), r(0, 59))).toISOString().replace(".000", "")],
    age: [T("Age"), () => r(18, 80)], int: [T("Number"), c => r(c.min, c.max)], dec: [T("Price"), c => +(c.min + rnd() * (c.max - c.min)).toFixed(2)], bool: [T("Yes/No"), () => rnd() < .5],
    ip: [T("IP address"), () => `${pick([10, 172, 192])}.${r(0, 255)}.${r(0, 255)}.${r(1, 254)}`], mac: [T("MAC address"), () => Array.from({ length: 6 }, () => r(0, 255).toString(16).padStart(2, "0")).join(":").toUpperCase()],
    url: [T("Website"), c => `https://www.${ascii(pick(c.L.company))}.${pick(["com", "de", "net", "org", "io"])}`], color: [T("Color"), () => "#" + r(0, 0xffffff).toString(16).padStart(6, "0")],
    iban: ["IBAN", () => iban()], card: [T("Card number (test)"), () => luhn("4" + Array.from({ length: 14 }, () => r(0, 9)).join(""))],
    status: [T("Status"), () => pick(["active", "inactive", "pending", "blocked"])], text: [T("Sentence"), () => { const w = Array.from({ length: r(6, 14) }, () => pick(LOREM)).join(" "); return w[0].toUpperCase() + w.slice(1) + "."; }],
  };
  const DEFAULT = ["id", "first", "last", "email", "city", "birthday"];
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <h3>${T("Columns")}</h3>
        <div class="td-fields">${Object.entries(FIELDS).map(([k, [l]]) => `<label class="check"><input type="checkbox" data-f="${k}"${DEFAULT.includes(k) ? " checked" : ""}> ${l}</label>`).join("")}</div>
        <div class="ik-fields">
          <div class="opt"><label>${T("Rows")}</label><input type="number" class="td-n" value="100" min="1" max="100000"></div>
          <div class="opt"><label>${T("Language")}</label><select class="td-lang"><option value="en">English</option><option value="de"${document.documentElement.lang === "de" ? " selected" : ""}>Deutsch</option></select></div>
          <div class="opt"><label>${T("Numbers from")}</label><input type="number" class="td-min" value="1"></div>
          <div class="opt"><label>${T("to")}</label><input type="number" class="td-max" value="1000"></div>
        </div>
      </div>
      <div class="card-panel">
        <div class="opt"><label>${T("Format")}</label><div class="ik-chips">${["CSV", "JSON", "SQL"].map((f, i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-fmt="${f}">${f}</button>`).join("")}</div></div>
        <div class="opt td-sqlopt" hidden><label>${T("Table name")}</label><input type="text" class="td-table" value="users"></div>
        <div class="opt td-csvopt"><label>${T("Separator")}</label><select class="td-sep"><option value=",">${T("Comma")} ,</option><option value=";">${T("Semicolon")} ;</option><option value="\t">Tab</option></select></div>
        <div class="ik-chips"><button type="button" class="btn primary td-dl">${T("Download")}</button><button type="button" class="btn ghost td-copy">${T("Copy")}</button><button type="button" class="btn ghost td-re">${T("New data")}</button></div>
        <p class="hint-line">${T("All values are made up. Card numbers only pass the checksum test and are not real.")}</p>
      </div>
    </div>
    <div class="card-panel td-prev"></div>`;
  const $ = s => root.querySelector(s);
  let fmt = "CSV", rows = [], cols = [];
  function gen() {
    cols = [...root.querySelectorAll("[data-f]:checked")].map(x => x.dataset.f);
    const L = D[$(".td-lang").value], n = Math.min(100000, Math.max(1, +$(".td-n").value || 1));
    let min = +$(".td-min").value || 0, max = +$(".td-max").value || 0; if (max < min) [min, max] = [max, min];
    rows = Array.from({ length: n }, (_, i) => { const c = { L, first: pick(L.first), last: pick(L.last), min, max }; const o = {}; cols.forEach(k => o[k] = FIELDS[k][1](c, i)); return o; });
    preview();
  }
  const keyName = k => ({ first: "first_name", last: "last_name", name: "full_name", user: "username", int: "number", dec: "price", bool: "active", datetime: "created_at", card: "card_number", text: "description" })[k] || k;
  function output() {
    if (fmt === "JSON") return JSON.stringify(rows.map(o => Object.fromEntries(cols.map(k => [keyName(k), o[k]]))), null, 2);
    if (fmt === "SQL") {
      const t = ($(".td-table").value || "data").replace(/\W+/g, "_"), q = v => typeof v === "number" ? v : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : `'${String(v).replace(/'/g, "''")}'`;
      const out = []; for (let i = 0; i < rows.length; i += 500) out.push(`INSERT INTO ${t} (${cols.map(keyName).join(", ")}) VALUES\n` + rows.slice(i, i + 500).map(o => `  (${cols.map(k => q(o[k])).join(", ")})`).join(",\n") + ";");
      return out.join("\n\n");
    }
    const sep = $(".td-sep").value, cell = v => { v = String(v); return v.includes(sep) || /["\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    return [cols.map(keyName).join(sep), ...rows.map(o => cols.map(k => cell(o[k])).join(sep))].join("\r\n");
  }
  function preview() {
    $(".td-prev").innerHTML = `<h3>${T("Preview")} <small class="hint-line">${T("{n} of {total} rows", { n: Math.min(10, rows.length), total: rows.length })}</small></h3><div class="cv-scroll"><table class="vm-table td-table">
      <tr>${cols.map(k => `<th>${K.esc(keyName(k))}</th>`).join("")}</tr>${rows.slice(0, 10).map(o => `<tr>${cols.map(k => `<td>${K.esc(String(o[k]))}</td>`).join("")}</tr>`).join("")}</table></div>`;
  }
  root.querySelectorAll("[data-fmt]").forEach(b => b.addEventListener("click", () => { fmt = b.dataset.fmt; root.querySelectorAll("[data-fmt]").forEach(x => x.classList.toggle("active", x === b)); $(".td-sqlopt").hidden = fmt !== "SQL"; $(".td-csvopt").hidden = fmt !== "CSV"; }));
  root.querySelectorAll("[data-f], .td-n, .td-lang, .td-min, .td-max").forEach(x => x.addEventListener("change", gen));
  $(".td-re").addEventListener("click", gen);
  $(".td-dl").addEventListener("click", () => window.Color.download(`testdata.${fmt.toLowerCase()}`, (fmt === "CSV" ? "\ufeff" : "") + output(), fmt === "JSON" ? "application/json" : fmt === "SQL" ? "application/sql" : "text/csv"));
  $(".td-copy").addEventListener("click", () => window.Color.copy(output()));
  gen();
})();
