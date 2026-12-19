// Folder compare & sync.
(() => {
  const { T, esc, post, poll, folderPicker, size, when } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel x-stack"><div class="fc-pick"><div class="fc-a"></div><div class="fc-b"></div></div>
      <div class="x-row"><label class="check"><input type="checkbox" class="fc-content"> ${T("Compare contents (slower, finds changes with the same size and date)")}</label></div>
      <label>${T("Ignore (comma separated, * allowed)")}<input type="text" class="fc-ign x-mono" value=".DS_Store, Thumbs.db, *.tmp, .git"></label>
      <div class="x-row"><button type="button" class="btn primary fc-go">${T("Compare")}</button><button type="button" class="btn ghost fc-cancel" hidden>${T("Cancel")}</button><span class="x-faint fc-note"></span></div><p class="sn-err fc-err"></p></div>
    <div class="fc-out x-stack" hidden><div class="x-stats fc-sum"></div>
      <div class="card-panel x-stack"><div class="x-row"><div class="x-tabs fc-tabs"></div><span style="flex:1"></span>
        <button type="button" class="btn ghost small fc-plan" data-plan="mirror">${T("Plan: make B like A")}</button><button type="button" class="btn ghost small fc-plan" data-plan="newest">${T("Plan: newest wins both ways")}</button></div>
        <div class="fc-list x-scroll"></div>
        <div class="x-row fc-act"><span class="x-faint fc-selinfo" style="flex:1"></span><button type="button" class="btn primary fc-run">${T("Run selected actions")}</button></div></div></div></div>`;
  const $ = s => root.querySelector(s);
  let A, B, res = null, jobId = null, tab = "only_a", acts = new Map();
  Promise.all([folderPicker($(".fc-a"), { label: T("Folder A") }), folderPicker($(".fc-b"), { label: T("Folder B") })]).then(([a, b]) => { A = a; B = b; if (!a) $(".fc-go").disabled = true; });
  const ACT = { a2b: "copy A → B", b2a: "copy B → A", del_a: "move to trash in A", del_b: "move to trash in B" };
  const options = k => k === "only_a" ? ["a2b", "del_a"] : k === "only_b" ? ["b2a", "del_b"] : ["a2b", "b2a"];
  function render() {
    const labels = { only_a: T("Only in A"), only_b: T("Only in B"), differ: T("Different") };
    $(".fc-sum").innerHTML = [[res.only_a.length, labels.only_a], [res.only_b.length, labels.only_b], [res.differ.length, labels.differ], [res.same, T("Same")]].map(([n, l]) => `<div class="x-stat"><b>${n}</b><span>${l}</span></div>`).join("");
    $(".fc-tabs").innerHTML = Object.entries(labels).map(([k, l]) => `<button type="button" class="tab-btn${k === tab ? " active" : ""}" data-tab="${k}">${l} (${res[k].length})</button>`).join("");
    const rows = res[tab];
    $(".fc-list").innerHTML = `<table class="x-table"><tr><th>${T("File")}</th>${tab === "differ" ? `<th>A</th><th>B</th>` : `<th class="num">${T("Size")}</th><th>${T("Modified")}</th>`}<th>${T("Action")}</th></tr>
      ${rows.slice(0, 3000).map(r => `<tr><td class="x-mono">${esc(r.path)}</td>${tab === "differ" ? `<td class="${r.newer === "a" ? "x-ok" : ""}">${size(r.size_a)} · ${when(r.mtime_a)}</td><td class="${r.newer === "b" ? "x-ok" : ""}">${size(r.size_b)} · ${when(r.mtime_b)}</td>` : `<td class="num">${size(r.size)}</td><td class="x-faint">${when(r.mtime)}</td>`}
        <td><select data-p="${esc(r.path)}"><option value="">–</option>${options(tab).map(o => `<option value="${o}"${acts.get(r.path) === o ? " selected" : ""}>${T(ACT[o])}</option>`).join("")}</select></td></tr>`).join("") || `<tr><td colspan="4" class="x-faint">${T("Nothing here.")}</td></tr>`}</table>${rows.length > 3000 ? `<p class="x-faint">${T("Showing the first 3000.")}</p>` : ""}`;
    $(".fc-selinfo").textContent = T("{n} actions selected", { n: acts.size });
  }
  $(".fc-go").addEventListener("click", async () => {
    $(".fc-err").textContent = ""; $(".fc-go").disabled = true; $(".fc-cancel").hidden = false;
    try {
      const j = await post("/api/x/folder-compare/start", { a: A.path, b: B.path, content: $(".fc-content").checked ? "1" : "", ignore: $(".fc-ign").value });
      jobId = j.job; res = await poll(`/api/x/folder-compare/job/${j.job}`, s => { $(".fc-note").textContent = s.note || T("Comparing…"); });
      acts.clear(); tab = res.differ.length ? "differ" : res.only_a.length ? "only_a" : "only_b"; $(".fc-out").hidden = false; $(".fc-note").textContent = ""; render();
    } catch (e) { $(".fc-err").textContent = e.message; $(".fc-note").textContent = ""; }
    finally { $(".fc-go").disabled = false; $(".fc-cancel").hidden = true; }
  });
  $(".fc-cancel").addEventListener("click", () => jobId && post(`/api/x/folder-compare/job/${jobId}/cancel`, {}));
  root.addEventListener("click", async e => {
    const t = e.target.closest("[data-tab]"); if (t) { tab = t.dataset.tab; render(); }
    const p = e.target.closest("[data-plan]");
    if (p) { acts.clear(); res.only_a.forEach(r => acts.set(r.path, "a2b")); res.differ.forEach(r => { if (p.dataset.plan === "mirror" || r.newer !== "b") acts.set(r.path, r.newer === "b" && p.dataset.plan !== "mirror" ? "b2a" : "a2b"); else acts.set(r.path, "b2a"); });
      if (p.dataset.plan === "mirror") res.only_b.forEach(r => acts.set(r.path, "del_b")); else res.only_b.forEach(r => acts.set(r.path, "b2a")); render(); }
    if (e.target.closest(".fc-run") && acts.size && confirm(T("Run {n} actions now?", { n: acts.size }))) {
      try { const r = await post("/api/x/folder-compare/sync", { job: jobId, items: JSON.stringify([...acts].map(([path, dir]) => ({ path, dir }))) }); window.Color.toast(T("{n} done.", { n: r.done })); $(".fc-go").click(); }
      catch (err) { window.Color.toast(err.message); }
    }
  });
  root.addEventListener("change", e => { const s = e.target.closest("select[data-p]"); if (s) { s.value ? acts.set(s.dataset.p, s.value) : acts.delete(s.dataset.p); $(".fc-selinfo").textContent = T("{n} actions selected", { n: acts.size }); } });
})();
