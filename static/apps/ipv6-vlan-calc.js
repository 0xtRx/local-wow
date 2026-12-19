// IPv6 & VLAN calculator: IPv6 subnets, EUI-64, ULA prefixes and an IPv4 VLAN plan (VLSM).
(() => {
  const { T, esc } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="x-tabs iv-tabs">${[["v6", "IPv6 subnet"], ["eui", "EUI-64"], ["ula", "ULA prefix"], ["vlan", "VLAN plan"]].map(([k, l], i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-t="${k}">${T(l)}</button>`).join("")}</div>
    <div class="card-panel x-stack" data-p="v6"><div class="x-row"><input type="text" class="iv-a x-mono" value="2001:db8:abcd:12::1/56" style="flex:1"><label class="x-row">${T("Split into")} /<input type="number" class="iv-split" value="64" min="1" max="128" style="width:70px"></label></div><div class="iv-v6out"></div></div>
    <div class="card-panel x-stack" data-p="eui" hidden><div class="x-fields"><label>MAC<input type="text" class="iv-mac x-mono" value="b8:27:eb:12:34:56"></label><label>${T("Prefix (/64)")}<input type="text" class="iv-pre x-mono" value="2001:db8:1:2::/64"></label></div><div class="iv-euiout"></div></div>
    <div class="card-panel x-stack" data-p="ula" hidden><p class="x-faint">${T("Unique local addresses (fd00::/8) are IPv6's private ranges, like 192.168.x.x. The 40-bit ID is random, so two networks won't clash.")}</p><button type="button" class="btn primary iv-ulago">${T("New random prefix")}</button><div class="iv-ulaout"></div></div>
    <div class="card-panel x-stack" data-p="vlan" hidden><div class="x-row"><label class="x-row">${T("Address block")}<input type="text" class="iv-base x-mono" value="10.10.0.0/16"></label></div>
      <table class="x-table iv-vt"><tr><th>VLAN ID</th><th>${T("Name")}</th><th>${T("Devices")}</th><th></th></tr></table>
      <div class="x-row"><button type="button" class="btn ghost small iv-add">+ VLAN</button><button type="button" class="btn ghost small iv-csv">CSV</button><button type="button" class="btn ghost small iv-md">Markdown</button></div>
      <div class="iv-vout x-scroll"></div><details><summary>${T("Config snippets")}</summary><pre class="x-term iv-cfg"></pre></details></div></div>`;
  const $ = s => root.querySelector(s);
  // ---------- IPv6 helpers (BigInt) ----------
  function parse6(s) {
    s = s.trim().toLowerCase().replace(/^\[|\]$/g, "");
    let v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
    if (v4) { const p = v4[1].split(".").map(Number); s = s.slice(0, -v4[1].length) + ((p[0] << 8) | p[1]).toString(16) + ":" + ((p[2] << 8) | p[3]).toString(16); }
    const halves = s.split("::"); if (halves.length > 2) throw new Error(T("Not a valid IPv6 address."));
    const a = halves[0] ? halves[0].split(":") : [], b = halves.length > 1 && halves[1] ? halves[1].split(":") : [];
    const fill = halves.length > 1 ? 8 - a.length - b.length : 0; if (fill < 0 || (halves.length === 1 && a.length !== 8)) throw new Error(T("Not a valid IPv6 address."));
    const g = [...a, ...Array(fill).fill("0"), ...b];
    if (g.some(x => !/^[0-9a-f]{1,4}$/.test(x))) throw new Error(T("Not a valid IPv6 address."));
    return g.reduce((n, x) => (n << 16n) | BigInt(parseInt(x, 16)), 0n);
  }
  const groups = n => [...Array(8)].map((_, i) => Number((n >> BigInt(112 - i * 16)) & 0xffffn));
  const full6 = n => groups(n).map(x => x.toString(16).padStart(4, "0")).join(":");
  function short6(n) {
    const g = groups(n); let best = [-1, 0];
    for (let i = 0; i < 8;) { if (g[i]) { i++; continue; } let j = i; while (j < 8 && !g[j]) j++; if (j - i > best[1] && j - i > 1) best = [i, j - i]; i = j; }
    const h = g.map(x => x.toString(16));
    return best[0] < 0 ? h.join(":") : h.slice(0, best[0]).join(":") + "::" + h.slice(best[0] + best[1]).join(":");
  }
  const MASK = p => p === 0 ? 0n : ((1n << 128n) - 1n) ^ ((1n << BigInt(128 - p)) - 1n);
  function kind(n) {
    const inNet = (pre, p) => (n & MASK(p)) === parse6(pre);
    return inNet("::1", 128) ? T("loopback") : inNet("fe80::", 10) ? T("link-local") : inNet("fc00::", 7) ? T("unique local (private)") : inNet("ff00::", 8) ? T("multicast")
      : inNet("2001:db8::", 32) ? T("documentation") : inNet("::ffff:0:0", 96) ? T("IPv4-mapped") : inNet("2000::", 3) ? T("global unicast (public)") : T("other");
  }
  const big = p => { const e = 128 - p; return e < 50 ? (2n ** BigInt(e)).toLocaleString() : `2^${e}`; };
  const row = (k, v) => `<tr><td>${k}</td><td class="x-mono">${v}</td></tr>`;
  function v6() {
    try {
      const [a, pp] = $(".iv-a").value.split("/"), n = parse6(a), p = Math.max(0, Math.min(128, +(pp ?? 64) || 0)), net = n & MASK(p), last = net | (((1n << BigInt(128 - p)) - 1n));
      const nib = full6(n).replace(/:/g, "").split("").reverse().join(".") + ".ip6.arpa";
      let html = `<table class="x-table">${row(T("Compressed"), short6(n))}${row(T("Expanded"), full6(n))}${row(T("Type"), esc(kind(n)))}${row(T("Network"), short6(net) + "/" + p)}
        ${row(T("First address"), short6(net))}${row(T("Last address"), short6(last))}${row(T("Addresses"), big(p))}${row("Reverse DNS", nib)}</table>`;
      const s = +$(".iv-split").value;
      if (s > p && s <= 128) {
        const count = 1n << BigInt(s - p), show = count > 64n ? 64 : Number(count);
        html += `<h4>${T("{n} subnets of /{s}", { n: count < 10n ** 15n ? count.toLocaleString() : `2^${s - p}`, s })}</h4><div class="iv-subs">${[...Array(show)].map((_, i) => `<code>${short6(net | (BigInt(i) << BigInt(128 - s)))}/${s}</code>`).join("")}${count > 64n ? " …" : ""}</div>`;
      }
      $(".iv-v6out").innerHTML = html;
    } catch (e) { $(".iv-v6out").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  function eui() {
    try {
      const hex = $(".iv-mac").value.replace(/[^0-9a-f]/gi, "").toLowerCase(); if (hex.length !== 12) throw new Error(T("Enter a MAC address with 12 hex digits."));
      const b = hex.match(/../g).map(x => parseInt(x, 16)); b[0] ^= 2;
      const id = [b[0], b[1], b[2], 0xff, 0xfe, b[3], b[4], b[5]], iid = id.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
      const net = parse6($(".iv-pre").value.split("/")[0]) & MASK(64), addr = net | iid;
      $(".iv-euiout").innerHTML = `<table class="x-table">${row(T("Interface ID"), [0, 2, 4, 6].map(i => ((id[i] << 8) | id[i + 1]).toString(16)).join(":"))}${row(T("Address"), short6(addr))}${row("Link-local", short6(parse6("fe80::") | iid))}</table>
        <p class="x-faint">${T("Many devices use random privacy addresses instead of EUI-64 for outgoing connections.")}</p>`;
    } catch (e) { $(".iv-euiout").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  function ula() {
    const r = crypto.getRandomValues(new Uint8Array(5)), pre = parse6(`fd${r[0].toString(16).padStart(2, "0")}:${((r[1] << 8) | r[2]).toString(16)}:${((r[3] << 8) | r[4]).toString(16)}::`);
    $(".iv-ulaout").innerHTML = `<table class="x-table">${row(T("Your prefix"), `<b>${short6(pre)}/48</b>`)}${row(T("First /64 networks"), [0, 1, 2, 10, 20].map(i => short6(pre | (BigInt(i) << 64n)) + "/64").join("<br>"))}${row(T("Networks"), "65,536 × /64")}</table>`;
  }
  // ---------- VLAN plan (IPv4 VLSM) ----------
  let vlans = JSON.parse(localStorage.getItem("lw-vlans") || "null") || [{ id: 10, name: "Management", n: 20 }, { id: 20, name: "Servers", n: 50 }, { id: 30, name: "Clients", n: 200 }, { id: 40, name: "IoT", n: 60 }, { id: 50, name: "Guests", n: 100 }];
  const ip4 = s => s.split(".").reduce((a, x) => (a * 256) + (+x), 0), str4 = n => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join(".");
  let plan = [];
  function vlan() {
    localStorage.setItem("lw-vlans", JSON.stringify(vlans));
    root.querySelectorAll(".iv-vrow").forEach(r => r.remove());
    $(".iv-vt").insertAdjacentHTML("beforeend", vlans.map((v, i) => `<tr class="iv-vrow"><td><input type="number" data-i="${i}" data-k="id" value="${v.id}" min="1" max="4094" style="width:80px"></td><td><input type="text" data-i="${i}" data-k="name" value="${esc(v.name)}"></td><td><input type="number" data-i="${i}" data-k="n" value="${v.n}" min="1" style="width:90px"></td><td><button type="button" class="x-icon-btn" data-del="${i}">✕</button></td></tr>`).join(""));
    try {
      const [b, bp] = $(".iv-base").value.trim().split("/"); if (!/^\d+\.\d+\.\d+\.\d+$/.test(b) || !(+bp >= 8 && +bp <= 30)) throw new Error(T("Enter an address block like 10.10.0.0/16."));
      const start = Math.floor(ip4(b) / 2 ** (32 - bp)) * 2 ** (32 - bp), end = start + 2 ** (32 - bp);
      let cur = start; plan = [];
      for (const v of [...vlans].sort((x, y) => y.n - x.n)) {
        const host = Math.max(2, Math.ceil(Math.log2(v.n + 3))), size = 2 ** host; // +network, broadcast, gateway
        cur = Math.ceil(cur / size) * size;
        if (cur + size > end) throw new Error(T("The block is too small for VLAN {v}.", { v: v.id }));
        plan.push({ ...v, net: str4(cur), prefix: 32 - host, mask: str4(2 ** 32 - size), gw: str4(cur + 1), first: str4(cur + 2), last: str4(cur + size - 2), bc: str4(cur + size - 1), usable: size - 2 });
        cur += size;
      }
      plan.sort((x, y) => x.id - y.id);
      $(".iv-vout").innerHTML = `<table class="x-table"><tr><th>VLAN</th><th>${T("Name")}</th><th>${T("Network")}</th><th>${T("Mask")}</th><th>${T("Gateway")}</th><th>${T("Range")}</th><th>Broadcast</th><th class="num">${T("Usable")}</th></tr>
        ${plan.map(p => `<tr><td><b>${p.id}</b></td><td>${esc(p.name)}</td><td class="x-mono">${p.net}/${p.prefix}</td><td class="x-mono">${p.mask}</td><td class="x-mono">${p.gw}</td><td class="x-mono">${p.first} – ${p.last}</td><td class="x-mono">${p.bc}</td><td class="num">${p.usable} <span class="x-faint">(${T("{n} needed", { n: p.n })})</span></td></tr>`).join("")}</table>
        <p class="x-faint">${T("{u} of {t} addresses used", { u: plan.reduce((a, p) => a + p.usable + 2, 0).toLocaleString(), t: (end - start).toLocaleString() })}</p>`;
      $(".iv-cfg").textContent = `! Cisco IOS\n${plan.map(p => `vlan ${p.id}\n name ${p.name.replace(/\s+/g, "_")}\ninterface Vlan${p.id}\n ip address ${p.gw} ${p.mask}`).join("\n")}\n\n# MikroTik RouterOS\n${plan.map(p => `/interface vlan add interface=bridge name=vlan${p.id}-${p.name.replace(/\s+/g, "-")} vlan-id=${p.id}\n/ip address add address=${p.gw}/${p.prefix} interface=vlan${p.id}-${p.name.replace(/\s+/g, "-")}`).join("\n")}\n\n# OpenWrt (/etc/config/network)\n${plan.map(p => `config interface '${p.name.toLowerCase().replace(/\W+/g, "")}'\n\toption device 'br-lan.${p.id}'\n\toption proto 'static'\n\toption ipaddr '${p.gw}'\n\toption netmask '${p.mask}'`).join("\n\n")}`;
    } catch (e) { $(".iv-vout").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; plan = []; }
  }
  root.addEventListener("click", e => {
    const t = e.target.closest("[data-t]"); if (t) { root.querySelectorAll("[data-t]").forEach(b => b.classList.toggle("active", b === t)); root.querySelectorAll("[data-p]").forEach(p => { p.hidden = p.dataset.p !== t.dataset.t; }); }
    if (e.target.closest(".iv-ulago")) ula();
    if (e.target.closest(".iv-add")) { vlans.push({ id: (Math.max(0, ...vlans.map(v => v.id)) + 10), name: "VLAN", n: 20 }); vlan(); }
    const d = e.target.closest("[data-del]"); if (d) { vlans.splice(+d.dataset.del, 1); vlan(); }
    if (e.target.closest(".iv-csv")) window.Color.download("vlan-plan.csv", "\ufeffVLAN;Name;Network;Mask;Gateway;First;Last;Broadcast;Usable\r\n" + plan.map(p => [p.id, p.name, `${p.net}/${p.prefix}`, p.mask, p.gw, p.first, p.last, p.bc, p.usable].join(";")).join("\r\n"), "text/csv");
    if (e.target.closest(".iv-md")) window.Color.copy("| VLAN | Name | Network | Gateway | Range |\n|---|---|---|---|---|\n" + plan.map(p => `| ${p.id} | ${p.name} | ${p.net}/${p.prefix} | ${p.gw} | ${p.first} – ${p.last} |`).join("\n"));
  });
  root.addEventListener("input", e => {
    if (e.target.matches(".iv-a, .iv-split")) v6();
    if (e.target.matches(".iv-mac, .iv-pre")) eui();
    if (e.target.matches(".iv-base")) vlan();
    const i = e.target.dataset.i; if (i != null) { const k = e.target.dataset.k; vlans[+i][k] = k === "name" ? e.target.value : +e.target.value; clearTimeout(vlan.t); vlan.t = setTimeout(() => { const f = document.activeElement; const sel = f && f.dataset.i != null ? `[data-i="${f.dataset.i}"][data-k="${f.dataset.k}"]` : null; vlan(); if (sel) { const n = root.querySelector(sel); n && n.focus(); } }, 500); }
  });
  v6(); eui(); ula(); vlan();
})();
