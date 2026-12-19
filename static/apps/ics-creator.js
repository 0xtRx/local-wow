// Calendar Event Creator: .ics files with time zone, reminder and repeats.
(() => {
  const { T, esc, save, lang } = window.LWX;
  const root = document.getElementById("app-root");
  const ZONES = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : ["Europe/Berlin", "UTC"];
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  root.innerHTML = `<div class="x-split"><div class="card-panel x-stack"><div class="x-fields">
      <label class="wide">${T("Title")}<input type="text" class="ic-title" placeholder="${T("Team meeting")}"></label>
      <label class="check wide"><input type="checkbox" class="ic-allday"> ${T("All day")}</label>
      <label>${T("Starts")}<input type="datetime-local" class="ic-start"></label><label>${T("Ends")}<input type="datetime-local" class="ic-end"></label>
      <label class="wide">${T("Time zone")}<input type="text" class="ic-tz" list="ic-zones" value="${here}"><datalist id="ic-zones">${ZONES.map(z => `<option value="${z}">`).join("")}</datalist></label>
      <label class="wide">${T("Place or video link")}<input type="text" class="ic-loc"></label>
      <label class="wide">${T("Description")}<textarea class="ic-desc" rows="3"></textarea></label>
      <label>${T("Reminder")}<select class="ic-alarm"><option value="">${T("None")}</option><option value="PT10M">${T("10 minutes before")}</option><option value="PT30M" selected>${T("30 minutes before")}</option><option value="PT1H">${T("1 hour before")}</option><option value="P1D">${T("1 day before")}</option></select></label>
      <label>${T("Repeat")}<select class="ic-rep"><option value="">${T("Never")}</option><option value="DAILY">${T("Daily")}</option><option value="WEEKLY">${T("Weekly")}</option><option value="MONTHLY">${T("Monthly")}</option><option value="YEARLY">${T("Yearly")}</option></select></label>
      <label class="ic-cnt-l">${T("How many times")}<input type="number" class="ic-cnt" value="10" min="1"></label>
      <label class="wide">${T("Invite (emails, comma separated, optional)")}<input type="text" class="ic-att"></label></div>
      <div class="x-row"><button type="button" class="btn ghost ic-add">+ ${T("Add another event to the file")}</button></div><div class="ic-list"></div></div>
    <div class="card-panel x-stack"><div class="x-row"><h3 style="flex:1;margin:0">${T("Calendar file")}</h3><button type="button" class="btn ghost small ic-copy">${T("Copy")}</button><button type="button" class="btn primary small ic-dl">${T("Download .ics")}</button></div>
      <pre class="code-out ic-out" style="min-height:360px"></pre><p class="hint-line">${T("Open the .ics file or attach it to an email: Outlook, Google Calendar, Apple Calendar and Thunderbird all understand it.")}</p></div></div>`;
  const $ = s => root.querySelector(s);
  let events = [];
  const pad = n => String(n).padStart(2, "0");
  const local = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const h = location.hash.match(/start=([^&]+)/);
  const s0 = h ? new Date(decodeURIComponent(h[1])) : (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d; })();
  $(".ic-start").value = local(s0); $(".ic-end").value = local(new Date(s0.getTime() + 3600000));
  function offsetMin(zone, date) {
    try {
      const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date);
      const g = t => +p.find(x => x.type === t).value;
      return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - date.getTime()) / 60000;
    } catch { return -date.getTimezoneOffset(); }
  }
  const utc = (val, tz) => { const [d, t] = val.split("T"), [y, m, dd] = d.split("-").map(Number), [hh, mm] = (t || "00:00").split(":").map(Number); const guess = Date.UTC(y, m - 1, dd, hh, mm); return new Date(guess - offsetMin(tz, new Date(guess)) * 60000); };
  const stamp = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const escI = s => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const fold = l => { const out = []; let s = l; while (new TextEncoder().encode(s).length > 74) { let n = 74; while (new TextEncoder().encode(s.slice(0, n)).length > 74) n--; out.push(s.slice(0, n)); s = " " + s.slice(n); } out.push(s); return out.join("\r\n"); };
  function current() {
    return { title: $(".ic-title").value || T("Event"), allday: $(".ic-allday").checked, start: $(".ic-start").value, end: $(".ic-end").value, tz: $(".ic-tz").value || "UTC", loc: $(".ic-loc").value,
      desc: $(".ic-desc").value, alarm: $(".ic-alarm").value, rep: $(".ic-rep").value, cnt: +$(".ic-cnt").value || 1, att: $(".ic-att").value };
  }
  function vevent(e) {
    const uid = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + Math.random()) + "@localwow";
    const L = ["BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${stamp(new Date())}`];
    if (e.allday) { const s = e.start.slice(0, 10).replace(/-/g, ""), en = new Date(e.end.slice(0, 10) || e.start.slice(0, 10)); en.setDate(en.getDate() + 1);
      L.push(`DTSTART;VALUE=DATE:${s}`, `DTEND;VALUE=DATE:${en.toISOString().slice(0, 10).replace(/-/g, "")}`); }
    else L.push(`DTSTART:${stamp(utc(e.start, e.tz))}`, `DTEND:${stamp(utc(e.end || e.start, e.tz))}`);
    L.push(`SUMMARY:${escI(e.title)}`);
    if (e.loc) L.push(`LOCATION:${escI(e.loc)}`);
    if (e.desc) L.push(`DESCRIPTION:${escI(e.desc)}`);
    if (/^https?:\/\//.test(e.loc)) L.push(`URL:${e.loc}`);
    if (e.rep) L.push(`RRULE:FREQ=${e.rep};COUNT=${e.cnt}`);
    e.att.split(",").map(x => x.trim()).filter(x => /@/.test(x)).forEach(a => L.push(`ATTENDEE;RSVP=TRUE;ROLE=REQ-PARTICIPANT:mailto:${a}`));
    if (e.alarm) L.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escI(e.title)}`, `TRIGGER:-${e.alarm}`, "END:VALARM");
    L.push("END:VEVENT");
    return L;
  }
  function ics() { return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LocalWOW//Calendar Event Creator//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", ...[...events, current()].flatMap(vevent), "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n"; }
  function render() {
    $(".ic-cnt-l").hidden = !$(".ic-rep").value;
    $(".ic-start").type = $(".ic-end").type = $(".ic-allday").checked ? "date" : "datetime-local";
    $(".ic-out").textContent = ics();
    $(".ic-list").innerHTML = events.length ? `<div class="x-faint">${T("Also in the file")}:</div>` + events.map((e, i) => `<div class="x-row"><span style="flex:1">${esc(e.title)} · ${esc(e.start.replace("T", " "))}</span><button class="x-icon-btn danger" data-rm="${i}">${T("Remove")}</button></div>`).join("") : "";
  }
  root.addEventListener("input", render); root.addEventListener("change", render);
  $(".ic-start").addEventListener("change", () => { if ($(".ic-end").value < $(".ic-start").value) $(".ic-end").value = $(".ic-allday").checked ? $(".ic-start").value : local(new Date(new Date($(".ic-start").value).getTime() + 3600000)); render(); });
  $(".ic-add").addEventListener("click", () => { events.push(current()); $(".ic-title").value = ""; render(); });
  root.addEventListener("click", e => { if (e.target.dataset.rm) { events.splice(+e.target.dataset.rm, 1); render(); } });
  $(".ic-copy").addEventListener("click", () => window.Color.copy(ics()));
  $(".ic-dl").addEventListener("click", () => save(`${(current().title || "event").replace(/[^\w-]+/g, "_")}.ics`, new Blob([ics()], { type: "text/calendar" })));
  render();
})();
