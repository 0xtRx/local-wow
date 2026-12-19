// MAC address lookup: paste one or many MACs (or a maker name) and see who made the device.
(() => {
  const { T, esc, post } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="card-panel x-stack"><textarea class="mv-in mono" rows="6" placeholder="${T("Paste MAC addresses, e.g. from your router's device list, or type a maker name like Raspberry")}">B8:27:EB:12:34:56
3c-22-fb-00-11-22
da:a1:19:00:00:01</textarea>
    <div class="x-row"><button type="button" class="btn primary mv-go">${T("Look up")}</button><button type="button" class="btn ghost mv-csv" hidden>${T("Download CSV")}</button><span class="x-faint mv-db"></span></div></div>
    <div class="card-panel mv-out x-scroll" hidden></div>`;
  const $ = s => root.querySelector(s);
  let rows = [];
  async function go() {
    try {
      const j = await post("/api/x/mac-vendor/lookup", { text: $(".mv-in").value });
      rows = j.rows;
      $(".mv-db").textContent = j.database ? T("{n} makers in the list", { n: j.count.toLocaleString() }) : T("The maker list is missing on the server (apt install ieee-data).");
      $(".mv-out").hidden = false; $(".mv-csv").hidden = !rows.length;
      $(".mv-out").innerHTML = rows.length ? `<table class="x-table"><tr><th>${T("MAC address")}</th><th>${T("Prefix")}</th><th>${T("Maker")}</th><th>${T("Note")}</th></tr>${rows.map(r => `<tr><td class="mono">${esc(r.mac || "–")}</td><td class="mono">${esc(r.prefix)}</td><td><b>${esc(r.vendor || (r.private ? "–" : T("Unknown")))}</b></td>
        <td>${r.private ? `<span class="x-badge" title="${T("Phones and laptops use a random address per network for privacy. The maker can't be known.")}">${T("random (private) address")}</span>` : ""}${r.multicast ? `<span class="x-badge">${T("multicast")}</span>` : ""}${r.broadcast ? `<span class="x-badge">${T("broadcast")}</span>` : ""}</td></tr>`).join("")}</table>` : `<p class="x-faint">${T("Nothing found.")}</p>`;
    } catch (e) { window.Color.toast(e.message); }
  }
  $(".mv-go").addEventListener("click", go);
  $(".mv-in").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) go(); });
  $(".mv-csv").addEventListener("click", () => window.Color.download("mac-vendors.csv", "\ufeffMAC;Prefix;Vendor;Private\r\n" + rows.map(r => [r.mac, r.prefix, r.vendor, r.private ? "yes" : ""].join(";")).join("\r\n"), "text/csv"));
  go();
})();
