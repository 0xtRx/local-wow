// Login & Fail2ban log: SSH logins, failed attempts, sudo and Fail2ban jails.
(() => {
  const { T, esc, get, post, when, ago, num } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="x-row"><div class="x-tabs al-days">${[[1, "24 h"], [7, T("7 days")], [30, T("30 days")]].map(([d, l]) => `<button type="button" class="tab-btn${d === 7 ? " active" : ""}" data-d="${d}">${l}</button>`).join("")}</div>
      <button type="button" class="btn ghost small al-reload">↻</button><span class="x-faint al-src" style="flex:1"></span></div>
    <div class="x-stats al-sum"></div>
    <div class="card-panel"><div class="x-row"><h4 style="flex:1;margin:0">${T("Over time")}</h4><span class="rg-legend"><span><i style="background:#e5534b"></i>${T("Failed")}</span><span><i style="background:#4f8ff7"></i>${T("Successful")}</span></span></div><div class="rg-plot"><canvas class="al-cv"></canvas><div class="rg-tip" hidden></div></div></div>
    <div class="card-panel x-stack"><div class="x-tabs al-tabs">${[["ips", "Addresses"], ["users", "User names tried"], ["logins", "Successful logins"], ["sudo", "sudo"], ["f2b", "Fail2ban"]].map(([k, l], i) => `<button type="button" class="tab-btn${i ? "" : " active"}" data-t="${k}">${T(l)}</button>`).join("")}</div>
      <div class="al-body x-scroll"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let days = 7, tab = "ips", d = null;
  const jailSel = () => d.fail2ban.jails.length ? `<select class="al-jail">${d.fail2ban.jails.map(j => `<option>${esc(j.name)}</option>`).join("")}</select>` : "";
  function body() {
    if (!d) return;
    const B = $(".al-body");
    if (tab === "ips") B.innerHTML = `${d.can_control && d.fail2ban.jails.length ? `<div class="x-row x-faint">${T("Jail for ban:")} ${jailSel()}</div>` : ""}<table class="x-table"><tr><th>${T("Address")}</th><th class="num">${T("Failed")}</th><th class="num">${T("Successful")}</th><th>${T("User names")}</th><th>${T("Last seen")}</th><th></th></tr>
      ${d.ips.map(i => `<tr><td class="x-mono">${esc(i.ip)} ${i.local ? `<span class="x-badge ok">${T("your network")}</span>` : ""}${banned(i.ip) ? ` <span class="x-badge bad">${T("banned")}</span>` : ""}</td><td class="num">${i.fails ? `<b class="x-bad">${num(i.fails)}</b>` : 0}</td><td class="num">${num(i.ok)}</td>
        <td class="x-faint">${i.users.map(esc).join(", ")}</td><td class="x-faint">${ago(i.last)}</td><td>${d.can_control && d.fail2ban.jails.length && !banned(i.ip) && !i.local ? `<button type="button" class="btn ghost small" data-ban="${esc(i.ip)}">${T("Ban")}</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6" class="x-faint">${T("Nothing found.")}</td></tr>`}</table>`;
    if (tab === "users") { const max = d.users[0]?.[1] || 1; B.innerHTML = `<table class="x-table"><tr><th>${T("User name")}</th><th class="num">${T("Attempts")}</th><th style="width:40%"></th></tr>${d.users.map(([u, n]) => `<tr><td class="x-mono">${esc(u || "–")}</td><td class="num">${num(n)}</td><td><div class="x-bar bad"><i style="width:${n / max * 100}%"></i></div></td></tr>`).join("") || `<tr><td colspan="3" class="x-faint">${T("Nothing found.")}</td></tr>`}</table>`; }
    if (tab === "logins") B.innerHTML = `<table class="x-table"><tr><th>${T("Time")}</th><th>${T("User")}</th><th>${T("From")}</th><th>${T("Method")}</th></tr>${d.logins.map(e => `<tr><td>${when(e.t)}</td><td><b>${esc(e.user)}</b></td><td class="x-mono">${esc(e.ip)}</td><td class="x-faint">${esc(e.method)}</td></tr>`).join("") || `<tr><td colspan="4" class="x-faint">${T("Nothing found.")}</td></tr>`}</table>`;
    if (tab === "sudo") B.innerHTML = `<table class="x-table"><tr><th>${T("Time")}</th><th>${T("User")}</th><th>${T("Command")}</th></tr>${d.sudo.map(e => `<tr><td>${when(e.t)}</td><td><b>${esc(e.user)}</b>${e.as_user && e.as_user !== "root" ? ` → ${esc(e.as_user)}` : ""}</td><td class="x-mono">${e.kind === "sudo_fail" ? `<span class="x-bad">${T("{n} wrong passwords", { n: e.count })}</span>` : esc(e.cmd)}</td></tr>`).join("") || `<tr><td colspan="3" class="x-faint">${T("Nothing found.")}</td></tr>`}</table>`;
    if (tab === "f2b") {
      const f = d.fail2ban;
      B.innerHTML = !f.installed ? `<p class="x-faint">${T("Fail2ban is not installed. It bans addresses that keep guessing passwords: sudo apt install fail2ban")}</p>` : f.error ? `<p class="sn-err">${esc(f.error)}</p>` :
        f.jails.map(j => `<div class="al-jailbox"><div class="x-row"><b style="flex:1">${esc(j.name)}</b><span class="x-faint">${T("{a} banned now, {b} in total · {c} failed", { a: j.banned_now, b: j.banned_total, c: j.failed_total })}</span></div>
          <div class="al-banned">${j.banned.map(ip => `<span class="x-badge">${esc(ip)}${d.can_control ? ` <button type="button" class="x-icon-btn" data-unban="${esc(ip)}" data-jail="${esc(j.name)}" title="${T("Unban")}">✕</button>` : ""}</span>`).join(" ") || `<span class="x-faint">${T("No banned addresses.")}</span>`}</div></div>`).join("") + (d.can_control ? "" : `<p class="x-faint">${T("To ban and unban here, set host_tools.fail2ban_control: true (needs root).")}</p>`);
    }
  }
  const banned = ip => d.fail2ban.jails.some(j => j.banned.includes(ip));
  function chart(hover) {
    const cv = $(".al-cv"), W = cv.parentElement.clientWidth, H = 150, dpr = devicePixelRatio || 1, L = 40, B = 20;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + "px";
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr);
    const ink = getComputedStyle(document.documentElement).getPropertyValue("--faint").trim();
    const end = Math.floor(Date.now() / 1000 / d.bucket) * d.bucket, n = Math.round(days * 86400 / d.bucket), start = end - (n - 1) * d.bucket;
    const map = new Map(d.timeline.map(r => [r[0], r])), max = Math.max(1, ...d.timeline.map(r => r[1] + r[2])), bw = (W - L) / n;
    ctx.font = "11px system-ui"; ctx.fillStyle = ink; ctx.textAlign = "right"; ctx.fillText(num(max), L - 6, 12); ctx.fillText("0", L - 6, H - B);
    for (let i = 0; i < n; i++) {
      const t = start + i * d.bucket, r = map.get(t) || [t, 0, 0], x = L + i * bw, h = (H - B - 6) / max;
      ctx.fillStyle = "#e5534b"; ctx.fillRect(x + 1, H - B - r[1] * h, Math.max(1, bw - 2), r[1] * h);
      ctx.fillStyle = "#4f8ff7"; ctx.fillRect(x + 1, H - B - (r[1] + r[2]) * h, Math.max(1, bw - 2), r[2] * h);
      if (i % Math.ceil(n / 6) === 0) { ctx.fillStyle = ink; ctx.textAlign = "left"; ctx.fillText(new Date(t * 1000).toLocaleString(document.documentElement.lang, d.bucket < 86400 ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit" }), x, H - 5); }
      if (hover === i) { const tip = cv.parentElement.querySelector(".rg-tip"); tip.hidden = false; tip.style.left = Math.min(x, W - 170) + "px"; tip.innerHTML = `<b>${new Date(t * 1000).toLocaleString()}</b><div>${T("Failed")}: ${r[1]}</div><div>${T("Successful")}: ${r[2]}</div>`; }
    }
    cv.onmousemove = e => { const i = Math.floor((e.clientX - cv.getBoundingClientRect().left - L) / bw); if (i >= 0 && i < n) chart(i); };
    cv.onmouseleave = () => { cv.parentElement.querySelector(".rg-tip").hidden = true; chart(); };
  }
  async function load() {
    try {
      d = await get(`/api/x/auth-log/?days=${days}`);
      $(".al-src").textContent = T("Source: {s}", { s: d.source });
      const c = d.counts;
      $(".al-sum").innerHTML = [[c.fail, "Failed attempts", c.fail ? "x-bad" : ""], [c.ips, "Addresses with failures", ""], [c.ok, "Successful logins", ""], [c.sudo, "sudo commands", ""],
        [d.fail2ban.jails.reduce((a, j) => a + j.banned_now, 0), "Banned now", ""]].map(([v, l, cl]) => `<div class="x-stat"><b class="${cl}">${num(v)}</b><span>${T(l)}</span></div>`).join("");
      chart(); body();
    } catch (e) { $(".al-body").innerHTML = `<p class="sn-err">${esc(e.message)}</p>`; }
  }
  root.addEventListener("click", async e => {
    const dd = e.target.closest("[data-d]"); if (dd) { days = +dd.dataset.d; root.querySelectorAll("[data-d]").forEach(x => x.classList.toggle("active", x === dd)); load(); return; }
    const t = e.target.closest("[data-t]"); if (t) { tab = t.dataset.t; root.querySelectorAll("[data-t]").forEach(x => x.classList.toggle("active", x === t)); body(); return; }
    if (e.target.closest(".al-reload")) load();
    try {
      const b = e.target.closest("[data-ban]"); if (b && confirm(T("Ban {ip}?", { ip: b.dataset.ban }))) { await post("/api/x/auth-log/fail2ban", { jail: $(".al-jail").value, ip: b.dataset.ban, action: "ban" }); load(); }
      const u = e.target.closest("[data-unban]"); if (u) { await post("/api/x/auth-log/fail2ban", { jail: u.dataset.jail, ip: u.dataset.unban, action: "unban" }); load(); }
    } catch (err) { window.Color.toast(err.message); }
  });
  addEventListener("resize", () => d && chart());
  load();
})();
