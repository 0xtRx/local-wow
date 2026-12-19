// SVG Optimizer: removes editor cruft and rounds numbers, in the browser with DOMParser.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const OPTS = [
    ["comments", T("Remove comments"), true], ["meta", T("Remove metadata, title and desc"), true],
    ["editor", T("Remove editor data (Inkscape, Illustrator, Sketch, Figma)"), true], ["empty", T("Remove empty groups and attributes"), true],
    ["ids", T("Remove unused IDs"), true], ["size", T("Remove width and height (keep viewBox)"), false],
    ["groups", T("Collapse useless groups"), true], ["ws", T("Minify whitespace"), true],
  ];
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <div class="so-drop"></div>
        <textarea class="tx-area so-in" spellcheck="false" placeholder="${T("…or paste SVG code here")}"></textarea>
      </div>
      <div class="card-panel">
        <div class="opt"><label>${T("Decimal places")}</label><select class="so-prec">${[0, 1, 2, 3, 4].map(n => `<option${n === 2 ? " selected" : ""}>${n}</option>`).join("")}</select></div>
        ${OPTS.map(([k, l, on]) => `<label class="check"><input type="checkbox" data-o="${k}"${on ? " checked" : ""}> ${l}</label>`).join("")}
        <div class="so-stats"></div>
        <div class="so-prev"></div>
        <div class="ik-chips"><button type="button" class="btn primary so-dl" disabled>${T("Download SVG")}</button><button type="button" class="btn ghost so-copy" disabled>${T("Copy code")}</button></div>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  let name = "optimized.svg", result = "";
  K.dropzone($(".so-drop"), { accept: ".svg,image/svg+xml", title: T("Drop an SVG file"), button: T("Choose SVG"), compact: true,
    onFiles: async fs => { name = fs[0].name.replace(/\.svg$/i, "") + ".min.svg"; $(".so-in").value = await fs[0].text(); run(); } });
  const on = k => root.querySelector(`[data-o="${k}"]`).checked;
  const EDITOR_NS = /inkscape|sodipodi|illustrator|adobe|sketch|figma|serif|vectornator|bx|i:|x:/i;
  function round(str, p) { return str.replace(/-?\d*\.\d+(e-?\d+)?/gi, m => { let v = (+(+m).toFixed(p)).toString(); return v.replace(/^0\./, ".").replace(/^-0\./, "-."); }); }
  function run() {
    const src = $(".so-in").value.trim(); if (!src) { $(".so-stats").innerHTML = ""; $(".so-prev").innerHTML = ""; return; }
    const doc = new DOMParser().parseFromString(src, "image/svg+xml"), svg = doc.documentElement;
    if (svg.nodeName !== "svg" || doc.querySelector("parsererror")) { $(".so-stats").innerHTML = `<p class="sn-err">${T("This is not valid SVG.")}</p>`; return; }
    const p = +$(".so-prec").value;
    const walk = (el, fn) => { [...el.childNodes].forEach(c => { fn(c); if (c.parentNode && c.childNodes) walk(c, fn); }); };
    walk(svg, n => {
      if (n.nodeType === 8 && on("comments")) return n.remove();
      if (n.nodeType === 7) return n.remove();
      if (n.nodeType !== 1) return;
      const tag = n.localName;
      if (on("meta") && ["metadata", "title", "desc"].includes(tag)) return n.remove();
      if (on("editor") && (n.prefix && EDITOR_NS.test(n.prefix) || /namedview|sodipodi/i.test(n.nodeName))) return n.remove();
      [...n.attributes].forEach(a => {
        if (on("editor") && (a.prefix && a.prefix !== "xlink" && a.prefix !== "xml" || /^data-(name|figma)/.test(a.name))) n.removeAttribute(a.name);
        else if (on("empty") && a.value.trim() === "") n.removeAttribute(a.name);
        else if (/^(d|points|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|transform|viewBox|offset|stroke-width|font-size|opacity)$/.test(a.name)) n.setAttribute(a.name, round(a.value, p).replace(/\s*,\s*/g, ",").replace(/\s+/g, " ").trim());
      });
    });
    if (on("editor")) [...svg.attributes].forEach(a => { if (a.name.startsWith("xmlns:") && a.name !== "xmlns:xlink" && EDITOR_NS.test(a.name)) svg.removeAttribute(a.name); if (a.name === "version" || a.name === "xml:space") svg.removeAttribute(a.name); });
    if (on("ids")) {
      const text = new XMLSerializer().serializeToString(svg);
      svg.querySelectorAll("[id]").forEach(el => { const id = el.id; if (!text.includes("#" + id) && !el.closest("style")) el.removeAttribute("id"); });
    }
    if (on("size") && svg.getAttribute("viewBox")) { svg.removeAttribute("width"); svg.removeAttribute("height"); }
    else if (!svg.getAttribute("viewBox") && svg.getAttribute("width") && svg.getAttribute("height") && on("size")) svg.setAttribute("viewBox", `0 0 ${parseFloat(svg.getAttribute("width"))} ${parseFloat(svg.getAttribute("height"))}`);
    for (let i = 0; i < 4; i++) {
      if (on("empty")) svg.querySelectorAll("g:empty, defs:empty").forEach(g => g.remove());
      if (on("groups")) svg.querySelectorAll("g").forEach(g => { if (!g.attributes.length && g.parentNode) { while (g.firstChild) g.parentNode.insertBefore(g.firstChild, g); g.remove(); } });
    }
    let out = new XMLSerializer().serializeToString(svg);
    if (on("ws")) out = out.replace(/>\s+</g, "><").replace(/\s{2,}/g, " ").trim();
    result = out;
    const a = new Blob([src]).size, b = new Blob([out]).size;
    $(".so-stats").innerHTML = `<div class="so-bar"><b>${(a / 1024).toFixed(1)} KB → ${(b / 1024).toFixed(1)} KB</b><span class="so-pct">−${Math.max(0, Math.round((1 - b / a) * 100))}%</span></div>`;
    $(".so-prev").innerHTML = `<figure><img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}"><figcaption>${T("Before")}</figcaption></figure><figure><img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(out)}"><figcaption>${T("After")}</figcaption></figure>`;
    $(".so-dl").disabled = $(".so-copy").disabled = false;
  }
  root.querySelectorAll("[data-o], .so-prec").forEach(x => x.addEventListener("change", run));
  let t; $(".so-in").addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, 300); });
  $(".so-dl").addEventListener("click", () => window.Color.download(name, result, "image/svg+xml"));
  $(".so-copy").addEventListener("click", () => window.Color.copy(result));
})();
