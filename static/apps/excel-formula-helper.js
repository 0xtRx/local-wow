// Excel Formula Helper: translate formulas between English and German Excel, show them indented,
// and explain the functions used. Strings, sheet names and cell references are left untouched.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const DE_UI = (document.documentElement.lang || "en").startsWith("de");
  // EN | DE | syntax | English description | German description
  const F = `SUM|SUMME|SUM(number1, [number2], …)|Adds numbers.|Addiert Zahlen.
SUMIF|SUMMEWENN|SUMIF(range, criteria, [sum_range])|Adds the cells that meet one condition.|Addiert die Zellen, die eine Bedingung erfüllen.
SUMIFS|SUMMEWENNS|SUMIFS(sum_range, range1, criteria1, …)|Adds the cells that meet several conditions.|Addiert die Zellen, die mehrere Bedingungen erfüllen.
SUMPRODUCT|SUMMENPRODUKT|SUMPRODUCT(array1, [array2], …)|Multiplies ranges item by item and adds the results.|Multipliziert Bereiche elementweise und addiert die Ergebnisse.
AVERAGE|MITTELWERT|AVERAGE(number1, …)|The average of the numbers.|Der Durchschnitt der Zahlen.
AVERAGEIF|MITTELWERTWENN|AVERAGEIF(range, criteria, [average_range])|Average of the cells that meet a condition.|Durchschnitt der Zellen, die eine Bedingung erfüllen.
AVERAGEIFS|MITTELWERTWENNS|AVERAGEIFS(average_range, range1, criteria1, …)|Average with several conditions.|Durchschnitt mit mehreren Bedingungen.
COUNT|ANZAHL|COUNT(value1, …)|Counts the cells that contain numbers.|Zählt die Zellen mit Zahlen.
COUNTA|ANZAHL2|COUNTA(value1, …)|Counts the cells that are not empty.|Zählt die Zellen, die nicht leer sind.
COUNTBLANK|ANZAHLLEEREZELLEN|COUNTBLANK(range)|Counts empty cells.|Zählt leere Zellen.
COUNTIF|ZÄHLENWENN|COUNTIF(range, criteria)|Counts the cells that meet a condition.|Zählt die Zellen, die eine Bedingung erfüllen.
COUNTIFS|ZÄHLENWENNS|COUNTIFS(range1, criteria1, …)|Counts with several conditions.|Zählt mit mehreren Bedingungen.
MIN|MIN|MIN(number1, …)|The smallest number.|Die kleinste Zahl.
MAX|MAX|MAX(number1, …)|The largest number.|Die größte Zahl.
MINIFS|MINWENNS|MINIFS(min_range, range1, criteria1, …)|Smallest value that meets the conditions.|Kleinster Wert, der die Bedingungen erfüllt.
MAXIFS|MAXWENNS|MAXIFS(max_range, range1, criteria1, …)|Largest value that meets the conditions.|Größter Wert, der die Bedingungen erfüllt.
ROUND|RUNDEN|ROUND(number, digits)|Rounds to the given number of digits.|Rundet auf die angegebene Anzahl Stellen.
ROUNDUP|AUFRUNDEN|ROUNDUP(number, digits)|Rounds up, away from zero.|Rundet auf (weg von null).
ROUNDDOWN|ABRUNDEN|ROUNDDOWN(number, digits)|Rounds down, towards zero.|Rundet ab (Richtung null).
INT|GANZZAHL|INT(number)|Rounds down to a whole number.|Rundet auf die nächste ganze Zahl ab.
MOD|REST|MOD(number, divisor)|The remainder of a division.|Der Rest einer Division.
ABS|ABS|ABS(number)|The number without its sign.|Die Zahl ohne Vorzeichen.
POWER|POTENZ|POWER(number, power)|A number raised to a power.|Eine Zahl hoch einer Potenz.
SQRT|WURZEL|SQRT(number)|Square root.|Quadratwurzel.
RAND|ZUFALLSZAHL|RAND()|A random number between 0 and 1.|Eine Zufallszahl zwischen 0 und 1.
RANDBETWEEN|ZUFALLSBEREICH|RANDBETWEEN(bottom, top)|A random whole number in a range.|Eine zufällige ganze Zahl in einem Bereich.
PRODUCT|PRODUKT|PRODUCT(number1, …)|Multiplies numbers.|Multipliziert Zahlen.
MEDIAN|MEDIAN|MEDIAN(number1, …)|The middle value.|Der mittlere Wert.
LARGE|KGRÖSSTE|LARGE(array, k)|The k-th largest value.|Der k-größte Wert.
SMALL|KKLEINSTE|SMALL(array, k)|The k-th smallest value.|Der k-kleinste Wert.
RANK|RANG|||
RANK.EQ|RANG.GLEICH|RANK.EQ(number, ref, [order])|The rank of a number in a list.|Der Rang einer Zahl in einer Liste.
STDEV|STABW|||
STDEV.S|STABW.S|STDEV.S(number1, …)|Standard deviation of a sample.|Standardabweichung einer Stichprobe.
CEILING|OBERGRENZE|||
FLOOR|UNTERGRENZE|||
TRUNC|KÜRZEN|TRUNC(number, [digits])|Cuts off decimals without rounding.|Schneidet Nachkommastellen ab, ohne zu runden.
IF|WENN|IF(test, value_if_true, [value_if_false])|Returns one value if the test is true and another if it is false.|Gibt einen Wert zurück, wenn die Prüfung wahr ist, sonst einen anderen.
IFS|WENNS|IFS(test1, value1, [test2, value2], …)|Checks several conditions and returns the value of the first true one.|Prüft mehrere Bedingungen und gibt den Wert der ersten wahren zurück.
IFERROR|WENNFEHLER|IFERROR(value, value_if_error)|Replaces an error with another value.|Ersetzt einen Fehler durch einen anderen Wert.
IFNA|WENNNV|IFNA(value, value_if_na)|Replaces #N/A with another value.|Ersetzt #NV durch einen anderen Wert.
AND|UND|AND(test1, …)|TRUE if all tests are true.|WAHR, wenn alle Prüfungen wahr sind.
OR|ODER|OR(test1, …)|TRUE if any test is true.|WAHR, wenn mindestens eine Prüfung wahr ist.
NOT|NICHT|NOT(test)|Reverses TRUE and FALSE.|Kehrt WAHR und FALSCH um.
XOR|XODER|||
SWITCH|ERSTERWERT|SWITCH(expression, value1, result1, …, [default])|Compares a value against a list and returns the matching result.|Vergleicht einen Wert mit einer Liste und gibt das passende Ergebnis zurück.
VLOOKUP|SVERWEIS|VLOOKUP(lookup_value, table, column, [range_lookup])|Looks for a value in the first column and returns a value from another column in the same row. Use FALSE for an exact match.|Sucht einen Wert in der ersten Spalte und gibt einen Wert aus einer anderen Spalte derselben Zeile zurück. FALSCH für eine genaue Übereinstimmung.
HLOOKUP|WVERWEIS|HLOOKUP(lookup_value, table, row, [range_lookup])|Like VLOOKUP, but searches the first row.|Wie SVERWEIS, sucht aber in der ersten Zeile.
XLOOKUP|XVERWEIS|XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found], …)|The modern lookup: search one range, return from another.|Der moderne Verweis: in einem Bereich suchen, aus einem anderen zurückgeben.
LOOKUP|VERWEIS|||
INDEX|INDEX|INDEX(array, row, [column])|The value at a position in a range.|Der Wert an einer Position in einem Bereich.
MATCH|VERGLEICH|MATCH(lookup_value, lookup_array, [match_type])|The position of a value in a range. Use 0 for an exact match.|Die Position eines Werts in einem Bereich. 0 für eine genaue Übereinstimmung.
XMATCH|XVERGLEICH|||
OFFSET|BEREICH.VERSCHIEBEN|OFFSET(reference, rows, cols, [height], [width])|A range shifted from a starting cell.|Ein Bereich, verschoben von einer Startzelle.
INDIRECT|INDIREKT|INDIRECT(ref_text)|A reference given as text.|Ein Bezug, der als Text angegeben ist.
CHOOSE|WAHL|CHOOSE(index, value1, value2, …)|Picks a value from a list by its number.|Wählt einen Wert aus einer Liste nach seiner Nummer.
ROW|ZEILE|||
COLUMN|SPALTE|||
ROWS|ZEILEN|||
COLUMNS|SPALTEN|||
FILTER|FILTER|FILTER(array, include, [if_empty])|Returns the rows that meet a condition.|Gibt die Zeilen zurück, die eine Bedingung erfüllen.
SORT|SORTIEREN|SORT(array, [sort_index], [order])|Sorts a range.|Sortiert einen Bereich.
SORTBY|SORTIERENNACH|||
UNIQUE|EINDEUTIG|UNIQUE(array)|Removes duplicates.|Entfernt Duplikate.
SEQUENCE|SEQUENZ|||
TRANSPOSE|MTRANS|||
CONCATENATE|VERKETTEN|CONCATENATE(text1, …)|Joins texts.|Verbindet Texte.
CONCAT|TEXTKETTE|||
TEXTJOIN|TEXTVERKETTEN|TEXTJOIN(delimiter, ignore_empty, text1, …)|Joins texts with a separator.|Verbindet Texte mit einem Trennzeichen.
LEFT|LINKS|LEFT(text, [count])|The first characters of a text.|Die ersten Zeichen eines Texts.
RIGHT|RECHTS|RIGHT(text, [count])|The last characters of a text.|Die letzten Zeichen eines Texts.
MID|TEIL|MID(text, start, count)|Characters from the middle of a text.|Zeichen aus der Mitte eines Texts.
LEN|LÄNGE|LEN(text)|The number of characters.|Die Anzahl der Zeichen.
FIND|FINDEN|FIND(find_text, within_text, [start])|Position of a text (case-sensitive).|Position eines Texts (Groß-/Kleinschreibung zählt).
SEARCH|SUCHEN|SEARCH(find_text, within_text, [start])|Position of a text (not case-sensitive, wildcards allowed).|Position eines Texts (ohne Groß-/Kleinschreibung, mit Platzhaltern).
REPLACE|ERSETZEN|||
SUBSTITUTE|WECHSELN|SUBSTITUTE(text, old_text, new_text, [instance])|Replaces text with other text.|Ersetzt Text durch anderen Text.
TRIM|GLÄTTEN|TRIM(text)|Removes extra spaces.|Entfernt überflüssige Leerzeichen.
CLEAN|SÄUBERN|||
UPPER|GROSS|||
LOWER|KLEIN|||
PROPER|GROSS2|||
TEXT|TEXT|TEXT(value, format)|Formats a number as text, e.g. "0.00" or "DD.MM.YYYY".|Formatiert eine Zahl als Text, z. B. "0,00" oder "TT.MM.JJJJ".
VALUE|WERT|||
REPT|WIEDERHOLEN|||
EXACT|IDENTISCH|||
CHAR|ZEICHEN|||
CODE|CODE|||
TEXTBEFORE|TEXTVOR|||
TEXTAFTER|TEXTNACH|||
TEXTSPLIT|TEXTTEILEN|||
NUMBERVALUE|ZAHLENWERT|||
TODAY|HEUTE|TODAY()|Today's date.|Das heutige Datum.
NOW|JETZT|NOW()|The current date and time.|Das aktuelle Datum mit Uhrzeit.
DATE|DATUM|DATE(year, month, day)|Builds a date.|Erstellt ein Datum.
TIME|ZEIT|||
YEAR|JAHR|||
MONTH|MONAT|||
DAY|TAG|||
HOUR|STUNDE|||
MINUTE|MINUTE|||
SECOND|SEKUNDE|||
WEEKDAY|WOCHENTAG|WEEKDAY(date, [type])|The day of the week as a number. Type 2 makes Monday = 1.|Der Wochentag als Zahl. Typ 2 macht Montag = 1.
WEEKNUM|KALENDERWOCHE|||
ISOWEEKNUM|ISOKALENDERWOCHE|ISOWEEKNUM(date)|The ISO week number (as used in Germany).|Die ISO-Kalenderwoche (wie in Deutschland üblich).
EDATE|EDATUM|EDATE(start, months)|A date some months before or after.|Ein Datum einige Monate davor oder danach.
EOMONTH|MONATSENDE|EOMONTH(start, months)|The last day of a month.|Der letzte Tag eines Monats.
DATEDIF|DATEDIF|DATEDIF(start, end, unit)|Difference between dates in "Y", "M" or "D".|Abstand zwischen Daten in "Y", "M" oder "D".
NETWORKDAYS|NETTOARBEITSTAGE|NETWORKDAYS(start, end, [holidays])|Working days between two dates.|Arbeitstage zwischen zwei Daten.
WORKDAY|ARBEITSTAG|||
DATEVALUE|DATWERT|||
DAYS|TAGE|||
YEARFRAC|BRTEILJAHRE|||
ISBLANK|ISTLEER|||
ISERROR|ISTFEHLER|||
ISNA|ISTNV|||
ISNUMBER|ISTZAHL|||
ISTEXT|ISTTEXT|||
NA|NV|||
HYPERLINK|HYPERLINK|||
PMT|RMZ|PMT(rate, nper, pv, [fv], [type])|The payment per period of a loan.|Die Rate pro Periode eines Kredits.
FV|ZW|||
PV|BW|||
NPV|NBW|||
IRR|IKV|||
RATE|ZINS|||
NPER|ZZR|||
SUBTOTAL|TEILERGEBNIS|SUBTOTAL(function_num, ref1, …)|A sum, count etc. that ignores other subtotals (and hidden rows with 101–111).|Summe, Anzahl usw., die andere Teilergebnisse ignoriert (und ausgeblendete Zeilen mit 101–111).
AGGREGATE|AGGREGAT|||
PI|PI|||
LN|LN|||
LOG|LOG|||
EXP|EXP|||
SIGN|VORZEICHEN|||
EVEN|GERADE|||
ODD|UNGERADE|||
GCD|GGT|||
LCM|KGV|||
FACT|FAKULTÄT|||
CONVERT|UMWANDELN|||
FIXED|FEST|||
ADDRESS|ADRESSE|||
CELL|ZELLE|||
FORMULATEXT|FORMELTEXT|||
HSTACK|HSTAPELN|||
VSTACK|VSTAPELN|||
TAKE|NEHMEN|||
DROP|WEGLASSEN|||
CHOOSECOLS|SPALTENWAHL|||
CHOOSEROWS|ZEILENWAHL|||
AVERAGEA|MITTELWERTA|||
MODE|MODALWERT|||
PERCENTILE|QUANTIL|||
QUARTILE|QUARTILE|||
CORREL|KORREL|||
FREQUENCY|HÄUFIGKEIT|||
FORECAST|PROGNOSE|||
LET|LET|LET(name1, value1, …, calculation)|Gives names to intermediate results.|Gibt Zwischenergebnissen Namen.`.split("\n").map(l => l.split("|"));
  const EN2DE = {}, DE2EN = {}, INFO = {};
  F.forEach(([en, de, syn, den, dde]) => { EN2DE[en] = de; DE2EN[de] = en; INFO[en] = { de, syn, d: DE_UI ? dde : den }; });
  const ERR = [["#N/A", "#NV"], ["#VALUE!", "#WERT!"], ["#REF!", "#BEZUG!"], ["#NUM!", "#ZAHL!"], ["#DIV/0!", "#DIV/0!"], ["#NAME?", "#NAME?"], ["#NULL!", "#NULL!"]];
  root.innerHTML = `
    <div class="card-panel cf-bar"><div class="ik-chips"><button type="button" class="tab-btn active" data-d="en2de">English → Deutsch</button><button type="button" class="tab-btn" data-d="de2en">Deutsch → English</button></div>
      <span class="md-sp"></span><button type="button" class="btn small ghost ef-ex">${T("Example")}</button></div>
    <div class="fd-grid">
      <div class="card-panel"><h3 class="ef-l1"></h3><textarea class="tx-area ef-in" rows="5" spellcheck="false"></textarea></div>
      <div class="card-panel"><h3 class="ef-l2"></h3><textarea class="tx-area ef-out" rows="5" spellcheck="false" readonly></textarea>
        <div class="ik-chips"><button type="button" class="btn small ghost ef-copy">${T("Copy")}</button><button type="button" class="btn small ghost ef-swap">⇄ ${T("Swap")}</button></div></div>
    </div>
    <div class="tx-grid">
      <div class="card-panel"><h3>${T("Readable view")}</h3><pre class="code-out ef-pretty"></pre><p class="sn-err ef-err"></p></div>
      <div class="card-panel"><h3>${T("Functions in this formula")}</h3><div class="ef-funcs"></div></div>
    </div>`;
  const $ = s => root.querySelector(s);
  let dir = "en2de";
  const EX = { en2de: '=IFERROR(VLOOKUP(A2,Sheet2!$A:$C,3,FALSE),"not found")&" – "&TEXT(SUM(B2:B10)*1.19,"0.00")', de2en: '=WENNFEHLER(SVERWEIS(A2;Tabelle2!$A:$C;3;FALSCH);"nicht gefunden")&" – "&TEXT(SUMME(B2:B10)*1,19;"0,00")' };
  // Tokenizer: strings, quoted sheet names, errors, numbers, names, punctuation.
  function tokens(s) {
    const out = []; let i = 0;
    while (i < s.length) {
      const c = s[i], rest = s.slice(i);
      let m;
      if (c === '"') { let j = i + 1; while (j < s.length) { if (s[j] === '"') { if (s[j + 1] === '"') j += 2; else break; } else j++; } out.push({ t: "str", v: s.slice(i, j + 1) }); i = j + 1; }
      else if (c === "'") { const j = s.indexOf("'!", i + 1); const end = j < 0 ? s.length : j + 2; out.push({ t: "ref", v: s.slice(i, end) }); i = end; }
      else if ((m = rest.match(/^#(N\/A|NV|VALUE!|WERT!|REF!|BEZUG!|NUM!|ZAHL!|DIV\/0!|NAME\?|NULL!)/i))) { out.push({ t: "err", v: m[0] }); i += m[0].length; }
      else if ((m = rest.match(/^[A-Za-zÄÖÜäöüß_][\w.ÄÖÜäöüß]*(?=\s*\()/))) { out.push({ t: "fn", v: m[0] }); i += m[0].length; }
      else if ((m = rest.match(/^\$?[A-Za-z]{1,3}\$?\d+(:\$?[A-Za-z]{1,3}\$?\d+)?|^\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|^\$?\d+:\$?\d+/)) && !/^[A-Za-z]/.test(s[i + m[0].length] || "")) { out.push({ t: "ref", v: m[0] }); i += m[0].length; }
      else if ((m = rest.match(/^\d+([.,]\d+)?(E[+-]?\d+)?/i))) { out.push({ t: "num", v: m[0] }); i += m[0].length; }
      else if ((m = rest.match(/^[A-Za-zÄÖÜäöüß_][\w.ÄÖÜäöüß]*!?/))) { out.push({ t: m[0].endsWith("!") ? "ref" : "name", v: m[0] }); i += m[0].length; }
      else { out.push({ t: "p", v: c }); i++; }
    }
    return out;
  }
  // In EN a number like 1,19 can't happen (comma = separator), so numbers are converted by direction.
  function translate(src, d) {
    const tk = tokens(src), out = []; let depthBrace = 0;
    for (let k = 0; k < tk.length; k++) {
      const x = tk[k];
      if (x.t === "fn") { const up = x.v.toUpperCase(); out.push(d === "en2de" ? (EN2DE[up] || x.v) : (DE2EN[up] || x.v)); }
      else if (x.t === "name") { const up = x.v.toUpperCase(); const map = d === "en2de" ? { TRUE: "WAHR", FALSE: "FALSCH" } : { WAHR: "TRUE", FALSCH: "FALSE" }; out.push(map[up] || x.v); }
      else if (x.t === "err") { const e = ERR.find(p => p[d === "en2de" ? 0 : 1].toUpperCase() === x.v.toUpperCase()); out.push(e ? e[d === "en2de" ? 1 : 0] : x.v); }
      else if (x.t === "num") {
        if (d === "en2de") out.push(x.v.replace(".", ","));
        else out.push(depthBrace ? x.v.replace(/[.,]/g, c => c === "." ? "," : ".") : x.v.replace(",", "."));
      }
      else if (x.t === "p") {
        if (x.v === "{") depthBrace++; if (x.v === "}") depthBrace--;
        if (d === "en2de") out.push(x.v === "," || x.v === "\u0000" ? (depthBrace ? "." : ";") : x.v);
        else out.push(x.v === ";" ? (depthBrace ? ";" : ",") : x.v === "." && depthBrace ? "," : x.v);
      }
      else out.push(x.v);
    }
    return out.join("");
  }
  // For EN input the tokenizer must not glue "3,FALSE" or "1,2" (args) into one number.
  const tokensFor = (s, d) => d === "en2de" ? tokens(s.replace(/(\d),(?=\d)/g, "$1\u0000")).map(x => ({ ...x, v: x.v.replace(/\u0000/g, ",") })) : tokens(s);
  function pretty(src, d) {
    const tk = tokensFor(src, d);
    let out = "", lvl = 0; const pad = () => "\n" + "  ".repeat(lvl);
    const stack = [];
    for (let k = 0; k < tk.length; k++) {
      const x = tk[k], v = x.v;
      if (x.t === "p" && v === "(") {
        // Keep short calls on one line.
        let depth = 0, len = 0, j = k; for (; j < tk.length; j++) { if (tk[j].v === "(") depth++; if (tk[j].v === ")" && --depth === 0) break; len += tk[j].v.length; }
        const short = len < 34; stack.push(short);
        out += "("; if (!short) { lvl++; out += pad(); }
      } else if (x.t === "p" && v === ")") { const short = stack.pop(); if (!short) { lvl--; out += pad(); } out += ")"; }
      else if (x.t === "p" && (v === "," || v === ";") && stack.length && !stack[stack.length - 1]) out += v + pad();
      else if (x.t === "p" && (v === "," || v === ";")) out += v + " ";
      else out += v;
    }
    return { out, ok: !stack.length };
  }
  function run() {
    const src = $(".ef-in").value.trim();
    if (!src) { $(".ef-out").value = ""; $(".ef-pretty").textContent = ""; $(".ef-funcs").innerHTML = ""; return; }
    const res = dir === "en2de" ? translate(src.replace(/(\d),(?=\d)/g, "$1\u0000"), dir) : translate(src, dir);
    $(".ef-out").value = res;
    $(".ef-pretty").textContent = pretty(src, dir).out;
    const opens = (src.match(/\(/g) || []).length, closes = (src.match(/\)/g) || []).length;
    $(".ef-err").textContent = opens !== closes ? T("The brackets don't match: {a} opening and {b} closing.", { a: opens, b: closes }) : "";
    const used = [...new Set(tokensFor(src, dir).filter(x => x.t === "fn").map(x => x.v.toUpperCase()))];
    $(".ef-funcs").innerHTML = used.map(f => { const en = dir === "en2de" ? f : (DE2EN[f] || f), i = INFO[en];
      return `<div class="ef-f"><b>${K.esc(en)}</b>${i ? ` <span class="ef-de">${K.esc(i.de)}</span>` : ` <span class="ef-de">${T("unknown")}</span>`}${i && i.syn ? `<code>${K.esc(DE_UI ? i.syn.replace(en, i.de).replace(/, /g, "; ") : i.syn)}</code>` : ""}${i && i.d ? `<p>${K.esc(i.d)}</p>` : ""}</div>`; }).join("") || `<p class="hint-line">${T("No functions found.")}</p>`;
  }
  function labels() { root.querySelectorAll("[data-d]").forEach(b => b.classList.toggle("active", b.dataset.d === dir)); $(".ef-l1").textContent = dir === "en2de" ? "English" : "Deutsch"; $(".ef-l2").textContent = dir === "en2de" ? "Deutsch" : "English"; $(".ef-in").placeholder = EX[dir]; }
  root.querySelectorAll("[data-d]").forEach(b => b.addEventListener("click", () => { dir = b.dataset.d; labels(); run(); }));
  $(".ef-in").addEventListener("input", run);
  $(".ef-ex").addEventListener("click", () => { $(".ef-in").value = EX[dir]; run(); });
  $(".ef-swap").addEventListener("click", () => { const o = $(".ef-out").value; dir = dir === "en2de" ? "de2en" : "en2de"; labels(); $(".ef-in").value = o; run(); });
  $(".ef-copy").addEventListener("click", () => window.Color.copy($(".ef-out").value));
  labels();
})();
