// vCard Editor: open, edit and create .vcf contacts, with a QR code for phones.
(() => {
  const { T, esc, save } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-side"><div class="card-panel x-stack"><div class="x-row"><button type="button" class="btn primary small vc-new">+ ${T("New contact")}</button><button type="button" class="btn ghost small vc-open">${T("Open .vcf")}</button><input type="file" class="vc-file" accept=".vcf,.vcard,text/vcard" hidden multiple></div>
      <input type="search" class="vc-q" placeholder="${T("Search")}"><div class="vc-list"></div>
      <div class="x-row"><button type="button" class="btn ghost small vc-all">${T("Download all ({n})", { n: "…" })}</button></div></div>
    <div class="x-stack"><div class="card-panel x-stack vc-form"></div><div class="card-panel x-row vc-qr-wrap"><div class="wg-qr vc-qr"></div><div class="x-stack" style="flex:1"><b>${T("Scan to add this contact on a phone")}</b><span class="x-faint">${T("The photo is left out of the QR code.")}</span>
      <div class="x-row"><button type="button" class="btn primary small vc-dl">${T("Download this contact")}</button><button type="button" class="btn ghost small vc-del">${T("Delete")}</button></div></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  let list = JSON.parse(localStorage.getItem("lw-vcards") || "[]"), cur = 0;
  const blank = () => ({ first: "", last: "", org: "", title: "", tel: [{ type: "CELL", v: "" }], email: [{ type: "WORK", v: "" }], street: "", city: "", zip: "", country: "", url: "", bday: "", note: "", photo: "" });
  if (!list.length) list.push(blank());
  const name = c => [c.first, c.last].filter(Boolean).join(" ") || c.org || T("New contact");
  function unesc(s) { return s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1"); }
  function qp(s) { return decodeURIComponent(s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, "%$1").replace(/%(?![0-9A-F]{2})/gi, "%25")); }
  function parse(text) {
    const out = [];
    text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split(/BEGIN:VCARD/i).slice(1).forEach(block => {
      const c = { ...blank(), tel: [], email: [] };
      block.split("\n").forEach(line => {
        const i = line.indexOf(":"); if (i < 0) return;
        const head = line.slice(0, i), params = head.toUpperCase().split(";"), key = params[0].replace(/^ITEM\d+\./, "");
        let val = line.slice(i + 1);
        if (params.some(p => p.includes("QUOTED-PRINTABLE"))) { try { val = qp(val); } catch { /* keep */ } }
        const type = (params.find(p => p.startsWith("TYPE=")) || params[1] || "").replace("TYPE=", "").split(",")[0] || "";
        if (key === "N") { const [l, f] = val.split(";"); c.last = unesc(l || ""); c.first = unesc(f || ""); }
        else if (key === "FN" && !c.first && !c.last) { const p = unesc(val).split(" "); c.first = p.shift() || ""; c.last = p.join(" "); }
        else if (key === "ORG") c.org = unesc(val.split(";")[0]);
        else if (key === "TITLE") c.title = unesc(val);
        else if (key === "TEL") c.tel.push({ type: /CELL/.test(type) ? "CELL" : /WORK/.test(type) ? "WORK" : /HOME/.test(type) ? "HOME" : "CELL", v: val.replace(/^tel:/i, "") });
        else if (key === "EMAIL") c.email.push({ type: /HOME/.test(type) ? "HOME" : "WORK", v: val });
        else if (key === "ADR") { const a = val.split(";"); c.street = unesc(a[2] || ""); c.city = unesc(a[3] || ""); c.zip = unesc(a[5] || ""); c.country = unesc(a[6] || ""); }
        else if (key === "URL") c.url = val;
        else if (key === "BDAY") c.bday = val.replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3").slice(0, 10);
        else if (key === "NOTE") c.note = unesc(val);
        else if (key === "PHOTO") c.photo = val.startsWith("data:") ? val : /^https?:/.test(val) ? "" : `data:image/${/PNG/.test(head.toUpperCase()) ? "png" : "jpeg"};base64,${val}`;
      });
      if (!c.tel.length) c.tel.push({ type: "CELL", v: "" }); if (!c.email.length) c.email.push({ type: "WORK", v: "" });
      out.push(c);
    });
    return out;
  }
  const e = s => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  function vcard(c, photo = true) {
    const L = ["BEGIN:VCARD", "VERSION:3.0", `N:${e(c.last)};${e(c.first)};;;`, `FN:${e(name(c))}`];
    if (c.org) L.push(`ORG:${e(c.org)}`); if (c.title) L.push(`TITLE:${e(c.title)}`);
    c.tel.filter(t => t.v.trim()).forEach(t => L.push(`TEL;TYPE=${t.type},VOICE:${t.v.trim()}`));
    c.email.filter(t => t.v.trim()).forEach(t => L.push(`EMAIL;TYPE=INTERNET,${t.type}:${t.v.trim()}`));
    if (c.street || c.city || c.zip || c.country) L.push(`ADR;TYPE=WORK:;;${e(c.street)};${e(c.city)};;${e(c.zip)};${e(c.country)}`);
    if (c.url) L.push(`URL:${c.url}`); if (c.bday) L.push(`BDAY:${c.bday}`); if (c.note) L.push(`NOTE:${e(c.note)}`);
    if (photo && c.photo) { const m = /^data:image\/(\w+);base64,(.*)$/.exec(c.photo); if (m) L.push(`PHOTO;ENCODING=b;TYPE=${m[1].toUpperCase().replace("JPG", "JPEG")}:${m[2]}`); }
    L.push("END:VCARD");
    return L.map(l => { const out = []; while (l.length > 75) { out.push(l.slice(0, 75)); l = " " + l.slice(75); } out.push(l); return out.join("\r\n"); }).join("\r\n") + "\r\n";
  }
  function persist() { try { localStorage.setItem("lw-vcards", JSON.stringify(list)); } catch { /* photos can be too big */ } }
  function side() {
    const q = $(".vc-q").value.toLowerCase();
    $(".vc-list").innerHTML = list.map((c, i) => ({ c, i })).filter(({ c }) => !q || JSON.stringify(c).toLowerCase().includes(q)).map(({ c, i }) => `<button type="button" class="vc-item ${i === cur ? "active" : ""}" data-i="${i}">${c.photo ? `<img src="${c.photo}" alt="">` : `<span class="vc-av">${esc((name(c)[0] || "?").toUpperCase())}</span>`}<span><b>${esc(name(c))}</b><small>${esc(c.org || c.email[0]?.v || "")}</small></span></button>`).join("");
    $(".vc-all").textContent = T("Download all ({n})", { n: list.length });
  }
  const multi = (k, types) => `<div class="wide x-stack" style="gap:6px"><span class="x-lbl">${k === "tel" ? T("Phone") : T("Email")}</span>${list[cur][k].map((t, i) => `<div class="x-row"><select data-m="${k}" data-j="${i}" data-p="type">${types.map(x => `<option value="${x[0]}" ${x[0] === t.type ? "selected" : ""}>${x[1]}</option>`).join("")}</select>
    <input type="${k === "tel" ? "tel" : "email"}" data-m="${k}" data-j="${i}" data-p="v" value="${esc(t.v)}"></div>`).join("")}<button type="button" class="x-icon-btn" data-more="${k}">+ ${k === "tel" ? T("Phone") : T("Email")}</button></div>`;
  function form() {
    const c = list[cur], f = (k, l, type = "text", wide = "") => `<label class="${wide}">${l}<input type="${type}" data-k="${k}" value="${esc(c[k])}"></label>`;
    $(".vc-form").innerHTML = `<div class="x-row"><label class="vc-photo">${c.photo ? `<img src="${c.photo}" alt="">` : `<span class="vc-av big">📷</span>`}<input type="file" accept="image/*" class="vc-ph" hidden></label>
      <div class="x-stack" style="flex:1"><b style="font-size:20px">${esc(name(c))}</b>${c.photo ? `<button type="button" class="x-icon-btn vc-noph" style="align-self:flex-start">${T("Remove photo")}</button>` : `<span class="x-faint">${T("Click to add a photo")}</span>`}</div></div>
      <div class="x-fields">${f("first", T("First name"))}${f("last", T("Last name"))}${f("org", T("Company"))}${f("title", T("Job title"))}
      ${multi("tel", [["CELL", T("Mobile")], ["WORK", T("Work")], ["HOME", T("Home")]])}${multi("email", [["WORK", T("Work")], ["HOME", T("Private")]])}
      ${f("street", T("Street"), "text", "wide")}${f("zip", T("Postal code"))}${f("city", T("City"))}${f("country", T("Country"))}${f("url", T("Website"), "url")}${f("bday", T("Birthday"), "date")}
      <label class="wide">${T("Note")}<textarea data-k="note" rows="2">${esc(c.note)}</textarea></label></div>`;
    qr();
  }
  let qt;
  function qr() {
    clearTimeout(qt);
    qt = setTimeout(async () => {
      const fd = new FormData(); fd.append("data", vcard(list[cur], false)); fd.append("kind", "svg"); fd.append("scale", "5"); fd.append("border", "2");
      const r = await fetch("/api/qr", { method: "POST", body: fd }); $(".vc-qr").innerHTML = r.ok ? await r.text() : "";
    }, 300);
  }
  root.addEventListener("input", ev => {
    const t = ev.target, c = list[cur];
    if (t.dataset.k) c[t.dataset.k] = t.value;
    else if (t.dataset.m) c[t.dataset.m][t.dataset.j][t.dataset.p] = t.value;
    else if (t.classList.contains("vc-q")) return side();
    else return;
    persist(); side(); qr();
  });
  root.addEventListener("change", ev => { if (ev.target.dataset.m && ev.target.tagName === "SELECT") { list[cur][ev.target.dataset.m][ev.target.dataset.j].type = ev.target.value; persist(); qr(); } });
  root.addEventListener("click", ev => {
    const it = ev.target.closest(".vc-item"); if (it) { cur = +it.dataset.i; side(); form(); }
    if (ev.target.dataset.more) { list[cur][ev.target.dataset.more].push({ type: ev.target.dataset.more === "tel" ? "WORK" : "HOME", v: "" }); form(); }
    if (ev.target.closest(".vc-noph")) { list[cur].photo = ""; persist(); form(); side(); }
  });
  root.addEventListener("change", async ev => {
    if (!ev.target.classList.contains("vc-ph") || !ev.target.files[0]) return;
    const bmp = await createImageBitmap(ev.target.files[0]), s = Math.min(bmp.width, bmp.height), c = document.createElement("canvas");
    c.width = c.height = 240; c.getContext("2d").drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 240, 240);
    list[cur].photo = c.toDataURL("image/jpeg", 0.8); persist(); form(); side();
  });
  $(".vc-new").addEventListener("click", () => { list.push(blank()); cur = list.length - 1; persist(); side(); form(); });
  $(".vc-open").addEventListener("click", () => $(".vc-file").click());
  $(".vc-file").addEventListener("change", async ev => {
    let n = 0;
    for (const f of ev.target.files) { const cs = parse(await f.text()); n += cs.length; list.push(...cs); }
    list = list.filter(c => name(c) !== T("New contact") || c.tel.some(t => t.v) || c.email.some(t => t.v));
    if (!list.length) list.push(blank());
    cur = Math.max(0, list.length - n); persist(); side(); form(); window.Color.toast(T("{n} contacts opened.", { n }));
  });
  $(".vc-dl").addEventListener("click", () => save(`${name(list[cur]).replace(/[^\w-]+/g, "_")}.vcf`, new Blob([vcard(list[cur])], { type: "text/vcard" })));
  $(".vc-all").addEventListener("click", () => save("contacts.vcf", new Blob([list.map(c => vcard(c)).join("")], { type: "text/vcard" })));
  $(".vc-del").addEventListener("click", () => { if (!confirm(T("Delete this contact?"))) return; list.splice(cur, 1); if (!list.length) list.push(blank()); cur = Math.min(cur, list.length - 1); persist(); side(); form(); });
  side(); form();
})();
