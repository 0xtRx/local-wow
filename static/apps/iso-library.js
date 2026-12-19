// ISO & image checksum library.
(() => {
  const { T, esc, post, poll, folderPicker, size, when } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="il-fp"></div><div class="x-row"><button type="button" class="btn primary il-load">${T("Show images")}</button>
      <select class="il-algo"><option value="sha256">SHA-256</option><option value="sha512">SHA-512</option></select><button type="button" class="btn ghost il-hashall" disabled>${T("Calculate missing checksums")}</button>
      <button type="button" class="btn ghost il-cancel" hidden>${T("Cancel")}</button></div>
      <div class="x-progress il-prog" hidden><div class="x-bar"><i style="width:0"></i></div><span class="x-faint"></span></div><p class="sn-err il-err"></p></div>
    <div class="x-stats il-sum"></div><div class="il-list x-stack"></div></div>`;
  const $ = s => root.querySelector(s);
  let fp, items = [], job = null;
  folderPicker($(".il-fp")).then(p => { fp = p; if (!p) $(".il-load").disabled = true; });
  const badge = i => i.status === "ok" ? `<span class="x-badge ok">✓ ${T("verified")}</span>` : i.status === "bad" ? `<span class="x-badge bad">✗ ${T("does not match")}</span>` : !i.sha256 && !i.sha512 ? `<span class="x-badge">${T("not calculated")}</span>` : !i.expected ? `<span class="x-badge warn">${T("no checksum to compare")}</span>` : "";
  async function load() {
    $(".il-err").textContent = "";
    try {
      items = (await post("/api/x/iso-library/list", { path: fp.path })).items;
      $(".il-hashall").disabled = !items.some(i => !i.sha256 && !i.sha512);
      $(".il-sum").innerHTML = [[items.length, T("Images")], [size(items.reduce((a, i) => a + i.size, 0)), T("Total")], [items.filter(i => i.status === "ok").length, T("verified")], [items.filter(i => i.status === "bad").length, T("does not match")]]
        .map(([b, s], k) => `<div class="x-stat"><b class="${k === 3 && b ? "x-bad" : k === 2 && b ? "x-ok" : ""}">${b}</b><span>${s}</span></div>`).join("");
      $(".il-list").innerHTML = items.map((i, n) => `<div class="card-panel il-item${i.status === "bad" ? " il-bad" : ""}"><div class="x-row"><b class="x-mono" style="flex:1;word-break:break-all">💿 ${esc(i.rel)}</b>${badge(i)}<span class="x-faint">${size(i.size)} · ${when(i.mtime)}</span></div>
        ${i.sha256 ? `<div class="x-mono il-h">SHA-256 <span>${i.sha256}</span> <button type="button" class="x-icon-btn" data-copy="${i.sha256}">⧉</button></div>` : ""}${i.sha512 ? `<div class="x-mono il-h">SHA-512 <span>${i.sha512}</span></div>` : ""}
        ${i.expected ? `<div class="x-mono il-h x-faint">${T("Expected")} (${i.expected_src === "file" ? T("from a checksum file") : T("entered")}) <span>${i.expected}</span></div>` : ""}
        <details><summary class="x-faint">${T("Set expected checksum")}</summary><div class="x-row"><input type="text" class="x-mono" data-exp="${n}" placeholder="${T("Paste the checksum or SHA256SUMS text")}" style="flex:1"><input type="text" data-url="${n}" placeholder="${T("or the address of the checksum file")}" style="flex:1"><button type="button" class="btn ghost small" data-save="${n}">${T("Save")}</button></div></details>
        ${!i.sha256 && !i.sha512 ? `<button type="button" class="btn ghost small" data-hash="${n}">${T("Calculate")}</button>` : ""}</div>`).join("") || `<div class="card-panel x-empty">${T("No ISO or disk images in this folder.")}</div>`;
    } catch (e) { $(".il-err").textContent = e.message; }
  }
  async function hash(paths) {
    $(".il-prog").hidden = false; $(".il-cancel").hidden = false;
    try { const j = await post("/api/x/iso-library/hash", { paths: JSON.stringify(paths), algo: $(".il-algo").value }); job = j.job;
      await poll(`/api/x/iso-library/job/${j.job}`, s => { $(".il-prog i").style.width = (s.progress * 100) + "%"; $(".il-prog span").textContent = s.note; }); }
    catch (e) { $(".il-err").textContent = e.message; }
    finally { $(".il-prog").hidden = true; $(".il-cancel").hidden = true; job = null; load(); }
  }
  root.addEventListener("click", async e => {
    if (e.target.closest(".il-load")) load();
    if (e.target.closest(".il-hashall")) hash(items.filter(i => !i.sha256 && !i.sha512).map(i => i.path));
    if (e.target.closest(".il-cancel") && job) post(`/api/x/iso-library/job/${job}/cancel`, {});
    const h = e.target.closest("[data-hash]"); if (h) hash([items[+h.dataset.hash].path]);
    const c = e.target.closest("[data-copy]"); if (c) window.Color.copy(c.dataset.copy);
    const s = e.target.closest("[data-save]");
    if (s) { const n = s.dataset.save; try { await post("/api/x/iso-library/expected", { path: items[n].path, text: root.querySelector(`[data-exp="${n}"]`).value, url: root.querySelector(`[data-url="${n}"]`).value }); load(); } catch (err) { window.Color.toast(err.message); } }
  });
})();
