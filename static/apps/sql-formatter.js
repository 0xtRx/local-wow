// SQL Formatter: beautify or minify SQL (sqlparse on the local server).
(() => {
  const T = window.T || (s => s);
  const root = document.getElementById("app-root");
  root.innerHTML = `
    <div class="card-panel yj-bar">
      <div class="ik-chips"><button type="button" class="tab-btn active" data-m="pretty">${T("Beautify")}</button><button type="button" class="tab-btn" data-m="compact">${T("One line")}</button></div>
      <select class="sq-case"><option value="upper">${T("KEYWORDS UPPER")}</option><option value="lower">${T("keywords lower")}</option><option value="keep">${T("Keep case")}</option></select>
      <select class="sq-indent"><option value="2">${T("2 spaces")}</option><option value="4">${T("4 spaces")}</option></select>
      <button type="button" class="btn small ghost sq-copy">${T("Copy result")}</button><button type="button" class="btn small primary sq-dl">${T("Download")}</button>
    </div>
    <div class="md-grid"><textarea class="md-in sq-in" spellcheck="false"></textarea><textarea class="md-in sq-out" readonly spellcheck="false"></textarea></div>`;
  const $ = s => root.querySelector(s);
  let mode = "pretty", timer;
  $(".sq-in").value = localStorage.getItem("lw-sql") || "select u.id, u.name, count(o.id) as orders from users u left join orders o on o.user_id = u.id where u.active = 1 and o.created > '2026-01-01' group by u.id, u.name having count(o.id) > 2 order by orders desc limit 20;";
  async function run() {
    localStorage.setItem("lw-sql", $(".sq-in").value);
    const fd = new FormData();
    fd.append("text", $(".sq-in").value); fd.append("case", $(".sq-case").value); fd.append("indent", $(".sq-indent").value); fd.append("compact", mode === "compact" ? "1" : "0");
    const r = await fetch("/api/util/sql-format", { method: "POST", body: fd });
    const d = await r.json();
    $(".sq-out").value = r.ok ? d.result : d.error;
  }
  root.querySelectorAll("[data-m]").forEach(b => b.addEventListener("click", () => { mode = b.dataset.m; root.querySelectorAll("[data-m]").forEach(x => x.classList.toggle("active", x === b)); run(); }));
  $(".sq-in").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 250); });
  [".sq-case", ".sq-indent"].forEach(s => $(s).addEventListener("change", run));
  $(".sq-copy").addEventListener("click", e => window.Color.copy($(".sq-out").value, e.target));
  $(".sq-dl").addEventListener("click", () => window.Color.download("query.sql", $(".sq-out").value));
  run();
})();
