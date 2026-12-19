// Cron Job Editor: edit the server's crontab with readable schedules and next run times.
(() => {
  const { T, esc, get, post, lang } = window.LWX;
  const root = document.getElementById("app-root");
  const PRESETS = [["*/5 * * * *", T("Every 5 minutes")], ["0 * * * *", T("Every hour")], ["0 3 * * *", T("Every day at 03:00")], ["0 3 * * 1", T("Every Monday at 03:00")],
    ["0 4 1 * *", T("On the 1st of every month")], ["@reboot", T("At startup")]];
  root.innerHTML = `<div class="x-stack">
    <div class="card-panel x-stack"><div class="x-row"><div class="ce-mode x-muted" style="flex:1"></div>
      <div class="x-tabs"><button type="button" class="tab-btn active" data-v="list">${T("Jobs")}</button><button type="button" class="tab-btn" data-v="raw">${T("Text")}</button></div></div>
      <div class="ce-list"></div>
      <textarea class="code-out ce-raw" rows="16" spellcheck="false" hidden></textarea>
      <div class="x-row"><button type="button" class="btn ghost ce-add">+ ${T("Add job")}</button><span style="flex:1"></span>
        <span class="x-faint ce-dirty"></span><button type="button" class="btn primary ce-save">${T("Save crontab")}</button></div>
      <p class="sn-err ce-err"></p></div>
    <div class="card-panel x-stack ce-form" hidden><h3>${T("Job")}</h3>
      <div class="x-fields"><label class="wide">${T("Schedule")}<input type="text" class="ce-sched x-mono" spellcheck="false"></label>
        <label class="wide ce-user-l" hidden>${T("Run as user")}<input type="text" class="ce-user" value="root"></label>
        <label class="wide">${T("Command")}<input type="text" class="ce-cmd x-mono" spellcheck="false" placeholder="/usr/local/bin/backup.sh >> /var/log/backup.log 2>&1"></label>
        <label class="wide">${T("Note (shown as a comment above the job)")}<input type="text" class="ce-note"></label></div>
      <div class="ik-chips">${PRESETS.map(([v, l]) => `<button type="button" class="tab-btn" data-p="${v}">${l}</button>`).join("")}</div>
      <div class="x-note ce-human"></div>
      <div class="x-row"><button type="button" class="btn primary ce-ok">${T("Apply")}</button><button type="button" class="btn ghost ce-cancel">${T("Cancel")}</button></div></div>
    <div class="card-panel ce-sys" hidden><h3>${T("Other cron files on this system (read only)")}</h3><div class="ce-sys-list"></div></div></div>`;
  const $ = s => root.querySelector(s);
  let model = [], mode = "user", editing = -1, canSave = true, dirty = false;
  const SPECIAL = { "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *" };
  const NAMES = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12, sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  function field(s, lo, hi) {
    const out = new Set();
    for (const part of s.toLowerCase().split(",")) {
      const [r, step] = part.split("/"); let a = lo, b = hi;
      if (r !== "*" && r !== "?") { const [x, y] = r.split("-").map(v => NAMES[v] ?? parseInt(v, 10)); a = x; b = y ?? (step ? hi : x); }
      if (isNaN(a) || isNaN(b)) return null;
      for (let v = a; v <= b; v += +(step || 1)) out.add(v === 7 && hi === 6 ? 0 : v);
    }
    return out;
  }
  function parse(expr) {
    expr = SPECIAL[expr] || expr;
    const f = expr.trim().split(/\s+/);
    if (f.length !== 5) return null;
    const p = [field(f[0], 0, 59), field(f[1], 0, 23), field(f[2], 1, 31), field(f[3], 1, 12), field(f[4], 0, 6)];
    if (p.some(x => !x)) return null;
    return { m: p[0], h: p[1], dom: p[2], mon: p[3], dow: p[4], domAny: f[2] === "*", dowAny: f[4] === "*", raw: f };
  }
  function next(c, n = 3) {
    const out = [], d = new Date(); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
    for (let i = 0; i < 600000 && out.length < n; i++) {
      const dayOk = c.domAny && c.dowAny ? true : c.domAny ? c.dow.has(d.getDay()) : c.dowAny ? c.dom.has(d.getDate()) : c.dom.has(d.getDate()) || c.dow.has(d.getDay());
      if (!c.mon.has(d.getMonth() + 1) || !dayOk) { d.setDate(d.getDate() + 1); d.setHours(0, 0); continue; }
      if (!c.h.has(d.getHours())) { d.setHours(d.getHours() + 1, 0); continue; }
      if (c.m.has(d.getMinutes())) out.push(new Date(d));
      d.setMinutes(d.getMinutes() + 1);
    }
    return out;
  }
  const pad = n => String(n).padStart(2, "0");
  const dayName = i => new Date(2024, 0, 7 + i).toLocaleDateString(lang, { weekday: "long" });
  function human(expr) {
    if (expr === "@reboot") return T("At startup");
    const c = parse(expr);
    if (!c) return "";
    const [m, h, dom, mon, dow] = c.raw;
    const at = /^\d+$/.test(m) && /^\d+$/.test(h) ? `${pad(h)}:${pad(m)}` : null;
    if (/^\*\/\d+$/.test(m) && h === "*" && dom === "*" && mon === "*" && dow === "*") return T("Every {n} minutes", { n: m.slice(2) });
    if (m === "*" && h === "*" && dom === "*" && mon === "*" && dow === "*") return T("Every minute");
    if (/^\d+$/.test(m) && h === "*" && dom === "*" && mon === "*" && dow === "*") return T("Every hour at minute {m}", { m });
    if (/^\d+$/.test(m) && /^\*\/\d+$/.test(h) && dom === "*" && dow === "*") return T("Every {n} hours at minute {m}", { n: h.slice(2), m });
    if (at && dom === "*" && mon === "*" && dow === "*") return T("Every day at {t}", { t: at });
    if (at && dom === "*" && mon === "*") return T("Every {d} at {t}", { d: [...c.dow].map(dayName).join(", "), t: at });
    if (at && /^\d+$/.test(dom) && mon === "*" && dow === "*") return T("On day {d} of every month at {t}", { d: dom, t: at });
    return T("Custom schedule");
  }
  function parseText(text) {
    const withUser = mode === "file";
    return text.replace(/\n$/, "").split("\n").map(raw => {
      const s = raw.trim();
      if (!s) return { type: "blank", raw };
      if (/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(s)) return { type: "env", raw };
      let body = s, enabled = true;
      if (s.startsWith("#")) { body = s.replace(/^#+\s*/, ""); enabled = false; }
      const parts = body.split(/\s+/);
      const nSched = parts[0]?.startsWith("@") ? 1 : 5;
      const sched = parts.slice(0, nSched).join(" ");
      const ok = nSched === 1 ? (sched === "@reboot" || SPECIAL[sched]) : parse(sched);
      if (ok && parts.length > nSched + (withUser ? 1 : 0)) {
        return { type: "job", enabled, schedule: sched, user: withUser ? parts[nSched] : "", command: parts.slice(nSched + (withUser ? 1 : 0)).join(" "), raw };
      }
      return { type: s.startsWith("#") ? "comment" : "other", raw };
    });
  }
  const line = j => `${j.enabled ? "" : "# "}${j.schedule} ${mode === "file" ? (j.user || "root") + " " : ""}${j.command}`;
  const toText = () => model.map(x => x.type === "job" ? line(x) : x.raw).join("\n") + "\n";
  function markDirty() { dirty = true; $(".ce-dirty").textContent = T("Not saved yet"); }
  function render() {
    const jobs = model.map((x, i) => ({ ...x, i })).filter(x => x.type === "job");
    $(".ce-list").innerHTML = jobs.length ? `<div class="x-scroll"><table class="x-table"><tr><th></th><th>${T("When")}</th>${mode === "file" ? `<th>${T("User")}</th>` : ""}<th>${T("Command")}</th><th>${T("Next run")}</th><th></th></tr>
      ${jobs.map(j => { const prev = model[j.i - 1]; const note = prev && prev.type === "comment" ? prev.raw.replace(/^#+\s*/, "") : "";
        const c = j.schedule === "@reboot" ? null : parse(j.schedule), nx = c && j.enabled ? next(c, 1)[0] : null;
        return `<tr class="${j.enabled ? "" : "dim"}"><td><input type="checkbox" data-en="${j.i}" ${j.enabled ? "checked" : ""} title="${T("Enabled")}"></td>
        <td><b>${esc(human(j.schedule))}</b><div class="x-mono x-faint">${esc(j.schedule)}</div></td>${mode === "file" ? `<td>${esc(j.user)}</td>` : ""}
        <td class="x-mono">${note ? `<div class="x-faint"># ${esc(note)}</div>` : ""}${esc(j.command)}</td>
        <td class="x-faint">${nx ? nx.toLocaleString(lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–"}</td>
        <td><div class="x-actions"><button class="x-icon-btn" data-ed="${j.i}">${T("Edit")}</button><button class="x-icon-btn danger" data-del="${j.i}">${T("Delete")}</button></div></td></tr>`; }).join("")}</table></div>`
      : `<p class="x-empty">${T("No cron jobs yet.")}</p>`;
  }
  function form(i) {
    editing = i;
    const j = i >= 0 ? model[i] : { schedule: "0 3 * * *", user: "root", command: "" };
    const prev = i > 0 && model[i - 1].type === "comment" ? model[i - 1].raw.replace(/^#+\s*/, "") : "";
    $(".ce-sched").value = j.schedule; $(".ce-user").value = j.user || "root"; $(".ce-cmd").value = j.command; $(".ce-note").value = prev;
    $(".ce-user-l").hidden = mode !== "file";
    $(".ce-form").hidden = false; upd(); $(".ce-form").scrollIntoView({ behavior: "smooth" }); $(".ce-cmd").focus();
  }
  function upd() {
    const s = $(".ce-sched").value.trim(), c = s === "@reboot" ? null : parse(s);
    $(".ce-human").innerHTML = s === "@reboot" ? T("At startup") : c ? `<b>${esc(human(s))}</b><br>${T("Next runs")}: ${next(c, 3).map(d => d.toLocaleString(lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })).join(" · ")}`
      : `<span class="sn-err">${T("This schedule is not valid. Use five fields: minute hour day month weekday.")}</span>`;
  }
  async function load() {
    try {
      const j = await get("/api/x/cron-editor/");
      mode = j.mode; canSave = j.can_save;
      $(".ce-mode").innerHTML = mode === "file" ? T("Editing the cron file {f}", { f: `<code>${esc(j.file)}</code>` }) : T("Editing the crontab of the user {u}", { u: `<code>${esc(j.user || "?")}</code>` });
      model = parseText(j.text); $(".ce-raw").value = j.text; render();
      $(".ce-save").disabled = !canSave;
      if (!canSave) $(".ce-dirty").textContent = T("Changes are switched off in settings.yaml (host_tools.allow_changes).");
      if (j.system.length) { $(".ce-sys").hidden = false; $(".ce-sys-list").innerHTML = j.system.map(f => `<details><summary class="x-mono">${esc(f.name)}</summary><pre class="code-out">${esc(f.text)}</pre></details>`).join(""); }
    } catch (e) { $(".ce-err").textContent = e.message; }
  }
  root.addEventListener("click", e => {
    const t = e.target;
    if (t.dataset.ed) form(+t.dataset.ed);
    if (t.dataset.del && confirm(T("Delete this job?"))) { const i = +t.dataset.del; const n = i > 0 && model[i - 1].type === "comment" ? 2 : 1; model.splice(i - n + 1, n); markDirty(); render(); }
    if (t.dataset.p) { $(".ce-sched").value = t.dataset.p; upd(); }
    if (t.dataset.v) {
      root.querySelectorAll("[data-v]").forEach(b => b.classList.toggle("active", b === t));
      const raw = t.dataset.v === "raw";
      if (raw) $(".ce-raw").value = toText(); else { model = parseText($(".ce-raw").value); render(); }
      $(".ce-raw").hidden = !raw; $(".ce-list").hidden = raw; $(".ce-add").hidden = raw;
    }
  });
  root.addEventListener("change", e => { if (e.target.dataset.en) { model[+e.target.dataset.en].enabled = e.target.checked; markDirty(); render(); } });
  $(".ce-sched").addEventListener("input", upd);
  $(".ce-raw").addEventListener("input", markDirty);
  $(".ce-add").addEventListener("click", () => form(-1));
  $(".ce-cancel").addEventListener("click", () => { $(".ce-form").hidden = true; });
  $(".ce-ok").addEventListener("click", () => {
    const s = $(".ce-sched").value.trim(), cmd = $(".ce-cmd").value.trim(), note = $(".ce-note").value.trim();
    if (!(s === "@reboot" || SPECIAL[s] || parse(s)) || !cmd) { window.Color.toast(T("Enter a valid schedule and a command.")); return; }
    const job = { type: "job", enabled: editing >= 0 ? model[editing].enabled : true, schedule: s, user: $(".ce-user").value.trim() || "root", command: cmd };
    if (editing >= 0) {
      model[editing] = job;
      const hasNote = editing > 0 && model[editing - 1].type === "comment";
      if (hasNote && note) model[editing - 1].raw = "# " + note; else if (hasNote && !note) model.splice(editing - 1, 1); else if (note) model.splice(editing, 0, { type: "comment", raw: "# " + note });
    } else {
      if (model.length && model[model.length - 1].type !== "blank") model.push({ type: "blank", raw: "" });
      if (note) model.push({ type: "comment", raw: "# " + note });
      model.push(job);
    }
    $(".ce-form").hidden = true; markDirty(); render();
  });
  $(".ce-save").addEventListener("click", async () => {
    $(".ce-err").textContent = "";
    const text = $(".ce-raw").hidden ? toText() : $(".ce-raw").value;
    try { await post("/api/x/cron-editor/save", { text }); dirty = false; $(".ce-dirty").textContent = ""; window.Color.toast(T("Saved.")); load(); }
    catch (e) { $(".ce-err").textContent = e.message; }
  });
  addEventListener("beforeunload", e => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
  load();
})();
