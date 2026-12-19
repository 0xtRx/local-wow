// cURL to code: parse a curl command and write the same request in other languages. Runs in the browser.
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  const LANGS = [["python", "Python (requests)"], ["fetch", "JavaScript (fetch)"], ["axios", "Node.js (axios)"], ["go", "Go (net/http)"], ["php", "PHP (cURL)"],
    ["powershell", "PowerShell"], ["httpie", "HTTPie"], ["wget", "wget"], ["rust", "Rust (reqwest)"], ["csharp", "C# (HttpClient)"], ["json", T("Parsed request (JSON)")]];
  const EXAMPLE = `curl 'https://api.example.com/v1/items?limit=10' \\\n  -X POST \\\n  -H 'Authorization: Bearer abc123' \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{"name":"Lamp","price":19.9}'`;
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1">${T("curl command")}</h3><button type="button" class="btn ghost small cc-ex">${T("Example")}</button></div>
      <textarea class="x-mono cc-in" rows="14" spellcheck="false" placeholder="curl https://…"></textarea><p class="sn-err cc-err"></p><div class="cc-sum x-faint"></div></div>
    <div class="card-panel x-stack"><div class="x-tabs cc-tabs">${LANGS.map(([k, n], i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-l="${k}">${esc(n)}</button>`).join("")}</div>
      <pre class="x-term cc-out"></pre><div class="x-row"><button type="button" class="btn primary cc-copy">${T("Copy")}</button></div></div></div>`;
  const $ = s => root.querySelector(s);
  let lang = localStorage.getItem("lw-cc-lang") || "python", req = null;

  // POSIX-ish shell word splitting with quotes, $'..', backslash-newline and Windows ^ line continuations
  function words(s) {
    s = s.replace(/\\\r?\n/g, " ").replace(/\^\r?\n/g, " ").replace(/`\r?\n/g, " ");
    const out = []; let cur = null, i = 0;
    const push = () => { if (cur !== null) out.push(cur); cur = null; };
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { push(); i++; continue; }
      cur = cur || "";
      if (c === "'") { const j = s.indexOf("'", i + 1); if (j < 0) throw new Error(T("A quote is not closed.")); cur += s.slice(i + 1, j); i = j + 1; }
      else if (c === "$" && s[i + 1] === "'") {
        i += 2; while (i < s.length && s[i] !== "'") { if (s[i] === "\\") { const n = s[i + 1]; cur += { n: "\n", t: "\t", r: "\r", "'": "'", "\\": "\\", '"': '"' }[n] ?? n; i += 2; } else cur += s[i++]; } i++;
      } else if (c === '"') { i++; while (i < s.length && s[i] !== '"') { if (s[i] === "\\" && /["\\$`]/.test(s[i + 1])) { cur += s[i + 1]; i += 2; } else cur += s[i++]; } if (i >= s.length) throw new Error(T("A quote is not closed.")); i++; }
      else if (c === "\\") { cur += s[i + 1] || ""; i += 2; }
      else cur += s[i++];
    }
    push(); return out;
  }
  function parse(cmd) {
    const w = words(cmd.trim().replace(/^\$\s*/, ""));
    if (!w.length || !/^curl(\.exe)?$/i.test(w[0])) throw new Error(T("The command must start with curl."));
    const r = { method: null, url: "", headers: [], data: [], form: [], user: null, insecure: false, compressed: false, follow: false, cookies: "", getData: false, dataType: null };
    const need = i => { if (i >= w.length) throw new Error(T("An option is missing its value.")); return w[i]; };
    for (let i = 1; i < w.length; i++) {
      let a = w[i], v;
      const eq = /^(--[\w-]+)=(.*)$/.exec(a); if (eq) { a = eq[1]; v = eq[2]; }
      const val = () => v !== undefined ? v : need(++i);
      if (a === "-X" || a === "--request") r.method = val().toUpperCase();
      else if (/^-X\w+$/.test(a)) r.method = a.slice(2).toUpperCase();
      else if (a === "-H" || a === "--header") { const h = val(), k = h.indexOf(":"); if (k > 0) r.headers.push([h.slice(0, k).trim(), h.slice(k + 1).trim()]); }
      else if (["-d", "--data", "--data-raw", "--data-binary", "--data-ascii"].includes(a)) { r.data.push(val()); r.dataType = r.dataType || "raw"; }
      else if (a === "--data-urlencode") { const d = val(), k = d.indexOf("="); r.data.push(k >= 0 ? d.slice(0, k + 1) + encodeURIComponent(d.slice(k + 1)) : encodeURIComponent(d)); r.dataType = r.dataType || "raw"; }
      else if (a === "--json") { r.data.push(val()); r.dataType = "json"; r.headers.push(["Content-Type", "application/json"], ["Accept", "application/json"]); }
      else if (a === "-F" || a === "--form" || a === "--form-string") { const f = val(), k = f.indexOf("="); r.form.push({ name: f.slice(0, k), value: f.slice(k + 1), file: a !== "--form-string" && f[k + 1] === "@" }); }
      else if (a === "-u" || a === "--user") r.user = val();
      else if (a === "-b" || a === "--cookie") r.cookies = val();
      else if (a === "-A" || a === "--user-agent") r.headers.push(["User-Agent", val()]);
      else if (a === "-e" || a === "--referer") r.headers.push(["Referer", val()]);
      else if (a === "-k" || a === "--insecure") r.insecure = true;
      else if (a === "-L" || a === "--location") r.follow = true;
      else if (a === "--compressed") r.compressed = true;
      else if (a === "-G" || a === "--get") r.getData = true;
      else if (a === "-I" || a === "--head") r.method = "HEAD";
      else if (a === "--url") r.url = val();
      else if (["-o", "--output", "-m", "--max-time", "--connect-timeout", "-w", "--write-out", "--retry", "-x", "--proxy", "-E", "--cert", "--cacert", "--resolve", "-r", "--range", "-T", "--upload-file"].includes(a)) val();
      else if (/^-[a-zA-Z]{2,}$/.test(a)) { for (const f of a.slice(1)) { if (f === "k") r.insecure = true; if (f === "L") r.follow = true; if (f === "G") r.getData = true; if (f === "I") r.method = "HEAD"; } }
      else if (!a.startsWith("-") && !r.url) r.url = a;
    }
    if (!r.url) throw new Error(T("No URL found in the command."));
    if (!/^[a-z]+:\/\//i.test(r.url)) r.url = "http://" + r.url;
    if (r.cookies) r.headers.push(["Cookie", r.cookies]);
    r.body = r.data.length ? r.data.join("&") : null;
    if (r.getData && r.body) { r.url += (r.url.includes("?") ? "&" : "?") + r.body; r.body = null; }
    if (r.body && r.body.startsWith("@")) r.bodyFile = r.body.slice(1);
    r.method = r.method || (r.body || r.form.length ? "POST" : "GET");
    const ct = (r.headers.find(h => /^content-type$/i.test(h[0])) || [])[1] || "";
    r.json = null;
    if (r.body && !r.bodyFile && (/json/.test(ct) || r.dataType === "json" || /^\s*[[{]/.test(r.body))) { try { r.json = JSON.parse(r.body); } catch { /* not JSON */ } }
    if (r.body && !ct && !r.json && !r.bodyFile) r.headers.push(["Content-Type", "application/x-www-form-urlencoded"]);
    return r;
  }
  // ---- generators ----
  const q = s => JSON.stringify(s), sq = s => "'" + String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
  const pyLit = v => v === null ? "None" : v === true ? "True" : v === false ? "False" : Array.isArray(v) ? `[${v.map(pyLit).join(", ")}]` : typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${q(k)}: ${pyLit(x)}`).join(", ")}}` : JSON.stringify(v);
  const pyPretty = (v, ind = 0) => {
    const p = "    ".repeat(ind + 1), e = "    ".repeat(ind);
    if (Array.isArray(v)) return v.length ? `[\n${v.map(x => p + pyPretty(x, ind + 1)).join(",\n")},\n${e}]` : "[]";
    if (v && typeof v === "object") return Object.keys(v).length ? `{\n${Object.entries(v).map(([k, x]) => `${p}${q(k)}: ${pyPretty(x, ind + 1)}`).join(",\n")},\n${e}}` : "{}";
    return pyLit(v);
  };
  const hdrs = (r, skipCT) => r.headers.filter(h => !(skipCT && /^content-type$/i.test(h[0])));
  const userpw = r => { const k = r.user.indexOf(":"); return k < 0 ? [r.user, ""] : [r.user.slice(0, k), r.user.slice(k + 1)]; };
  const GEN = {
    python(r) {
      const L = ["import requests", ""], args = [q(r.url)];
      const h = hdrs(r, !!r.json); if (h.length) { L.push("headers = {"); h.forEach(([k, v]) => L.push(`    ${q(k)}: ${q(v)},`)); L.push("}", ""); args.push("headers=headers"); }
      if (r.json) { L.push("json_data = " + pyPretty(r.json), ""); args.push("json=json_data"); }
      else if (r.bodyFile) { args.push(`data=open(${q(r.bodyFile)}, "rb")`); }
      else if (r.body) { L.push(`data = ${q(r.body)}`, ""); args.push("data=data"); }
      if (r.form.length) {
        const fd = r.form.filter(f => !f.file), ff = r.form.filter(f => f.file);
        if (fd.length) { L.push("data = {"); fd.forEach(f => L.push(`    ${q(f.name)}: ${q(f.value)},`)); L.push("}"); args.push("data=data"); }
        if (ff.length) { L.push("files = {"); ff.forEach(f => L.push(`    ${q(f.name)}: open(${q(f.value.slice(1).split(";")[0])}, "rb"),`)); L.push("}"); args.push("files=files"); }
        L.push("");
      }
      if (r.user) args.push(`auth=(${userpw(r).map(q).join(", ")})`);
      if (r.insecure) args.push("verify=False");
      if (!r.follow && r.method !== "GET") { /* requests follows by default except HEAD */ }
      const m = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(r.method) ? r.method.toLowerCase() : null;
      L.push(m ? `response = requests.${m}(${args.join(", ")})` : `response = requests.request(${q(r.method)}, ${args.join(", ")})`);
      L.push("response.raise_for_status()", r.json || /json/i.test(JSON.stringify(r.headers)) ? "print(response.json())" : "print(response.text)");
      return L.join("\n");
    },
    fetch(r) {
      const h = hdrs(r); if (r.user) h.push(["Authorization", "Basic " + btoa(r.user)]);
      const o = [`  method: ${q(r.method)},`];
      if (h.length) o.push(`  headers: {\n${h.map(([k, v]) => `    ${q(k)}: ${q(v)},`).join("\n")}\n  },`);
      let pre = "";
      if (r.json) o.push(`  body: JSON.stringify(${JSON.stringify(r.json, null, 2).replace(/\n/g, "\n  ")}),`);
      else if (r.body) o.push(`  body: ${q(r.body)},`);
      if (r.form.length) { pre = "const form = new FormData();\n" + r.form.map(f => f.file ? `form.append(${q(f.name)}, fileInput.files[0]); // ${f.value.slice(1)}` : `form.append(${q(f.name)}, ${q(f.value)});`).join("\n") + "\n\n"; o.push("  body: form,"); }
      if (!r.follow) o.push(`  redirect: "follow",`);
      return `${pre}const response = await fetch(${q(r.url)}, {\n${o.join("\n")}\n});\nif (!response.ok) throw new Error(\`HTTP \${response.status}\`);\nconst data = await response.${r.json ? "json" : "text"}();\nconsole.log(data);`;
    },
    axios(r) {
      const o = [`  method: ${q(r.method.toLowerCase())},`, `  url: ${q(r.url)},`], h = hdrs(r, !!r.json);
      if (h.length) o.push(`  headers: {\n${h.map(([k, v]) => `    ${q(k)}: ${q(v)},`).join("\n")}\n  },`);
      if (r.json) o.push(`  data: ${JSON.stringify(r.json, null, 2).replace(/\n/g, "\n  ")},`); else if (r.body) o.push(`  data: ${q(r.body)},`);
      if (r.user) { const [u, p] = userpw(r); o.push(`  auth: { username: ${q(u)}, password: ${q(p)} },`); }
      let pre = 'const axios = require("axios");\n';
      if (r.insecure) { pre += 'const https = require("https");\n'; o.push("  httpsAgent: new https.Agent({ rejectUnauthorized: false }),"); }
      if (r.form.length) { pre += 'const FormData = require("form-data");\nconst fs = require("fs");\n\nconst form = new FormData();\n' + r.form.map(f => `form.append(${q(f.name)}, ${f.file ? `fs.createReadStream(${q(f.value.slice(1).split(";")[0])})` : q(f.value)});`).join("\n") + "\n"; o.push("  data: form,"); }
      return `${pre}\nconst response = await axios({\n${o.join("\n")}\n});\nconsole.log(response.data);`;
    },
    go(r) {
      const L = ["package main", "", "import (", r.insecure ? '\t"crypto/tls"' : null, '\t"fmt"', '\t"io"', '\t"net/http"', r.body ? '\t"strings"' : null, ")", "", "func main() {"].filter(x => x !== null);
      const body = r.json ? JSON.stringify(r.json) : r.body;
      L.push(body ? `\tbody := strings.NewReader(${"`" + body.replace(/`/g, "` + \"`\" + `") + "`"})` : null, `\treq, err := http.NewRequest(${q(r.method)}, ${q(r.url)}, ${body ? "body" : "nil"})`, "\tif err != nil {", "\t\tpanic(err)", "\t}");
      hdrs(r).forEach(([k, v]) => L.push(`\treq.Header.Set(${q(k)}, ${q(v)})`));
      if (r.user) { const [u, p] = userpw(r); L.push(`\treq.SetBasicAuth(${q(u)}, ${q(p)})`); }
      L.push(r.insecure ? "\tclient := &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}}}" : "\tclient := &http.Client{}");
      L.push("\tresp, err := client.Do(req)", "\tif err != nil {", "\t\tpanic(err)", "\t}", "\tdefer resp.Body.Close()", "\tdata, _ := io.ReadAll(resp.Body)", '\tfmt.Println(resp.Status, string(data))', "}");
      if (r.form.length) L.splice(L.length - 1, 0, "\t// Note: multipart form fields (-F) need mime/multipart; see the curl command.");
      return L.filter(x => x !== null).join("\n");
    },
    php(r) {
      const o = [`    CURLOPT_URL => ${sq(r.url)},`, "    CURLOPT_RETURNTRANSFER => true,", `    CURLOPT_CUSTOMREQUEST => ${sq(r.method)},`];
      const h = hdrs(r); if (h.length) o.push(`    CURLOPT_HTTPHEADER => [\n${h.map(([k, v]) => `        ${sq(k + ": " + v)},`).join("\n")}\n    ],`);
      if (r.json) o.push(`    CURLOPT_POSTFIELDS => json_encode(${phpArr(r.json, 1)}),`); else if (r.body) o.push(`    CURLOPT_POSTFIELDS => ${sq(r.body)},`);
      if (r.form.length) o.push(`    CURLOPT_POSTFIELDS => [\n${r.form.map(f => `        ${sq(f.name)} => ${f.file ? `new CURLFile(${sq(f.value.slice(1).split(";")[0])})` : sq(f.value)},`).join("\n")}\n    ],`);
      if (r.user) o.push(`    CURLOPT_USERPWD => ${sq(r.user)},`);
      if (r.follow) o.push("    CURLOPT_FOLLOWLOCATION => true,");
      if (r.insecure) o.push("    CURLOPT_SSL_VERIFYPEER => false,", "    CURLOPT_SSL_VERIFYHOST => 0,");
      if (r.compressed) o.push("    CURLOPT_ENCODING => '',");
      return `<?php\n$ch = curl_init();\ncurl_setopt_array($ch, [\n${o.join("\n")}\n]);\n$response = curl_exec($ch);\nif ($response === false) {\n    throw new Exception(curl_error($ch));\n}\ncurl_close($ch);\necho $response;`;
    },
    powershell(r) {
      const L = [], ps = s => "'" + String(s).replace(/'/g, "''") + "'";
      const h = hdrs(r, true); if (r.user) h.push(["Authorization", "Basic " + btoa(r.user)]);
      if (h.length) L.push("$headers = @{", ...h.map(([k, v]) => `    ${ps(k)} = ${ps(v)}`), "}", "");
      const args = [`-Uri ${ps(r.url)}`, `-Method ${r.method}`]; if (h.length) args.push("-Headers $headers");
      const ct = (r.headers.find(x => /^content-type$/i.test(x[0])) || [])[1];
      if (r.json) { L.push(`$body = @'\n${JSON.stringify(r.json, null, 2)}\n'@`, ""); args.push("-Body $body", `-ContentType ${ps(ct || "application/json")}`); }
      else if (r.body) { L.push(`$body = ${ps(r.body)}`, ""); args.push("-Body $body"); if (ct) args.push(`-ContentType ${ps(ct)}`); }
      if (r.form.length) { L.push("$form = @{", ...r.form.map(f => `    ${ps(f.name)} = ${f.file ? `Get-Item ${ps(f.value.slice(1).split(";")[0])}` : ps(f.value)}`), "}", ""); args.push("-Form $form"); }
      if (r.insecure) args.push("-SkipCertificateCheck");
      L.push(`$response = Invoke-RestMethod ${args.join(" `\n    ")}`, "$response");
      return L.join("\n");
    },
    httpie(r) {
      const sh = s => /^[\w@%+=:,./-]+$/.test(s) ? s : "'" + String(s).replace(/'/g, "'\\''") + "'";
      const p = ["http"]; if (r.insecure) p.push("--verify=no"); if (r.follow) p.push("--follow"); if (r.user) p.push("-a", sh(r.user)); if (r.form.length) p.push("--form");
      p.push(r.method, sh(r.url)); hdrs(r, !!r.json).forEach(([k, v]) => p.push(sh(`${k}:${v}`)));
      if (r.json && typeof r.json === "object" && !Array.isArray(r.json)) Object.entries(r.json).forEach(([k, v]) => p.push(sh(typeof v === "string" ? `${k}=${v}` : `${k}:=${JSON.stringify(v)}`)));
      else if (r.json || r.body) p.unshift(`echo ${sh(r.json ? JSON.stringify(r.json) : r.body)} |`);
      r.form.forEach(f => p.push(sh(f.file ? `${f.name}@${f.value.slice(1)}` : `${f.name}=${f.value}`)));
      return p.join(" ");
    },
    wget(r) {
      const sh = s => "'" + String(s).replace(/'/g, "'\\''") + "'";
      const p = ["wget", "-qO-", `--method=${r.method}`]; hdrs(r).forEach(([k, v]) => p.push(`--header=${sh(k + ": " + v)}`));
      if (r.json || r.body) p.push(`--body-data=${sh(r.json ? JSON.stringify(r.json) : r.body)}`);
      if (r.user) { const [u, pw] = userpw(r); p.push(`--user=${sh(u)}`, `--password=${sh(pw)}`); }
      if (r.insecure) p.push("--no-check-certificate");
      if (r.form.length) p.push("# wget can't send multipart forms (-F); use curl");
      p.push(sh(r.url)); return p.join(" \\\n  ");
    },
    rust(r) {
      const L = ["// Cargo.toml: reqwest = { version = \"0.12\", features = [\"blocking\", \"json\"] }" + (r.json ? ", serde_json = \"1\"" : ""), "", "fn main() -> Result<(), Box<dyn std::error::Error>> {",
        `    let client = reqwest::blocking::Client::builder()${r.insecure ? "\n        .danger_accept_invalid_certs(true)" : ""}\n        .build()?;`,
        `    let res = client.request(reqwest::Method::from_bytes(b${q(r.method)})?, ${q(r.url)})`];
      hdrs(r, !!r.json).forEach(([k, v]) => L.push(`        .header(${q(k)}, ${q(v)})`));
      if (r.user) { const [u, p] = userpw(r); L.push(`        .basic_auth(${q(u)}, Some(${q(p)}))`); }
      if (r.json) L.push(`        .json(&serde_json::json!(${JSON.stringify(r.json, null, 4).replace(/\n/g, "\n        ")}))`); else if (r.body) L.push(`        .body(${q(r.body)})`);
      L.push("        .send()?;", '    println!("{}", res.text()?);', "    Ok(())", "}");
      return L.join("\n");
    },
    csharp(r) {
      const L = ["using System.Net.Http;", "using System.Text;", "", r.insecure ? "var handler = new HttpClientHandler { ServerCertificateCustomValidationCallback = (_, _, _, _) => true };\nusing var client = new HttpClient(handler);" : "using var client = new HttpClient();",
        `using var request = new HttpRequestMessage(new HttpMethod(${q(r.method)}), ${q(r.url)});`];
      const ct = (r.headers.find(x => /^content-type$/i.test(x[0])) || [])[1];
      hdrs(r, true).forEach(([k, v]) => L.push(`request.Headers.TryAddWithoutValidation(${q(k)}, ${q(v)});`));
      if (r.user) L.push(`request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Basic", ${q(btoa(r.user))});`);
      if (r.json || r.body) L.push(`request.Content = new StringContent(${q(r.json ? JSON.stringify(r.json) : r.body)}, Encoding.UTF8, ${q((ct || "application/json").split(";")[0])});`);
      L.push("using var response = await client.SendAsync(request);", "response.EnsureSuccessStatusCode();", "Console.WriteLine(await response.Content.ReadAsStringAsync());");
      return L.join("\n");
    },
    json: r => JSON.stringify({ method: r.method, url: r.url, headers: Object.fromEntries(r.headers), body: r.json ?? r.body, form: r.form.length ? r.form : undefined, auth: r.user || undefined, insecure: r.insecure || undefined, follow_redirects: r.follow || undefined }, null, 2),
  };
  function phpArr(v, ind) {
    const p = "    ".repeat(ind + 1), e = "    ".repeat(ind);
    if (Array.isArray(v)) return `[\n${v.map(x => p + phpArr(x, ind + 1)).join(",\n")}\n${e}]`;
    if (v && typeof v === "object") return `[\n${Object.entries(v).map(([k, x]) => `${p}${sq(k)} => ${phpArr(x, ind + 1)}`).join(",\n")}\n${e}]`;
    return v === null ? "null" : typeof v === "string" ? sq(v) : String(v);
  }
  function run() {
    $(".cc-err").textContent = "";
    const s = $(".cc-in").value.trim();
    if (!s) { $(".cc-out").textContent = ""; $(".cc-sum").textContent = ""; return; }
    try {
      req = parse(s);
      $(".cc-sum").innerHTML = `<span class="x-badge ok">${esc(req.method)}</span> ${esc(req.url)} · ${T("{n} headers", { n: req.headers.length })}${req.json ? " · JSON" : req.body ? " · " + T("body") : ""}${req.form.length ? " · " + T("form") : ""}`;
      $(".cc-out").textContent = GEN[lang](req);
    } catch (e) { $(".cc-err").textContent = e.message; $(".cc-out").textContent = ""; $(".cc-sum").textContent = ""; }
  }
  root.querySelectorAll(".cc-tabs .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.l === lang));
  $(".cc-tabs").addEventListener("click", e => { const b = e.target.closest("[data-l]"); if (!b) return; lang = b.dataset.l; localStorage.setItem("lw-cc-lang", lang); root.querySelectorAll(".cc-tabs .tab-btn").forEach(x => x.classList.toggle("active", x === b)); run(); });
  $(".cc-in").addEventListener("input", run);
  $(".cc-ex").addEventListener("click", () => { $(".cc-in").value = EXAMPLE; run(); });
  $(".cc-copy").addEventListener("click", () => window.Color.copy($(".cc-out").textContent));
  $(".cc-in").value = EXAMPLE; run();
})();
