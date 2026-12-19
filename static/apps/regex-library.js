// Regex library: tested patterns with explanations, live test and versions for other languages. Own patterns are kept in the browser.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  // [category, name, pattern, flags, explanation, matches, non-matches]
  const LIB = [
    ["Web", "E-mail address", String.raw`^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$`, "", "Practical check: name, @, domain with a dot and an ending of 2+ letters. Not the full RFC 5322.", ["max@example.com", "a.b+tag@mail.co.uk"], ["max@", "@example.com", "max@example"]],
    ["Web", "URL (http/https)", String.raw`^https?:\/\/[^\s/$.?#][^\s]*$`, "i", "Starts with http:// or https:// followed by a host and no spaces.", ["https://example.com/a?b=1", "http://192.168.1.10:8080"], ["ftp://x.de", "https://", "www.example.com"]],
    ["Web", "Domain name", String.raw`^(?=.{1,253}$)(?:(?!-)[A-Za-z0-9-]{1,63}(?<!-)\.)+[A-Za-z]{2,63}$`, "", "Labels of 1–63 characters, no hyphen at the start or end, at least one dot.", ["example.com", "sub.my-site.co.uk"], ["-bad.com", "localhost", "a..b.com"]],
    ["Web", "Hostname (also without dot)", String.raw`^(?!-)[A-Za-z0-9-]{1,63}(?<!-)(?:\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))*$`, "", "Like a domain, but single names such as nas or pihole are allowed.", ["nas", "pi-hole.local"], ["-nas", "my_host"]],
    ["Web", "Slug", String.raw`^[a-z0-9]+(?:-[a-z0-9]+)*$`, "", "Lowercase words joined by single hyphens, as used in URLs.", ["my-first-post", "page2"], ["My-Post", "double--dash", "-start"]],
    ["Web", "HTML tag", String.raw`<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>`, "g", "Finds opening and closing tags; group 1 is the tag name. Not a full HTML parser.", ["<div class=\"a\">", "</p>"], ["< div>", "a > b"]],
    ["Web", "Query parameter", String.raw`[?&]([^=&#]+)=([^&#]*)`, "g", "Finds key=value pairs in a URL; group 1 is the key, group 2 the value.", ["?a=1&b=two"], ["no-params"]],
    ["Network", "IPv4 address", String.raw`^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$`, "", "Four numbers from 0 to 255, without leading zeros.", ["192.168.1.1", "10.0.0.255"], ["256.1.1.1", "192.168.1", "01.2.3.4"]],
    ["Network", "IPv4 with CIDR", String.raw`^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/(?:3[0-2]|[12]?\d)$`, "", "An IPv4 address with a prefix length from /0 to /32.", ["10.0.0.0/8", "192.168.178.0/24"], ["10.0.0.0/33", "10.0.0.0"]],
    ["Network", "Private IPv4 (RFC 1918)", String.raw`^(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}$`, "", "10.x.x.x, 172.16–31.x.x and 192.168.x.x.", ["10.1.2.3", "172.20.0.5", "192.168.0.1"], ["172.32.0.1", "8.8.8.8"]],
    ["Network", "IPv6 address", String.raw`^(?:(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,7}:|(?:[0-9A-Fa-f]{1,4}:){1,6}:[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,5}(?::[0-9A-Fa-f]{1,4}){1,2}|(?:[0-9A-Fa-f]{1,4}:){1,4}(?::[0-9A-Fa-f]{1,4}){1,3}|(?:[0-9A-Fa-f]{1,4}:){1,3}(?::[0-9A-Fa-f]{1,4}){1,4}|(?:[0-9A-Fa-f]{1,4}:){1,2}(?::[0-9A-Fa-f]{1,4}){1,5}|[0-9A-Fa-f]{1,4}:(?::[0-9A-Fa-f]{1,4}){1,6}|:(?:(?::[0-9A-Fa-f]{1,4}){1,7}|:))$`, "", "Full and shortened (::) forms. Zone ids and embedded IPv4 are not included.", ["2001:db8::1", "fe80::1ff:fe23:4567:890a", "::1"], ["2001:db8:::1", "12345::1", "1.2.3.4"]],
    ["Network", "MAC address", String.raw`^(?:[0-9A-Fa-f]{2}([:-]))(?:[0-9A-Fa-f]{2}\1){4}[0-9A-Fa-f]{2}$`, "", "Six hex pairs with the same separator (: or -) throughout.", ["00:1A:2b:3C:4d:5E", "00-1a-2b-3c-4d-5e"], ["00:1A-2b:3C:4d:5E", "001A2B3C4D5E"]],
    ["Network", "Port number", String.raw`^(?:6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3})$`, "", "1 to 65535.", ["22", "8080", "65535"], ["0", "65536", "080"]],
    ["Network", "host:port", String.raw`^([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\]):(\d{1,5})$`, "", "A host name, IPv4 or [IPv6] followed by a port.", ["nas.local:5000", "[::1]:8080"], ["nas.local", ":80"]],
    ["Dates & times", "ISO date (YYYY-MM-DD)", String.raw`^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$`, "", "Checks the format and plausible month/day ranges (not 31 February).", ["2024-12-31", "1999-01-05"], ["2024-13-01", "24-12-31", "2024-1-5"]],
    ["Dates & times", "German date (TT.MM.JJJJ)", String.raw`^(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.\d{4}$`, "", "Day.month.year with or without leading zeros.", ["24.12.2024", "1.5.2023"], ["32.01.2024", "2024.12.24"]],
    ["Dates & times", "US date (MM/DD/YYYY)", String.raw`^(?:0?[1-9]|1[0-2])\/(?:0?[1-9]|[12]\d|3[01])\/\d{4}$`, "", "Month/day/year.", ["12/24/2024", "1/5/2023"], ["24/12/2024"]],
    ["Dates & times", "ISO 8601 date and time", String.raw`^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$`, "", "As used in JSON APIs, with optional seconds, fractions and time zone.", ["2024-05-01T13:45:00Z", "2024-05-01T13:45:00.123+02:00"], ["2024-05-01 13:45", "2024-05-01T13"]],
    ["Dates & times", "Time 24h (HH:MM[:SS])", String.raw`^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$`, "", "00:00 to 23:59, seconds optional.", ["08:30", "23:59:59"], ["24:00", "8:30", "12:60"]],
    ["Dates & times", "Time 12h with AM/PM", String.raw`^(?:0?[1-9]|1[0-2]):[0-5]\d\s?(?:AM|PM)$`, "i", "1:00 to 12:59 with AM or PM.", ["9:15 AM", "12:00pm"], ["13:00 PM", "9:15"]],
    ["Dates & times", "Cron expression (5 fields)", String.raw`^(\S+\s+){4}\S+$`, "", "Five space-separated fields. Use the Cron tool to check the values.", ["*/5 * * * *", "0 3 * * 1-5"], ["* * * *", "@daily"]],
    ["Numbers & money", "Whole number", String.raw`^-?\d+$`, "", "Optional minus, digits only.", ["42", "-7"], ["4.2", "1e3"]],
    ["Numbers & money", "Decimal (dot)", String.raw`^-?\d+(?:\.\d+)?$`, "", "With an optional decimal part separated by a dot.", ["3.14", "-0.5", "10"], ["3,14", ".5"]],
    ["Numbers & money", "German number (1.234,56)", String.raw`^-?\d{1,3}(?:\.\d{3})*(?:,\d+)?$`, "", "Dots as thousands separators, comma for decimals.", ["1.234,56", "12,5", "1.000.000"], ["1,234.56", "12.34"]],
    ["Numbers & money", "Price in euro", String.raw`^\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?\s?€$`, "", "Like 1.299,00 € or 19,99€.", ["19,99 €", "1.299,00 €"], ["€19.99", "19,9 €"]],
    ["Numbers & money", "Hex number", String.raw`^(?:0x)?[0-9A-Fa-f]+$`, "", "Hex digits with optional 0x.", ["0xFF", "deadbeef"], ["0xG1"]],
    ["Numbers & money", "Semantic version", String.raw`^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?(?:\+([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?$`, "", "MAJOR.MINOR.PATCH with optional pre-release and build (semver.org).", ["1.2.3", "v2.0.0-rc.1+build.5"], ["1.2", "01.2.3"]],
    ["Germany & EU", "IBAN (any country)", String.raw`^[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}\s?[A-Z0-9]{1,4}$`, "", "Country code, check digits and up to 30 characters, with or without spaces. The check sum is not tested.", ["DE89 3704 0044 0532 0130 00", "GB29NWBK60161331926819"], ["DE89 3704", "1234567890"]],
    ["Germany & EU", "German IBAN", String.raw`^DE\d{2}\s?(?:\d{4}\s?){4}\d{2}$`, "", "DE + 2 check digits + 18 digits.", ["DE89370400440532013000", "DE89 3704 0044 0532 0130 00"], ["AT611904300234573201"]],
    ["Germany & EU", "BIC / SWIFT", String.raw`^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$`, "", "8 or 11 characters: bank, country, location, branch.", ["COBADEFFXXX", "DEUTDEFF"], ["COBADE", "cobadeff"]],
    ["Germany & EU", "German postcode (PLZ)", String.raw`^(?!00)\d{5}$`, "", "Five digits, not starting with 00.", ["10115", "80331"], ["00123", "1011"]],
    ["Germany & EU", "German phone number", String.raw`^(?:\+49|0049|0)[\s/-]?(?:\(0\))?[1-9]\d{1,4}[\s/-]?\d{3,9}(?:[\s-]?\d{1,5})?$`, "", "With +49, 0049 or 0, common separators allowed.", ["+49 30 1234567", "030/1234567", "0171-1234567"], ["12345", "+1 555 1234"]],
    ["Germany & EU", "EU VAT ID (USt-IdNr.)", String.raw`^(?:ATU\d{8}|BE0\d{9}|DE\d{9}|DK\d{8}|ES[A-Z0-9]\d{7}[A-Z0-9]|FR[A-Z0-9]{2}\d{9}|IT\d{11}|NL\d{9}B\d{2}|PL\d{10}|SE\d{12})$`, "", "Format of the most common EU countries.", ["DE123456789", "ATU12345678"], ["DE12345678", "XX123"]],
    ["Germany & EU", "German license plate", String.raw`^[A-ZÄÖÜ]{1,3}[-\s][A-Z]{1,2}\s?\d{1,4}[EH]?$`, "", "City code, letters and numbers, optional E (electric) or H (historic).", ["B-AB 1234", "M XY 12E"], ["B1234", "ABCD-A 1"]],
    ["Identifiers", "UUID", String.raw`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$`, "", "Versions 1–8 with the RFC 4122 variant.", ["123e4567-e89b-42d3-a456-426614174000"], ["123e4567e89b42d3a456426614174000", "123e4567-e89b-02d3-a456-426614174000"]],
    ["Identifiers", "Git commit hash", String.raw`^[0-9a-f]{7,40}$`, "", "Short (7+) or full (40) SHA-1 commit hash.", ["a1b2c3d", "e83c5163316f89bfbde7d9ab23ca2e25604af290"], ["xyz1234", "a1b2c3"]],
    ["Identifiers", "SHA-256 hash", String.raw`^[A-Fa-f0-9]{64}$`, "", "64 hex characters.", ["e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"], ["e3b0c442"]],
    ["Identifiers", "JWT", String.raw`^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$`, "", "Three base64url parts separated by dots.", ["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc_-123"], ["abc.def", "a b.c.d"]],
    ["Identifiers", "Base64", String.raw`^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$`, "", "Standard base64 with correct padding.", ["SGVsbG8=", "SGVsbG8gV29ybGQh"], ["SGVsbG8", "abc$"]],
    ["Identifiers", "Hex color", String.raw`^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$`, "", "#RGB, #RGBA, #RRGGBB or #RRGGBBAA.", ["#9bc139", "#fff", "#20202080"], ["9bc139", "#12345"]],
    ["Identifiers", "Credit card number (format)", String.raw`^(?:4\d{12}(?:\d{3})?|5[1-5]\d{14}|3[47]\d{13}|6(?:011|5\d{2})\d{12})$`, "", "Visa, Mastercard, Amex and Discover formats, no spaces. Does not run the Luhn check.", ["4111111111111111", "378282246310005"], ["1234567812345678", "4111 1111 1111 1111"]],
    ["Identifiers", "ISBN-13", String.raw`^(?:97[89])[- ]?\d{1,5}[- ]?\d+[- ]?\d+[- ]?\d$`, "", "Starts with 978 or 979, hyphens or spaces optional.", ["978-3-16-148410-0", "9783161484100"], ["978-3-16", "123-4-56-789012-3"]],
    ["Server & logs", "Docker image reference", String.raw`^(?:(?:[a-zA-Z0-9.-]+(?::\d+)?)\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[\w][\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$`, "", "Optional registry, path, tag and digest.", ["nginx:1.27", "ghcr.io/user/app:latest", "registry.local:5000/team/api"], ["Nginx", "nginx:"]],
    ["Server & logs", "Nginx/Apache access log line", String.raw`^(\S+) \S+ (\S+) \[([^\]]+)\] "(\S+) (\S+) (\S+)" (\d{3}) (\d+|-)(?: "([^"]*)" "([^"]*)")?`, "", "Groups: IP, user, time, method, path, protocol, status, size, referer, user agent.", ["192.168.1.5 - - [10/Oct/2024:13:55:36 +0200] \"GET /index.html HTTP/1.1\" 200 2326 \"-\" \"Mozilla/5.0\""], ["GET /index.html"]],
    ["Server & logs", "Syslog line", String.raw`^([A-Z][a-z]{2}\s+\d{1,2} \d\d:\d\d:\d\d) (\S+) ([\w./-]+)(?:\[(\d+)\])?: (.*)$`, "", "Groups: time, host, program, PID, message.", ["Dec 18 10:02:01 nas sshd[1234]: Accepted publickey for tom"], ["2024-12-18 nas sshd"]],
    ["Server & logs", "Log level", String.raw`\b(TRACE|DEBUG|INFO|NOTICE|WARN(?:ING)?|ERROR|CRIT(?:ICAL)?|FATAL|ALERT|EMERG)\b`, "gi", "Finds the usual log levels in any log line.", ["2024-01-01 ERROR db down", "[warn] disk"], ["all good"]],
    ["Server & logs", "Failed SSH login", String.raw`Failed password for (?:invalid user )?(\S+) from (\S+) port (\d+)`, "", "Groups: user, IP, port. Same idea as Fail2ban's sshd filter.", ["Failed password for invalid user admin from 203.0.113.9 port 52144 ssh2"], ["Accepted password for tom from 10.0.0.2 port 22"]],
    ["Server & logs", "Environment variable line", String.raw`^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$`, "", "KEY=value in .env files; group 1 is the name, group 2 the value.", ["DB_HOST=localhost", "export API_KEY=\"abc\""], ["# comment", "1KEY=x"]],
    ["Server & logs", "Unix path", String.raw`^\/(?:[^\/\0]+\/?)*$`, "", "An absolute path starting with /.", ["/var/log/syslog", "/mnt/data/"], ["var/log", "C:\\Windows"]],
    ["Server & logs", "Windows path", String.raw`^(?:[A-Za-z]:\\|\\\\[^\\\/:*?"<>|\r\n]+\\[^\\\/:*?"<>|\r\n]+\\?)(?:[^\\\/:*?"<>|\r\n]+\\?)*$`, "", "Drive paths and UNC network paths.", ["C:\\Users\\tom\\file.txt", "\\\\nas\\share\\folder"], ["/home/tom", "C:/Users"]],
    ["Text", "Strong password", String.raw`^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,}$`, "", "At least 12 characters with lower case, upper case, a digit and a symbol.", ["Correct-Horse-7"], ["password", "Short1!"]],
    ["Text", "Username", String.raw`^[a-zA-Z][a-zA-Z0-9._-]{2,31}$`, "", "3–32 characters, starts with a letter.", ["tom", "max.mustermann"], ["1tom", "ab", "tom smith"]],
    ["Text", "Duplicate words", String.raw`\b(\w+)\s+\1\b`, "gi", "Finds doubled words such as \"the the\".", ["This is is a test"], ["This is a test"]],
    ["Text", "Leading or trailing spaces", String.raw`^\s+|\s+$`, "gm", "For cleaning up lines.", ["  padded  "], ["clean"]],
    ["Text", "Hashtag", String.raw`(?:^|\s)#([\p{L}\d_]+)`, "gu", "Hashtags in any language; group 1 is the tag.", ["Hello #LocalWOW #über"], ["no tags", "#"]],
    ["Text", "Emoji", String.raw`\p{Extended_Pictographic}`, "gu", "Finds emoji characters.", ["Nice 👍 work 🎉"], ["plain text"]],
  ];
  const own = JSON.parse(localStorage.getItem("lw-regex-own") || "[]");
  const all = () => [...own.map(o => ["★ " + T("My patterns"), o.name, o.pattern, o.flags, o.desc || "", [], [], true]), ...LIB];
  const cats = () => [...new Set(all().map(x => x[0]))];
  root.innerHTML = `<div class="rl-wrap"><div class="card-panel x-stack rl-side"><input type="search" class="rl-q" placeholder="${T("Search patterns…")}"><div class="rl-list"></div></div>
    <div class="x-stack rl-main"><div class="card-panel x-stack"><div class="x-row"><b class="cm-title rl-name" style="flex:1"></b><button type="button" class="btn ghost small rl-save">☆ ${T("Save as my pattern")}</button><button type="button" class="btn ghost small rl-del" hidden>${T("Delete")}</button></div>
        <p class="rl-desc x-faint"></p>
        <div class="rl-pat"><span>/</span><input type="text" class="x-mono rl-p" spellcheck="false"><span>/</span><input type="text" class="x-mono rl-f" spellcheck="false" placeholder="gimsu"></div><p class="sn-err rl-err"></p>
        <div class="x-tabs rl-tabs">${["JavaScript", "Python", "PCRE / grep -P", "Go (RE2)", "PHP", "C# / .NET"].map((n, i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-x="${i}">${n}</button>`).join("")}</div>
        <div class="x-row"><pre class="x-term rl-code" style="flex:1;margin:0"></pre><button type="button" class="btn ghost small rl-copy">${T("Copy")}</button></div><p class="x-note warn rl-warn" hidden></p></div>
      <div class="card-panel x-stack"><h3>${T("Test")}</h3><textarea class="x-mono rl-t" rows="7" spellcheck="false"></textarea><div class="rl-hl x-mono"></div><div class="rl-groups"></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  let cur = null, xi = 0;
  function list() {
    const q = $(".rl-q").value.toLowerCase(), items = all();
    $(".rl-list").innerHTML = cats().map(c => {
      const rows = items.map((x, i) => [x, i]).filter(([x]) => x[0] === c && (!q || (x[1] + " " + T(x[1]) + " " + x[4]).toLowerCase().includes(q)));
      return rows.length ? `<div class="rl-cat">${esc(c.startsWith("★") ? c : T(c))}</div>` + rows.map(([x, i]) => `<button type="button" class="rl-item${cur === i ? " on" : ""}" data-i="${i}">${esc(x[7] ? x[1] : T(x[1]))}</button>`).join("") : "";
    }).join("") || `<p class="x-faint">${T("Nothing found.")}</p>`;
  }
  function pick(i) {
    cur = i; const x = all()[i];
    $(".rl-name").textContent = x[7] ? x[1] : T(x[1]); $(".rl-desc").textContent = x[7] ? x[4] : T(x[4]);
    $(".rl-p").value = x[2]; $(".rl-f").value = x[3]; $(".rl-del").hidden = !x[7];
    $(".rl-t").value = [...x[5], ...x[6]].join("\n") || $(".rl-t").value;
    list(); test();
  }
  function flavor(p, f) {
    const named = p.replace(/\(\?<([A-Za-z_]\w*)>/g, "(?P<$1>"), warn = [];
    const look = /\(\?<?[=!]/.test(p), back = /\\[1-9]/.test(p), prop = /\\[pP]\{/.test(p);
    const pyFlags = [...f].map(c => ({ i: "re.IGNORECASE", m: "re.MULTILINE", s: "re.DOTALL" })[c]).filter(Boolean);
    const out = [
      `const re = /${p}/${f};\nconst found = text.match(re);`,
      `import re\n\npattern = re.compile(r${JSON.stringify(named).replace(/\\\\/g, "\\")}${pyFlags.length ? ", " + pyFlags.join(" | ") : ""})\nmatches = pattern.findall(text)`,
      `grep -P${f.includes("i") ? "i" : ""}o '${p.replace(/'/g, "'\\''")}' file.txt`,
      `re := regexp.MustCompile(\`${(f.replace(/[gu]/g, "") ? "(?" + f.replace(/[gu]/g, "") + ")" : "") + p.replace(/\\\//g, "/")}\`)\nmatches := re.FindAllString(text, -1)`,
      `preg_match_all('/${p.replace(/'/g, "\\'")}/${f.replace(/g/g, "")}', $text, $matches);`,
      `var re = new Regex(@"${p.replace(/"/g, '""').replace(/\\\//g, "/")}"${f.includes("i") ? ", RegexOptions.IgnoreCase" : ""});\nvar matches = re.Matches(text);`,
    ];
    if (xi === 3 && (look || back)) warn.push(T("Go's RE2 engine has no lookarounds or back references, so this pattern won't compile in Go."));
    if (xi === 1 && prop) warn.push(T("Python's re module has no \\p{…} classes; use the regex package instead."));
    return [out[xi], warn.join(" ")];
  }
  function test() {
    const p = $(".rl-p").value, f = $(".rl-f").value.replace(/[^dgimsuyv]/g, "");
    const [code, warn] = flavor(p, f); $(".rl-code").textContent = code; $(".rl-warn").hidden = !warn; $(".rl-warn").textContent = warn;
    let re; $(".rl-err").textContent = "";
    try { re = new RegExp(p, f.includes("g") ? f : f); } catch (e) { $(".rl-err").textContent = e.message; $(".rl-hl").innerHTML = ""; $(".rl-groups").innerHTML = ""; return; }
    const lines = $(".rl-t").value.split("\n"), x = cur != null ? all()[cur] : null;
    const isLine = /^\^/.test(p) && /\$$/.test(p) && !f.includes("m");
    $(".rl-hl").innerHTML = lines.map(l => {
      const gre = new RegExp(p, f.includes("g") ? f : f + "g"); let html = "", last = 0, m, hit = false, guard = 0;
      while ((m = gre.exec(l)) && guard++ < 500) { hit = true; html += esc(l.slice(last, m.index)) + `<mark>${esc(m[0]) || "∅"}</mark>`; last = m.index + m[0].length; if (!m[0].length) gre.lastIndex++; }
      html += esc(l.slice(last));
      const expect = x && !x[7] ? (x[5].includes(l) ? true : x[6].includes(l) ? false : null) : null;
      const badge = isLine || expect != null ? `<span class="x-badge ${hit ? "ok" : "bad"}">${hit ? "✓" : "✗"}</span>` : "";
      return `<div class="rl-line${expect != null && expect !== hit ? " rl-wrong" : ""}">${badge}<span>${html || "&nbsp;"}</span></div>`;
    }).join("");
    const m = new RegExp(p, f.replace("g", "")).exec(lines.find(l => re.test(l) || (re.lastIndex = 0)) || "");
    $(".rl-groups").innerHTML = m && m.length > 1 ? `<table class="x-table"><tr><th>${T("Group")}</th><th>${T("Value")}</th></tr>${m.slice(1).map((g, i) => `<tr><td>${i + 1}</td><td class="x-mono">${esc(g ?? "—")}</td></tr>`).join("")}${m.groups ? Object.entries(m.groups).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="x-mono">${esc(v ?? "—")}</td></tr>`).join("") : ""}</table>` : "";
  }
  $(".rl-q").addEventListener("input", list);
  $(".rl-list").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) pick(+b.dataset.i); });
  root.addEventListener("input", e => { if (e.target.closest(".rl-p,.rl-f,.rl-t")) test(); });
  $(".rl-tabs").addEventListener("click", e => { const b = e.target.closest("[data-x]"); if (!b) return; xi = +b.dataset.x; root.querySelectorAll(".rl-tabs .tab-btn").forEach(t => t.classList.toggle("active", t === b)); test(); });
  $(".rl-copy").addEventListener("click", () => window.Color.copy($(".rl-code").textContent));
  $(".rl-save").addEventListener("click", () => {
    const name = prompt(T("Name for this pattern"), cur != null ? $(".rl-name").textContent : ""); if (!name) return;
    own.unshift({ name, pattern: $(".rl-p").value, flags: $(".rl-f").value, desc: cur != null ? $(".rl-desc").textContent : "" });
    localStorage.setItem("lw-regex-own", JSON.stringify(own)); pick(0);
  });
  $(".rl-del").addEventListener("click", () => { const x = all()[cur]; const i = own.findIndex(o => o.name === x[1] && o.pattern === x[2]); if (i >= 0 && confirm(T("Delete this pattern?"))) { own.splice(i, 1); localStorage.setItem("lw-regex-own", JSON.stringify(own)); pick(own.length); } });
  list(); pick(own.length);
})();
