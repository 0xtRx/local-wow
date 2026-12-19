// Generic tool page: upload, options, run, download.
// Page-specific scripts (pages.js, crop.js, editor.js) hook in through window.LW.
(() => {
  const T = window.T || (s => s);
  const panel = document.getElementById("panel");
  const slug = panel.dataset.slug;
  const accept = panel.dataset.accept ? panel.dataset.accept.split(",") : [];
  const multiple = panel.dataset.multiple === "true";
  const needsFiles = panel.dataset.needsFiles === "true";
  const $ = id => document.getElementById(id);
  const steps = ["step-upload", "step-options", "step-working", "step-done"];
  const fileInput = $("file-input");
  const form = $("step-options");
  let files = [];
  let downloadUrl = null;

  const LW = window.LW = {
    slug,
    form,
    workspace: $("workspace"),
    files: () => files,
    onFiles: [],          // callbacks(files) when the file list changes
    beforeSubmit: null,   // (FormData) => void; throw Error("msg") to block
    error,
    setPlan(value) { const el = $("opt-plan"); if (el) el.value = typeof value === "string" ? value : JSON.stringify(value); },
  };

  function show(step) { steps.forEach(s => $(s).hidden = s !== step); }
  function error(msg) { $("error").textContent = msg || ""; $("error").hidden = !msg; }
  function fmtSize(b) {
    return b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;
  }

  function addFiles(list) {
    error("");
    const bad = [];
    for (const f of list) {
      const ext = "." + f.name.split(".").pop().toLowerCase();
      if (accept.length && !accept.includes(ext)) { bad.push(f.name); continue; }
      if (!multiple) files = [];
      files.push(f);
    }
    if (bad.length) error(T("Skipped unsupported file(s): {x}. Allowed: {y}", { x: bad.join(", "), y: accept.join(", ") }));
    render();
  }

  function render() {
    const ul = $("file-list");
    ul.innerHTML = "";
    files.forEach((f, i) => {
      const li = document.createElement("li");
      li.draggable = ul.classList.contains("sortable");
      li.dataset.index = i;
      li.innerHTML = `${li.draggable ? '<span class="handle">⋮⋮</span>' : ""}<span class="name"></span><span class="size">${fmtSize(f.size)}</span><button type="button" title="Remove">×</button>`;
      li.querySelector(".name").textContent = f.name;
      li.querySelector("button").onclick = () => { files.splice(i, 1); render(); };
      ul.appendChild(li);
    });
    if (needsFiles) show(files.length ? "step-options" : "step-upload");
    LW.onFiles.forEach(cb => cb(files));
  }

  // Drag to reorder the file list (Merge PDF).
  let dragFrom = null;
  $("file-list").addEventListener("dragstart", e => { dragFrom = Number(e.target.closest("li")?.dataset.index); });
  $("file-list").addEventListener("dragover", e => { if (dragFrom !== null) e.preventDefault(); });
  $("file-list").addEventListener("drop", e => {
    const li = e.target.closest("li");
    if (dragFrom === null || !li) return;
    e.preventDefault();
    e.stopPropagation();
    const to = Number(li.dataset.index);
    const [moved] = files.splice(dragFrom, 1);
    files.splice(to, 0, moved);
    dragFrom = null;
    render();
  });

  // Show/hide options that depend on another option ("a", "a|b" or "!a").
  function updateConditional() {
    form.querySelectorAll("[data-show-if]").forEach(el => {
      const [name, cond] = el.dataset.showIf.split("=");
      const ctrl = form.elements[name];
      if (!ctrl) return;
      const value = ctrl.type === "checkbox" ? String(ctrl.checked) : ctrl.value;
      const ok = cond.startsWith("!") ? value !== cond.slice(1) : cond.split("|").includes(value);
      el.hidden = !ok;
    });
  }
  form.addEventListener("change", updateConditional);
  updateConditional();

  fileInput.addEventListener("change", () => { addFiles(fileInput.files); fileInput.value = ""; });
  $("add-more").addEventListener("click", () => fileInput.click());
  $("change-file")?.addEventListener("click", () => fileInput.click());
  const dz = $("dropzone");
  ["dragenter", "dragover"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove("over"); }));
  dz.addEventListener("drop", e => addFiles(e.dataTransfer.files));
  form.addEventListener("dragover", e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); });
  form.addEventListener("drop", e => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });

  form.addEventListener("submit", async e => {
    e.preventDefault();
    error("");
    if (needsFiles && !files.length) { error(T("Please choose a file first.")); return; }
    const data = new FormData(form);
    try { if (LW.beforeSubmit) LW.beforeSubmit(data); } catch (err) { error(err.message); return; }
    // Hidden plan fields may have been updated by beforeSubmit.
    const plan = $("opt-plan");
    if (plan) data.set("plan", plan.value);
    for (const [k, v] of [...data.entries()]) if (v instanceof File && !v.name) data.delete(k);
    files.forEach(f => data.append("files", f, f.name));
    show("step-working");
    try {
      const res = await fetch(`/api/run/${slug}`, { method: "POST", body: data });
      if (!res.ok) {
        let msg = T("Request failed ({n}).", { n: res.status });
        try { msg = (await res.json()).error || msg; } catch (_) {}
        throw new Error(msg);
      }
      const blob = await res.blob();
      const name = filenameFrom(res.headers.get("Content-Disposition")) || "result";
      const count = Number(res.headers.get("X-File-Count") || 1);
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      downloadUrl = URL.createObjectURL(blob);
      const a = $("download");
      a.href = downloadUrl;
      a.download = name;
      a.textContent = T("Download {x}", { x: name.endsWith(".zip") ? "ZIP" : name.split(".").pop().toUpperCase() });
      $("done-text").textContent = count > 1 ? T("{n} files are ready, packed into {name}.", { n: count, name }) : T("{name} is ready.", { name });
      $("back-edit").hidden = !LW.workspace.childElementCount;
      show("step-done");
    } catch (err) {
      show("step-options");
      error(err.message);
    }
  });

  $("back-edit").addEventListener("click", () => { error(""); show("step-options"); });
  $("again").addEventListener("click", () => {
    files = []; error("");
    if (!needsFiles) location.reload(); else render();
  });

  function filenameFrom(header) {
    if (!header) return null;
    const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
    if (star) return decodeURIComponent(star[1]);
    const plain = /filename="?([^";]+)"?/i.exec(header);
    return plain ? plain[1] : null;
  }

  // Shared helper for page scripts: render page images of the current PDF.
  LW.preview = async (file, scale = 0.3, limit = 400) => {
    const data = new FormData();
    data.append("file", file);
    data.append("scale", scale);
    data.append("limit", limit);
    const res = await fetch("/api/preview", { method: "POST", body: data });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || T("Could not read the PDF."));
    return json;
  };
})();
