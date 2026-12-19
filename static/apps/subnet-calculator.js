// IP Subnet Calculator: IPv4 and IPv6 network details, plus splitting into smaller subnets.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel">
      <div class="dn-row"><input type="text" class="fn-big sn-in" spellcheck="false" placeholder="192.168.1.10/24">
        <select class="sn-mask"></select></div>
      <p class="hint-line">${T("Enter an address with a prefix (192.168.1.10/24 or 2001:db8::1/48), or an address and a mask like 255.255.255.0.")}</p>
      <p class="sn-err"></p>
    </div>
    <div class="tx-grid">
      <div class="card-panel"><h3>${T("Network")}</h3><table class="vm-table sn-out"></table></div>
      <div class="card-panel"><h3>${T("Split into subnets")}</h3>
        <div class="opt"><label>${T("New prefix")}</label><select class="sn-split"></select></div>
        <p class="hint-line sn-splitinfo"></p><div class="sn-list"></div></div>
    </div>`;
  const $ = s => root.querySelector(s);
  // ---- parsing (BigInt so IPv6 works the same way) ----
  function p4(s) {
    const m = s.split("."); if (m.length !== 4) return null;
    let n = 0n;
    for (const x of m) { if (!/^\d{1,3}$/.test(x) || +x > 255) return null; n = (n << 8n) + BigInt(+x); }
    return n;
  }
  function p6(s) {
    s = s.replace(/^\[|\]$/g, "").split("%")[0];
    if (s.includes(".")) { // ::ffff:1.2.3.4
      const i = s.lastIndexOf(":"), v4 = p4(s.slice(i + 1)); if (v4 === null) return null;
      s = s.slice(0, i + 1) + (v4 >> 16n).toString(16) + ":" + (v4 & 0xffffn).toString(16);
    }
    const halves = s.split("::"); if (halves.length > 2) return null;
    const a = halves[0] ? halves[0].split(":") : [], b = halves.length > 1 && halves[1] ? halves[1].split(":") : [];
    const fill = 8 - a.length - b.length;
    if ((halves.length === 1 && fill !== 0) || fill < 0) return null;
    const groups = [...a, ...Array(halves.length > 1 ? fill : 0).fill("0"), ...b];
    let n = 0n;
    for (const g of groups) { if (!/^[0-9a-f]{1,4}$/i.test(g)) return null; n = (n << 16n) + BigInt("0x" + g); }
    return n;
  }
  function f4(n) { return [24n, 16n, 8n, 0n].map(s => String((n >> s) & 255n)).join("."); }
  function f6(n) {
    const g = []; for (let i = 7; i >= 0; i--) g.push(((n >> BigInt(i * 16)) & 0xffffn).toString(16));
    // compress the longest run of zero groups
    let best = [-1, 0], cur = [-1, 0];
    g.forEach((x, i) => { if (x === "0") { if (cur[0] < 0) cur = [i, 0]; cur[1]++; if (cur[1] > best[1]) best = [...cur]; } else cur = [-1, 0]; });
    if (best[1] < 2) return g.join(":");
    return (g.slice(0, best[0]).join(":") + "::" + g.slice(best[0] + best[1]).join(":"));
  }
  const fmtBig = n => n.toLocaleString ? BigInt(n).toLocaleString(document.documentElement.lang || "en") : String(n);
  function parse(src) {
    src = src.trim();
    let [addr, pre] = src.split("/");
    const mask = $(".sn-mask").value;
    const v6 = addr.includes(":");
    const bits = v6 ? 128 : 32;
    const ip = v6 ? p6(addr) : p4(addr);
    if (ip === null) throw T("This is not a valid IP address.");
    let prefix;
    if (pre === undefined) prefix = v6 ? 64 : +mask;
    else if (/^\d+$/.test(pre)) prefix = +pre;
    else { const m = p4(pre); if (m === null) throw T("Invalid prefix or mask."); const s = m.toString(2).padStart(32, "0"); if (!/^1*0*$/.test(s)) throw T("This mask is not contiguous."); prefix = s.indexOf("0") < 0 ? 32 : s.indexOf("0"); }
    if (!(prefix >= 0 && prefix <= bits)) throw T("The prefix must be between 0 and {n}.", { n: bits });
    return { v6, bits, ip, prefix };
  }
  function calc({ v6, bits, ip, prefix }) {
    const B = BigInt(bits), P = BigInt(prefix);
    const all = (1n << B) - 1n, host = (1n << (B - P)) - 1n, mask = all ^ host;
    const net = ip & mask, bc = net | host, size = 1n << (B - P);
    return { v6, bits, ip, prefix, mask, net, bc, size, host };
  }
  function cls(ip) {
    const a = Number(ip >> 24n), n = f4(ip);
    if (a === 10 || (a === 172 && Number((ip >> 16n) & 255n) >= 16 && Number((ip >> 16n) & 255n) <= 31) || (a === 192 && Number((ip >> 16n) & 255n) === 168)) return T("Private (RFC 1918)");
    if (a === 127) return T("Loopback");
    if (a === 169 && n.startsWith("169.254.")) return T("Link-local");
    if (a === 100 && Number((ip >> 16n) & 255n) >= 64 && Number((ip >> 16n) & 255n) <= 127) return T("Carrier-grade NAT");
    if (a >= 224 && a <= 239) return T("Multicast");
    if (a >= 240) return T("Reserved");
    return T("Public");
  }
  function cls6(ip) {
    const top = ip >> 112n;
    if (ip === 1n) return T("Loopback");
    if ((top & 0xfe00n) === 0xfc00n) return T("Unique local (private)");
    if ((top & 0xffc0n) === 0xfe80n) return T("Link-local");
    if ((top & 0xff00n) === 0xff00n) return T("Multicast");
    if (top === 0x2001n && ((ip >> 96n) & 0xffffn) === 0xdb8n) return T("Documentation");
    if ((ip >> 32n) === 0xffffn) return T("IPv4-mapped");
    return (top & 0xe000n) === 0x2000n ? T("Global unicast (public)") : T("Reserved");
  }
  const row = (k, v) => `<tr><th>${k}</th><td><code>${K.esc(v)}</code> <button type="button" class="fn-copy" data-v="${K.esc(v)}">⧉</button></td></tr>`;
  function run() {
    $(".sn-err").textContent = "";
    const src = $(".sn-in").value;
    const v6 = src.includes(":");
    $(".sn-mask").hidden = src.includes("/") || v6;
    let c;
    try { c = calc(parse(src)); } catch (e) { $(".sn-err").className = "sn-err error-line"; $(".sn-err").textContent = String(e); $(".sn-out").innerHTML = $(".sn-list").innerHTML = ""; return; }
    localStorage.setItem("lw-subnet", src);
    const f = v6 ? f6 : f4;
    let rows;
    if (!v6) {
      const usable = c.prefix >= 31 ? c.size : c.size - 2n;
      const first = c.prefix >= 31 ? c.net : c.net + 1n, last = c.prefix >= 31 ? c.bc : c.bc - 1n;
      rows = row(T("Address"), f(c.ip)) + row("CIDR", `${f(c.net)}/${c.prefix}`) + row(T("Subnet mask"), f(c.mask)) + row(T("Wildcard mask"), f(c.host)) +
        row(T("Network address"), f(c.net)) + row(T("Broadcast address"), f(c.bc)) + row(T("First usable host"), f(first)) + row(T("Last usable host"), f(last)) +
        row(T("Usable hosts"), fmtBig(usable)) + row(T("Address type"), cls(c.ip)) + row(T("Binary mask"), c.mask.toString(2).padStart(32, "0").match(/.{8}/g).join(".")) +
        row(T("Reverse DNS zone"), f(c.net).split(".").slice(0, Math.max(1, Math.floor(c.prefix / 8))).reverse().join(".") + ".in-addr.arpa");
    } else {
      rows = row(T("Address"), f(c.ip)) + row(T("Full form"), c.ip.toString(16).padStart(32, "0").match(/.{4}/g).join(":")) + row("CIDR", `${f(c.net)}/${c.prefix}`) +
        row(T("First address"), f(c.net)) + row(T("Last address"), f(c.bc)) + row(T("Addresses"), c.prefix >= 64 ? fmtBig(c.size) : `2^${128 - c.prefix}`) + row(T("Address type"), cls6(c.ip));
    }
    $(".sn-out").innerHTML = rows;
    // split
    const sel = $(".sn-split"), prev = +sel.value;
    const max = Math.min(c.bits, c.prefix + 16);
    sel.innerHTML = "";
    for (let p = c.prefix + 1; p <= max; p++) sel.insertAdjacentHTML("beforeend", `<option value="${p}">/${p} · ${v6 && p - c.prefix > 30 ? "2^" + (p - c.prefix) : fmtBig(1n << BigInt(p - c.prefix))} ${T("subnets")}</option>`);
    if (!sel.options.length) { $(".sn-splitinfo").textContent = T("This network cannot be split further."); $(".sn-list").innerHTML = ""; }
    else {
      sel.value = prev > c.prefix && prev <= max ? String(prev) : String(Math.min(max, c.prefix + (v6 ? 16 : 2)));
      split(c);
    }
    root.querySelectorAll(".fn-copy").forEach(b => b.addEventListener("click", () => window.Color.copy(b.dataset.v, b)));
  }
  function split(c) {
    const p = +$(".sn-split").value, n = 1n << BigInt(p - c.prefix), step = 1n << BigInt(c.bits - p);
    const f = c.v6 ? f6 : f4, show = n > 256n ? 256 : Number(n);
    $(".sn-splitinfo").textContent = T("{n} subnets with {x} addresses each.", { n: fmtBig(n), x: fmtBig(step) }) + (n > 256n ? " " + T("Showing the first 256.") : "");
    const out = [];
    for (let i = 0n; i < BigInt(show); i++) { const s = c.net + i * step; out.push(`<li><code>${f(s)}/${p}</code><small>${f(s)} – ${f(s + step - 1n)}</small></li>`); }
    $(".sn-list").innerHTML = `<ol class="sn-ol">${out.join("")}</ol>`;
  }
  for (let p = 32; p >= 0; p--) {
    const m = p === 0 ? 0n : ((1n << 32n) - 1n) ^ ((1n << BigInt(32 - p)) - 1n);
    $(".sn-mask").insertAdjacentHTML("beforeend", `<option value="${p}"${p === 24 ? " selected" : ""}>/${p} · ${f4(m)}</option>`);
  }
  $(".sn-in").value = localStorage.getItem("lw-subnet") || "192.168.1.10/24";
  $(".sn-in").addEventListener("input", run);
  $(".sn-mask").addEventListener("change", run);
  $(".sn-split").addEventListener("change", () => { try { split(calc(parse($(".sn-in").value))); } catch (_) { } });
  run();
})();
