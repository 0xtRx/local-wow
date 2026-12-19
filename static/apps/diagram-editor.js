// Diagram Editor: a small draw.io-style editor. Shapes, connectors that stay attached, text,
// styles, undo/redo, copy/paste, zoom/pan, save/open (.json) and export to PNG, SVG and PDF.
// Everything is plain SVG; the PDF is made from the exported SVG by the local server.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const FONT = "Helvetica, Arial, sans-serif";
  const GRID = 10;
  const PAGE = "#ffffff";
  const SHAPES = [
    ["rect", T("Rectangle"), 120, 60], ["rounded", T("Rounded rectangle"), 120, 60], ["ellipse", T("Ellipse"), 120, 70],
    ["diamond", T("Decision"), 120, 80], ["parallelogram", T("Input / output"), 130, 60], ["hexagon", T("Preparation"), 130, 60],
    ["process", T("Subprocess"), 130, 60], ["document", T("Document"), 120, 70], ["cylinder", T("Database"), 80, 90],
    ["triangle", T("Triangle"), 90, 80], ["note", T("Note"), 110, 90], ["cloud", T("Cloud"), 140, 90],
    ["actor", T("Person"), 40, 70], ["text", T("Text"), 100, 30],
  ];
  const SIZE = Object.fromEntries(SHAPES.map(s => [s[0], [s[2], s[3]]]));
  const FILLS = ["#ffffff", "#f5f5f5", "#dae8fc", "#d5e8d4", "#fff2cc", "#ffe6cc", "#f8cecc", "#e1d5e7", "#202020", "#9bc139", "#1abc9c", "#4c84f0", "#f2711c", "#e03131", "none"];
  const LINES = ["#202020", "#666666", "#6c8ebf", "#82b366", "#d6b656", "#d79b00", "#b85450", "#9673a6", "#9bc139", "#1abc9c", "#ffffff", "none"];
  const DEF_ST = { fill: "#ffffff", stroke: "#202020", sw: 1.5, dash: "solid", color: "#202020", fs: 14, bold: false, italic: false, align: "center" };
  const DEF_EDGE = { stroke: "#202020", sw: 1.5, dash: "solid", kind: "elbow", start: "none", end: "arrow", color: "#202020", fs: 13 };

  root.innerHTML = `
    <div class="dg">
      <div class="dg-top">
        <div class="dg-grp">
          <button type="button" class="dg-b" data-a="new" title="${T("New diagram")}">${T("New")}</button>
          <button type="button" class="dg-b" data-a="open" title="${T("Open a saved diagram (.json)")}">${T("Open")}</button>
          <button type="button" class="dg-b" data-a="save" title="Ctrl+S">${T("Save")}</button>
          <input type="file" class="dg-file" accept=".json,application/json" hidden>
        </div>
        <div class="dg-grp">
          <button type="button" class="dg-b dg-ic" data-a="undo" title="${T("Undo")} (Ctrl+Z)">↶</button>
          <button type="button" class="dg-b dg-ic" data-a="redo" title="${T("Redo")} (Ctrl+Y)">↷</button>
          <button type="button" class="dg-b dg-ic" data-a="delete" title="${T("Delete")} (Del)">🗑</button>
        </div>
        <div class="dg-grp">
          <button type="button" class="dg-b dg-ic" data-a="zoomout" title="${T("Zoom out")}">−</button>
          <button type="button" class="dg-b dg-zoom" data-a="zoom100" title="${T("Reset zoom")}">100%</button>
          <button type="button" class="dg-b dg-ic" data-a="zoomin" title="${T("Zoom in")}">+</button>
          <button type="button" class="dg-b" data-a="fit">${T("Fit")}</button>
        </div>
        <span class="dg-sp"></span>
        <div class="dg-grp">
          <span class="dg-lbl">${T("Export")}</span>
          <button type="button" class="dg-b" data-a="png">PNG</button>
          <button type="button" class="dg-b" data-a="svg">SVG</button>
          <button type="button" class="dg-b" data-a="pdf">PDF</button>
          <button type="button" class="dg-b dg-ic" data-a="full" title="${T("Full screen")}">⛶</button>
        </div>
      </div>
      <div class="dg-body">
        <aside class="dg-lib"><h4>${T("Shapes")}</h4><div class="dg-shapes"></div>
          <p class="dg-tip">${T("Click or drag a shape onto the page. Hover a shape and drag one of its dots to connect it.")}</p></aside>
        <div class="dg-stage" tabindex="0">
          <svg class="dg-svg" xmlns="http://www.w3.org/2000/svg">
            <defs><pattern id="dg-grid" width="${GRID}" height="${GRID}" patternUnits="userSpaceOnUse"><path d="M ${GRID} 0 L 0 0 0 ${GRID}" fill="none" stroke="#ececea" stroke-width="1"/></pattern>
              <pattern id="dg-grid5" width="${GRID * 5}" height="${GRID * 5}" patternUnits="userSpaceOnUse"><rect width="${GRID * 5}" height="${GRID * 5}" fill="url(#dg-grid)"/><path d="M ${GRID * 5} 0 L 0 0 0 ${GRID * 5}" fill="none" stroke="#dcdcd8" stroke-width="1"/></pattern></defs>
            <rect class="dg-bg" width="100%" height="100%" fill="${PAGE}"/>
            <rect class="dg-gridr" width="100%" height="100%" fill="url(#dg-grid5)"/>
            <g class="dg-world"><g class="dg-items"></g><g class="dg-ui"></g></g>
          </svg>
          <textarea class="dg-edit" hidden spellcheck="true"></textarea>
        </div>
        <aside class="dg-props"></aside>
      </div>
    </div>`;

  const $ = s => root.querySelector(s);
  const svg = $(".dg-svg"), world = $(".dg-world"), gItems = $(".dg-items"), gUi = $(".dg-ui"), stage = $(".dg-stage"), edit = $(".dg-edit"), props = $(".dg-props");
  let items = [], sel = new Set(), seq = 1, z = 1, px = 40, py = 40, hover = null, drag = null, space = false, editing = null, clip = null;
  let hist = [], fut = [], showGrid = true, snap = true, transparent = false;

  // ---------- helpers ----------
  const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const r1 = v => Math.round(v * 10) / 10;
  const sn = v => snap ? Math.round(v / GRID) * GRID : r1(v);
  const byId = id => items.find(i => i.id === id);
  const isEdge = i => i && i.type === "edge";
  const shapes = () => items.filter(i => !isEdge(i));
  const nid = () => "i" + (seq++);
  const ctx = document.createElement("canvas").getContext("2d");
  const fontOf = st => `${st.italic ? "italic " : ""}${st.bold ? "bold " : ""}${st.fs}px ${FONT}`;
  function wrap(text, width, st) {
    ctx.font = fontOf(st);
    const out = [];
    for (const para of String(text || "").split("\n")) {
      let line = "";
      for (const word of para.split(/(\s+)/)) {
        const t = line + word;
        if (ctx.measureText(t).width <= width || !line.trim()) {
          if (ctx.measureText(t).width > width && !line.trim() && word.trim()) { // very long word: break it
            let part = "";
            for (const ch of word) { if (ctx.measureText(part + ch).width > width && part) { out.push(part); part = ""; } part += ch; }
            line = part;
          } else line = t;
        } else { out.push(line.trimEnd()); line = word.trimStart(); }
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  const textW = (s, st) => { ctx.font = fontOf(st); return ctx.measureText(s).width; };
  function dashAttr(d, sw) { return d === "dashed" ? ` stroke-dasharray="${sw * 4} ${sw * 3}"` : d === "dotted" ? ` stroke-dasharray="0 ${sw * 2.5}" stroke-linecap="round"` : ""; }

  // ---------- shape geometry (SVG markup, also used for export) ----------
  function body(t, x, y, w, h, st) {
    const fill = st.fill === "none" ? "none" : st.fill, stroke = st.stroke === "none" || !st.sw ? "none" : st.stroke;
    const a = `fill="${fill}" stroke="${stroke}" stroke-width="${st.sw}"${dashAttr(st.dash, st.sw)} stroke-linejoin="round"`;
    const na = `fill="none" stroke="${stroke}" stroke-width="${st.sw}"${dashAttr(st.dash, st.sw)}`;
    const cx = x + w / 2, cy = y + h / 2, P = pts => `<path d="M${pts.map(p => p.map(r1).join(" ")).join(" L")} Z" ${a}/>`;
    switch (t) {
      case "rect": return `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${a}/>`;
      case "rounded": { const r = Math.min(10, w / 4, h / 4); return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r1(r)}" ${a}/>`; }
      case "ellipse": return `<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(w / 2)}" ry="${r1(h / 2)}" ${a}/>`;
      case "diamond": return P([[cx, y], [x + w, cy], [cx, y + h], [x, cy]]);
      case "parallelogram": { const o = Math.min(w * 0.2, 22); return P([[x + o, y], [x + w, y], [x + w - o, y + h], [x, y + h]]); }
      case "hexagon": { const o = Math.min(w * 0.2, 22); return P([[x + o, y], [x + w - o, y], [x + w, cy], [x + w - o, y + h], [x + o, y + h], [x, cy]]); }
      case "triangle": return P([[cx, y], [x + w, y + h], [x, y + h]]);
      case "process": { const o = Math.min(12, w / 8); return `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${a}/><path d="M${r1(x + o)} ${y} V${y + h} M${r1(x + w - o)} ${y} V${y + h}" ${na}/>`; }
      case "cylinder": {
        const e = Math.min(h * 0.15, 14), rx = r1(w / 2);
        return `<path d="M${x} ${r1(y + e)} A${rx} ${r1(e)} 0 0 1 ${x + w} ${r1(y + e)} V${r1(y + h - e)} A${rx} ${r1(e)} 0 0 1 ${x} ${r1(y + h - e)} Z" ${a}/>` +
          `<path d="M${x} ${r1(y + e)} A${rx} ${r1(e)} 0 0 0 ${x + w} ${r1(y + e)}" ${na}/>`;
      }
      case "document": {
        const q = h * 0.1;
        return `<path d="M${x} ${y} H${x + w} V${r1(y + h - q)} C${r1(x + w * 0.7)} ${r1(y + h - q * 3)} ${r1(x + w * 0.3)} ${r1(y + h + q * 1.6)} ${x} ${r1(y + h - q)} Z" ${a}/>`;
      }
      case "note": {
        const f = Math.min(16, w / 4, h / 4);
        return `<path d="M${x} ${y} H${r1(x + w - f)} L${x + w} ${r1(y + f)} V${y + h} H${x} Z" ${a}/><path d="M${r1(x + w - f)} ${y} V${r1(y + f)} H${x + w}" ${na}/>`;
      }
      case "cloud": {
        const c = [[.25, .85], [.06, .85], [.0, .6], [.15, .52], [.05, .3], [.28, .15], [.42, .25], [.5, .05], [.8, .08], [.8, .3], [.98, .3], [1, .6], [.88, .66], [.98, .85], [.78, .93], [.68, .85], [.6, .98], [.3, .98], [.25, .85]];
        const p = ([u, v]) => `${r1(x + u * w)} ${r1(y + v * h)}`;
        let d = `M${p(c[0])}`;
        for (let i = 1; i + 2 < c.length; i += 3) d += ` C${p(c[i])} ${p(c[i + 1])} ${p(c[i + 2])}`;
        return `<path d="${d} Z" ${a}/>`;
      }
      case "actor": {
        const hr = Math.min(w, h) * 0.18, hy = y + hr + 1, ny = hy + hr, ay = y + h * 0.42, hip = y + h * 0.66;
        return `<circle cx="${r1(cx)}" cy="${r1(hy)}" r="${r1(hr)}" ${a}/><path d="M${r1(cx)} ${r1(ny)} V${r1(hip)} M${x} ${r1(ay)} H${x + w} M${x} ${y + h} L${r1(cx)} ${r1(hip)} L${x + w} ${y + h}" ${na}/>`;
      }
      default: return "";
    }
  }
  function shapeText(s) {
    if (!s.text) return "";
    const st = s.st, pad = 6, lh = st.fs * 1.25;
    const width = s.t === "actor" ? Math.max(120, s.w * 3) : Math.max(10, s.w - pad * 2 - (s.t === "diamond" ? s.w * 0.2 : 0));
    const lines = wrap(s.text, width, st);
    const below = s.t === "actor";
    const top = below ? s.y + s.h + 4 : s.y + s.h / 2 - (lines.length * lh) / 2;
    const anchor = below ? "middle" : { left: "start", center: "middle", right: "end" }[st.align];
    const tx = below ? s.x + s.w / 2 : st.align === "left" ? s.x + pad : st.align === "right" ? s.x + s.w - pad : s.x + s.w / 2;
    return `<text font-family="${FONT}" font-size="${st.fs}" fill="${st.color}" text-anchor="${anchor}"${st.bold ? ' font-weight="bold"' : ""}${st.italic ? ' font-style="italic"' : ""}>` +
      lines.map((l, i) => `<tspan x="${r1(tx)}" y="${r1(top + lh * i + lh / 2 + st.fs * 0.35)}">${esc(l) || " "}</tspan>`).join("") + `</text>`;
  }

  // ---------- connectors ----------
  const center = s => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 });
  function sidePt(s, side) {
    const c = center(s);
    return side === "n" ? { x: c.x, y: s.y } : side === "s" ? { x: c.x, y: s.y + s.h } : side === "e" ? { x: s.x + s.w, y: c.y } : { x: s.x, y: c.y };
  }
  function autoSide(s, p) {
    const c = center(s), dx = p.x - c.x, dy = p.y - c.y;
    return Math.abs(dx) / s.w > Math.abs(dy) / s.h ? (dx > 0 ? "e" : "w") : (dy > 0 ? "s" : "n");
  }
  const refPt = end => { const s = end.id && byId(end.id); return s ? center(s) : { x: end.x, y: end.y }; };
  function endInfo(end, other) {
    const s = end.id && byId(end.id);
    if (!s) return { p: { x: end.x, y: end.y }, d: null };
    const d = end.side || autoSide(s, refPt(other));
    return { p: sidePt(s, d), d };
  }
  const H = d => d === "e" || d === "w";
  const mv = (p, d, k) => d === "e" ? { x: p.x + k, y: p.y } : d === "w" ? { x: p.x - k, y: p.y } : d === "s" ? { x: p.x, y: p.y + k } : d === "n" ? { x: p.x, y: p.y - k } : p;
  function route(e) {
    const A = endInfo(e.a, e.b), B = endInfo(e.b, e.a);
    let da = A.d, db = B.d;
    const dx = B.p.x - A.p.x, dy = B.p.y - A.p.y;
    if (!da) da = db ? (H(db) ? (dx > 0 ? "e" : "w") : (dy > 0 ? "s" : "n")) : (Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "e" : "w") : (dy > 0 ? "s" : "n"));
    if (!db) db = H(da) ? (dx > 0 ? "w" : "e") : (dy > 0 ? "n" : "s");
    if (e.st.kind === "straight") return { pts: [A.p, B.p] };
    if (e.st.kind === "curve") {
      const k = Math.max(30, Math.hypot(dx, dy) / 2.5);
      return { pts: [A.p, B.p], c1: mv(A.p, da, k), c2: mv(B.p, db, k) };
    }
    const stub = 18, ea = A.d ? mv(A.p, da, stub) : A.p, eb = B.d ? mv(B.p, db, stub) : B.p;
    let mid;
    if (H(da) && H(db)) { const mx = (ea.x + eb.x) / 2; mid = [{ x: mx, y: ea.y }, { x: mx, y: eb.y }]; }
    else if (!H(da) && !H(db)) { const my = (ea.y + eb.y) / 2; mid = [{ x: ea.x, y: my }, { x: eb.x, y: my }]; }
    else if (H(da)) mid = [{ x: eb.x, y: ea.y }];
    else mid = [{ x: ea.x, y: eb.y }];
    const raw = [A.p, ea, ...mid, eb, B.p], pts = [];
    for (const p of raw) {
      const q = pts[pts.length - 1];
      if (q && Math.abs(q.x - p.x) < 0.01 && Math.abs(q.y - p.y) < 0.01) continue;
      if (pts.length >= 2) { const o = pts[pts.length - 2]; if ((Math.abs(o.x - q.x) < .01 && Math.abs(q.x - p.x) < .01) || (Math.abs(o.y - q.y) < .01 && Math.abs(q.y - p.y) < .01)) pts.pop(); }
      pts.push(p);
    }
    return { pts };
  }
  function head(type, tip, from, sw, color) {
    if (!type || type === "none") return { svg: "", back: 0 };
    const ang = Math.atan2(tip.y - from.y, tip.x - from.x), L = 8 + sw * 2.2, W = L * 0.45;
    const P = (l, w) => `${r1(tip.x - Math.cos(ang) * l - Math.sin(ang) * w)} ${r1(tip.y - Math.sin(ang) * l + Math.cos(ang) * w)}`;
    const t = `${r1(tip.x)} ${r1(tip.y)}`;
    switch (type) {
      case "arrow": return { svg: `<path d="M${t} L${P(L, W)} L${P(L, -W)} Z" fill="${color}" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round"/>`, back: L * 0.8 };
      case "open": return { svg: `<path d="M${P(L, W)} L${t} L${P(L, -W)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`, back: 0 };
      case "diamond": return { svg: `<path d="M${t} L${P(L * .7, W)} L${P(L * 1.4, 0)} L${P(L * .7, -W)} Z" fill="${color}" stroke="${color}" stroke-width="${sw}"/>`, back: L * 1.3 };
      case "circle": { const c = P(L / 2, 0).split(" "); return { svg: `<circle cx="${c[0]}" cy="${c[1]}" r="${r1(L / 2)}" fill="${PAGE}" stroke="${color}" stroke-width="${sw}"/>`, back: L }; }
      default: return { svg: "", back: 0 };
    }
  }
  const back = (tip, from, k) => { const l = Math.hypot(tip.x - from.x, tip.y - from.y) || 1; k = Math.min(k, l * 0.9); return { x: tip.x - (tip.x - from.x) / l * k, y: tip.y - (tip.y - from.y) / l * k }; };
  function edgeGeo(e) {
    const r = route(e), st = e.st, color = st.stroke === "none" ? "transparent" : st.stroke;
    const pts = r.pts.map(p => ({ ...p }));
    let fromA, fromB;
    if (r.c1) { fromA = r.c1; fromB = r.c2; } else { fromA = pts[1]; fromB = pts[pts.length - 2]; }
    const hb = head(st.end, pts[pts.length - 1], fromB, st.sw, color), ha = head(st.start, pts[0], fromA, st.sw, color);
    const P0 = back(pts[0], fromA, ha.back), P1 = back(pts[pts.length - 1], fromB, hb.back);
    const line = [P0, ...pts.slice(1, -1), P1];
    const d = r.c1 ? `M${r1(P0.x)} ${r1(P0.y)} C${r1(r.c1.x)} ${r1(r.c1.y)} ${r1(r.c2.x)} ${r1(r.c2.y)} ${r1(P1.x)} ${r1(P1.y)}`
      : "M" + line.map(p => `${r1(p.x)} ${r1(p.y)}`).join(" L");
    // label position: middle of the path
    let mid;
    if (r.c1) { const [a, b, c, dd] = [pts[0], r.c1, r.c2, pts[1]]; mid = { x: (a.x + 3 * b.x + 3 * c.x + dd.x) / 8, y: (a.y + 3 * b.y + 3 * c.y + dd.y) / 8 }; }
    else {
      const seg = []; let tot = 0;
      for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); seg.push(l); tot += l; }
      let k = tot / 2, i = 0; while (i < seg.length - 1 && k > seg[i]) { k -= seg[i]; i++; }
      const a = pts[i], b = pts[i + 1], f = seg[i] ? k / seg[i] : 0; mid = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    return { d, heads: ha.svg + hb.svg, mid, pts, color };
  }
  function edgeMarkup(e, g = edgeGeo(e)) {
    const st = e.st;
    let s = `<path d="${g.d}" fill="none" stroke="${g.color}" stroke-width="${st.sw}"${dashAttr(st.dash, st.sw)} stroke-linejoin="round"/>` + g.heads;
    if (e.text) {
      const tst = { fs: st.fs, bold: false, italic: false }, lh = st.fs * 1.25, lines = String(e.text).split("\n");
      const w = Math.max(...lines.map(l => textW(l, tst))) + 8, h = lines.length * lh + 2;
      s += `<rect x="${r1(g.mid.x - w / 2)}" y="${r1(g.mid.y - h / 2)}" width="${r1(w)}" height="${r1(h)}" fill="${PAGE}"/>` +
        `<text font-family="${FONT}" font-size="${st.fs}" fill="${st.color}" text-anchor="middle">` +
        lines.map((l, i) => `<tspan x="${r1(g.mid.x)}" y="${r1(g.mid.y - h / 2 + 1 + lh * i + lh / 2 + st.fs * 0.35)}">${esc(l) || " "}</tspan>`).join("") + `</text>`;
    }
    return s;
  }
  const markup = i => isEdge(i) ? edgeMarkup(i) : body(i.t, i.x, i.y, i.w, i.h, i.st) + shapeText(i);

  // ---------- rendering ----------
  function render() {
    world.setAttribute("transform", `translate(${r1(px)} ${r1(py)}) scale(${z})`);
    for (const id of ["dg-grid", "dg-grid5"]) svg.querySelector("#" + id).setAttribute("patternTransform", `translate(${r1(px)} ${r1(py)}) scale(${z})`);
    $(".dg-gridr").style.display = showGrid ? "" : "none";
    gItems.innerHTML = items.map(i => {
      if (isEdge(i)) { const g = edgeGeo(i); return `<g class="dg-it" data-id="${i.id}">${edgeMarkup(i, g)}<path class="hit" d="${g.d}" fill="none" stroke="transparent" stroke-width="${Math.max(12, 12 / z)}"/></g>`; }
      return `<g class="dg-it" data-id="${i.id}">${markup(i)}<rect class="hit" x="${i.x}" y="${i.y}" width="${i.w}" height="${i.h}" fill="transparent"/></g>`;
    }).join("");
    ui();
    $(".dg-zoom").textContent = Math.round(z * 100) + "%";
  }
  function ui() {
    const k = 1 / z, out = [];
    for (const id of sel) {
      const i = byId(id); if (!i) continue;
      if (isEdge(i)) {
        const g = edgeGeo(i);
        out.push(`<path d="${g.d}" fill="none" stroke="#4c84f0" stroke-width="${2 * k}" stroke-dasharray="${4 * k} ${3 * k}" pointer-events="none"/>`);
        const a = g.pts[0], b = g.pts[g.pts.length - 1];
        for (const [h, p] of [["a", a], ["b", b]]) out.push(`<circle data-h="${h}" data-id="${i.id}" cx="${p.x}" cy="${p.y}" r="${5 * k}" fill="${i[h].id ? "#4c84f0" : "#fff"}" stroke="#4c84f0" stroke-width="${1.5 * k}" class="dg-hd"/>`);
      } else {
        out.push(`<rect x="${i.x - 3 * k}" y="${i.y - 3 * k}" width="${i.w + 6 * k}" height="${i.h + 6 * k}" fill="none" stroke="#4c84f0" stroke-width="${1.5 * k}" stroke-dasharray="${4 * k} ${3 * k}" pointer-events="none"/>`);
      }
    }
    const only = sel.size === 1 && byId([...sel][0]);
    if (only && !isEdge(only) && !(drag && drag.kind === "move")) {
      const s = only, hs = 8 * k;
      const H8 = { nw: [0, 0], n: [.5, 0], ne: [1, 0], e: [1, .5], se: [1, 1], s: [.5, 1], sw: [0, 1], w: [0, .5] };
      for (const [h, [u, v]] of Object.entries(H8)) out.push(`<rect data-h="${h}" class="dg-hd dg-h-${h}" x="${s.x + s.w * u - hs / 2}" y="${s.y + s.h * v - hs / 2}" width="${hs}" height="${hs}" rx="${1.5 * k}" fill="#fff" stroke="#4c84f0" stroke-width="${1.5 * k}"/>`);
    }
    // connection dots on the hovered shape, or targets while dragging a connector
    const tgt = drag && (drag.kind === "end") ? drag.target : null;
    if (tgt) {
      const s = byId(tgt.id);
      out.push(`<rect x="${s.x - 4 * k}" y="${s.y - 4 * k}" width="${s.w + 8 * k}" height="${s.h + 8 * k}" fill="none" stroke="#1abc9c" stroke-width="${2.5 * k}" rx="${4 * k}" pointer-events="none"/>`);
      for (const side of ["n", "e", "s", "w"]) { const p = sidePt(s, side); out.push(`<circle cx="${p.x}" cy="${p.y}" r="${(tgt.side === side ? 6 : 3.5) * k}" fill="${tgt.side === side ? "#1abc9c" : "#fff"}" stroke="#1abc9c" stroke-width="${1.5 * k}" pointer-events="none"/>`); }
    } else if (hover && !drag && byId(hover) && !isEdge(byId(hover))) {
      const s = byId(hover);
      for (const side of ["n", "e", "s", "w"]) {
        const p = mv(sidePt(s, side), side, 16 * k);
        out.push(`<g data-anchor="${side}" data-id="${s.id}" class="dg-anc"><circle cx="${p.x}" cy="${p.y}" r="${9 * k}" fill="transparent"/><circle cx="${p.x}" cy="${p.y}" r="${5 * k}" fill="#4c84f0" fill-opacity=".85" stroke="#fff" stroke-width="${1.2 * k}"/></g>`);
      }
    }
    if (drag && drag.kind === "band") {
      const b = norm(drag.p0, drag.p1);
      out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#4c84f0" fill-opacity=".08" stroke="#4c84f0" stroke-width="${k}" pointer-events="none"/>`);
    }
    gUi.innerHTML = out.join("");
  }
  const norm = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

  // ---------- history & storage ----------
  const snapshot = () => JSON.stringify(items);
  function rec() { hist.push(snapshot()); if (hist.length > 150) hist.shift(); fut = []; }
  function restore(s) { items = JSON.parse(s); for (const id of [...sel]) if (!byId(id)) sel.delete(id); changed(true); }
  function undo() { if (!hist.length) return; fut.push(snapshot()); restore(hist.pop()); }
  function redo() { if (!fut.length) return; hist.push(snapshot()); restore(fut.pop()); }
  let saveT;
  function changed(panel = false) {
    render(); if (panel) renderProps();
    clearTimeout(saveT); saveT = setTimeout(() => localStorage.setItem("lw-diagram", JSON.stringify({ items, z, px, py })), 300);
  }
  function load(data) {
    items = (data.items || []).filter(i => i && i.id);
    for (const i of items) { if (isEdge(i)) i.st = { ...DEF_EDGE, ...i.st }; else i.st = { ...DEF_ST, ...i.st }; }
    seq = 1 + Math.max(0, ...items.map(i => +String(i.id).replace(/\D/g, "") || 0));
    sel.clear(); hist = []; fut = [];
  }

  // ---------- creating ----------
  function addShape(t, x, y) {
    const [w, h] = SIZE[t];
    const st = { ...DEF_ST };
    if (t === "text") { st.fill = "none"; st.stroke = "none"; }
    if (t === "note") st.fill = "#fff2cc";
    const s = { id: nid(), t, x: sn(x - w / 2), y: sn(y - h / 2), w, h, text: t === "text" ? T("Text") : "", st };
    rec(); items.push(s); sel = new Set([s.id]); changed(true);
    return s;
  }
  function viewCenter() { const r = stage.getBoundingClientRect(); return { x: (r.width / 2 - px) / z, y: (r.height / 2 - py) / z }; }
  let lastAdd = null;
  $(".dg-shapes").innerHTML = SHAPES.map(([t, l]) => `<button type="button" class="dg-shape" draggable="true" data-t="${t}" title="${l}">${preview(t)}</button>`).join("");
  root.querySelectorAll(".dg-shape").forEach(b => {
    b.addEventListener("click", () => {
      let c = viewCenter();
      if (lastAdd && Math.abs(lastAdd.x - c.x) < 200 && Math.abs(lastAdd.y - c.y) < 200 && byId(lastAdd.id)) c = { x: lastAdd.x + 30, y: lastAdd.y + 30 };
      const s = addShape(b.dataset.t, c.x, c.y); lastAdd = { id: s.id, x: s.x + s.w / 2, y: s.y + s.h / 2 };
    });
    b.addEventListener("dragstart", e => { e.dataTransfer.setData("text/x-lw-shape", b.dataset.t); e.dataTransfer.effectAllowed = "copy"; });
  });
  stage.addEventListener("dragover", e => { e.preventDefault(); });
  stage.addEventListener("drop", async e => {
    e.preventDefault();
    const t = e.dataTransfer.getData("text/x-lw-shape");
    if (t) { const p = toWorld(e); addShape(t, p.x, p.y); return; }
    const f = e.dataTransfer.files[0];
    if (f) openFile(f);
  });

  // ---------- pointer ----------
  function toWorld(e) { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left - px) / z, y: (e.clientY - r.top - py) / z }; }
  function shapeAt(p, except) {
    for (let i = items.length - 1; i >= 0; i--) {
      const s = items[i];
      if (isEdge(s) || s.id === except) continue;
      const m = 6 / z;
      if (p.x >= s.x - m && p.x <= s.x + s.w + m && p.y >= s.y - m && p.y <= s.y + s.h + m) return s;
    }
    return null;
  }
  function targetFor(p, edge, which) {
    const other = edge[which === "a" ? "b" : "a"];
    const s = shapeAt(p, null);
    if (!s || (other.id === s.id && edge.st.kind !== "curve" && false)) return null;
    let side = null;
    for (const d of ["n", "e", "s", "w"]) { const q = sidePt(s, d); if (Math.hypot(q.x - p.x, q.y - p.y) < 14 / z) side = d; }
    return { id: s.id, side };
  }
  svg.addEventListener("pointerdown", e => {
    if (editing) commitEdit();
    stage.focus({ preventScroll: true });
    const p = toWorld(e);
    if (e.button === 1 || e.button === 2 || space) { drag = { kind: "pan", sx: e.clientX, sy: e.clientY, px, py }; svg.setPointerCapture(e.pointerId); svg.classList.add("panning"); e.preventDefault(); return; }
    if (e.button !== 0) return;
    if (isDouble(e) && !e.target.closest("[data-h], [data-anchor]")) { drag = null; e.preventDefault(); setTimeout(() => onDouble(e)); return; }
    const hd = e.target.closest("[data-h]"), anc = e.target.closest("[data-anchor]"), it = e.target.closest(".dg-it");
    svg.setPointerCapture(e.pointerId);
    if (anc) { // new connector from a shape side
      const e2 = { id: nid(), type: "edge", a: { id: anc.dataset.id, side: anc.dataset.anchor }, b: { x: p.x, y: p.y }, text: "", st: { ...DEF_EDGE } };
      drag = { kind: "end", edge: e2, which: "b", fresh: true, from: anc.dataset.id, side: anc.dataset.anchor, p0: p, before: snapshot() };
      items.push(e2); sel = new Set([e2.id]); hover = null; render(); return;
    }
    if (hd && hd.dataset.id) { // connector end
      const ed = byId(hd.dataset.id);
      drag = { kind: "end", edge: ed, which: hd.dataset.h, before: snapshot(), p0: p };
      return;
    }
    if (hd) { const s = byId([...sel][0]); drag = { kind: "resize", h: hd.dataset.h, s, o: { x: s.x, y: s.y, w: s.w, h: s.h }, p0: p, before: snapshot() }; return; }
    if (it) {
      const id = it.dataset.id;
      if (e.shiftKey || e.ctrlKey || e.metaKey) { sel.has(id) ? sel.delete(id) : sel.add(id); render(); renderProps(); drag = null; return; }
      if (!sel.has(id)) { sel = new Set([id]); renderProps(); }
      const orig = {};
      for (const sid of sel) {
        const i = byId(sid);
        if (isEdge(i)) orig[sid] = { a: { ...i.a }, b: { ...i.b } }; else orig[sid] = { x: i.x, y: i.y };
      }
      drag = { kind: "move", p0: p, orig, before: snapshot(), lead: [...sel].map(byId).find(i => !isEdge(i)) };
      render(); return;
    }
    if (!e.shiftKey) { sel.clear(); renderProps(); }
    drag = { kind: "band", p0: p, p1: p, add: new Set(sel) };
    render();
  });
  svg.addEventListener("pointermove", e => {
    const p = toWorld(e);
    if (!drag) {
      const a = e.target.closest("[data-anchor]"), it = e.target.closest(".dg-it");
      const h = a ? a.dataset.id : it ? it.dataset.id : (shapeAt(p) || {}).id || null;
      if (h !== hover) { hover = h; ui(); }
      return;
    }
    if (drag.kind === "pan") { px = drag.px + e.clientX - drag.sx; py = drag.py + e.clientY - drag.sy; render(); return; }
    if (drag.kind === "band") { drag.p1 = p; ui(); return; }
    if (drag.kind === "move") {
      let dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
      if (drag.lead && snap) { const o = drag.orig[drag.lead.id]; dx = sn(o.x + dx) - o.x; dy = sn(o.y + dy) - o.y; }
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      drag.moved = drag.moved || Math.abs(dx) + Math.abs(dy) > 0;
      for (const [id, o] of Object.entries(drag.orig)) {
        const i = byId(id);
        if (isEdge(i)) { for (const w of ["a", "b"]) if (!i[w].id) { i[w].x = o[w].x + dx; i[w].y = o[w].y + dy; } }
        else { i.x = r1(o.x + dx); i.y = r1(o.y + dy); }
      }
      render(); return;
    }
    if (drag.kind === "resize") {
      const o = drag.o, h = drag.h, s = drag.s;
      let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
      if (h.includes("w")) x1 = Math.min(sn(p.x), x2 - 10); if (h.includes("e")) x2 = Math.max(sn(p.x), x1 + 10);
      if (h.includes("n")) y1 = Math.min(sn(p.y), y2 - 10); if (h.includes("s")) y2 = Math.max(sn(p.y), y1 + 10);
      if (e.shiftKey && h.length === 2) { const r = o.w / o.h, w = x2 - x1, hh = w / r; if (h.includes("n")) y1 = y2 - hh; else y2 = y1 + hh; }
      Object.assign(s, { x: r1(x1), y: r1(y1), w: r1(x2 - x1), h: r1(y2 - y1) });
      drag.moved = true; render(); return;
    }
    if (drag.kind === "end") {
      const ed = drag.edge, w = drag.which;
      drag.moved = drag.moved || Math.hypot(p.x - drag.p0.x, p.y - drag.p0.y) > 4 / z;
      drag.target = targetFor(p, ed, w);
      if (drag.target && drag.fresh && drag.target.id === drag.from) drag.target = null;
      ed[w] = drag.target ? { ...drag.target } : { x: r1(p.x), y: r1(p.y) };
      render();
    }
  });
  function endDrag(e) {
    if (!drag) return;
    const d = drag; drag = null; svg.classList.remove("panning");
    if (d.kind === "band") {
      const b = norm(d.p0, d.p1);
      if (b.w > 2 || b.h > 2) {
        sel = new Set(d.add);
        for (const i of items) {
          const bb = bbox([i]);
          if (bb && bb.x >= b.x && bb.y >= b.y && bb.x + bb.w <= b.x + b.w && bb.y + bb.h <= b.y + b.h) sel.add(i.id);
        }
      }
      render(); renderProps(); return;
    }
    if (d.kind === "pan") { changed(); return; }
    if (d.kind === "end" && d.fresh && !d.moved) {
      // click on a dot: clone the shape on that side and connect it
      items = items.filter(i => i !== d.edge);
      const s = byId(d.from), gap = 60;
      const n = { ...JSON.parse(JSON.stringify(s)), id: nid(), text: "" };
      if (d.side === "e") n.x = s.x + s.w + gap; if (d.side === "w") n.x = s.x - s.w - gap;
      if (d.side === "s") n.y = s.y + s.h + gap; if (d.side === "n") n.y = s.y - s.h - gap;
      hist.push(d.before); fut = [];
      items.push(n, { id: nid(), type: "edge", a: { id: s.id }, b: { id: n.id }, text: "", st: { ...DEF_EDGE } });
      sel = new Set([n.id]); changed(true); return;
    }
    if (d.kind === "end" && d.fresh && !d.edge.b.id && Math.hypot(d.edge.b.x - d.p0.x, d.edge.b.y - d.p0.y) < 10) { items = items.filter(i => i !== d.edge); sel.clear(); render(); renderProps(); return; }
    if (d.moved || d.fresh) { hist.push(d.before); fut = []; changed(true); } else render();
  }
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("pointerleave", () => { if (!drag && hover) { hover = null; ui(); } });
  svg.addEventListener("contextmenu", e => e.preventDefault());
  svg.addEventListener("wheel", e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(z * Math.exp(-e.deltaY * 0.0022), e);
    else { px -= e.shiftKey ? e.deltaY : e.deltaX; py -= e.shiftKey ? 0 : e.deltaY; render(); }
  }, { passive: false });
  function zoomAt(nz, e) {
    nz = Math.min(4, Math.max(0.15, nz));
    const r = svg.getBoundingClientRect(), sx = e ? e.clientX - r.left : r.width / 2, sy = e ? e.clientY - r.top : r.height / 2;
    px = sx - (sx - px) * nz / z; py = sy - (sy - py) * nz / z; z = nz; render();
  }
  function fit() {
    const b = bbox(items); if (!b) { z = 1; px = 40; py = 40; render(); return; }
    const r = svg.getBoundingClientRect(), pad = 40;
    z = Math.min(2, Math.max(0.15, Math.min((r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h)));
    px = (r.width - b.w * z) / 2 - b.x * z; py = (r.height - b.h * z) / 2 - b.y * z; render();
  }
  function bbox(list) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    const add = (x, y) => { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); };
    for (const i of list) {
      if (isEdge(i)) { const g = edgeGeo(i); g.pts.forEach(p => add(p.x, p.y)); if (i.text) { const w = Math.max(...String(i.text).split("\n").map(l => textW(l, { fs: i.st.fs }))) / 2 + 6; add(g.mid.x - w, g.mid.y - i.st.fs); add(g.mid.x + w, g.mid.y + i.st.fs); } }
      else { add(i.x, i.y); add(i.x + i.w, i.y + i.h); if (i.t === "actor" && i.text) { const w = Math.max(i.w, ...wrap(i.text, Math.max(120, i.w * 3), i.st).map(l => textW(l, i.st))); add(i.x + i.w / 2 - w / 2, i.y + i.h + i.st.fs * 1.4 * wrap(i.text, Math.max(120, i.w * 3), i.st).length + 6); add(i.x + i.w / 2 + w / 2, i.y); } }
    }
    return x1 === Infinity ? null : { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
  }

  // ---------- text editing ----------
  // Own double-click detection: the item layer is redrawn on pointerdown, so the browser's dblclick is unreliable.
  let lastDown = { t: 0, x: 0, y: 0 };
  function isDouble(e) {
    const now = performance.now(), d = now - lastDown.t < 420 && Math.hypot(e.clientX - lastDown.x, e.clientY - lastDown.y) < 6;
    lastDown = d ? { t: 0, x: 0, y: 0 } : { t: now, x: e.clientX, y: e.clientY };
    return d;
  }
  function onDouble(e) {
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const it = under && under.closest(".dg-it");
    if (it) { startEdit(byId(it.dataset.id)); return; }
    const p = toWorld(e); const s = addShape("text", p.x, p.y); startEdit(s, true);
  }
  function startEdit(i, selectAll = true) {
    if (!i) return;
    editing = { id: i.id, before: snapshot() };
    sel = new Set([i.id]); render(); renderProps();
    const st = i.st, fs = st.fs * z;
    let x, y, w, h;
    if (isEdge(i)) { const g = edgeGeo(i); w = 180; h = Math.max(36, fs * 2.6); x = g.mid.x * z + px - w / 2; y = g.mid.y * z + py - h / 2; }
    else if (i.t === "actor") { w = Math.max(140, i.w * 3 * z); h = Math.max(36, fs * 2.6); x = (i.x + i.w / 2) * z + px - w / 2; y = (i.y + i.h) * z + py + 4; }
    else { w = Math.max(80, i.w * z); h = Math.max(30, i.h * z); x = i.x * z + px; y = i.y * z + py; }
    Object.assign(edit.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px", fontSize: fs + "px", fontWeight: st.bold ? "700" : "400",
      fontStyle: st.italic ? "italic" : "normal", textAlign: isEdge(i) ? "center" : st.align, color: st.color || "#202020", paddingTop: isEdge(i) || i.t === "actor" ? "6px" : Math.max(4, h / 2 - fs * 0.7 * Math.max(1, (i.text || "").split("\n").length)) + "px" });
    edit.value = i.text || ""; edit.hidden = false; edit.focus(); if (selectAll) edit.select();
  }
  function commitEdit(cancel = false) {
    if (!editing) return;
    const i = byId(editing.id), ed = editing; editing = null; edit.hidden = true;
    if (!i || cancel) { render(); return; }
    const v = edit.value.replace(/\s+$/, "");
    if (v !== (i.text || "")) { hist.push(ed.before); fut = []; i.text = v; }
    if (i.t === "text" && !v) items = items.filter(x => x !== i);
    changed(true); stage.focus({ preventScroll: true });
  }
  edit.addEventListener("blur", () => commitEdit());
  edit.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); commitEdit(); }
  });

  // ---------- commands ----------
  function del() {
    if (!sel.size) return;
    rec();
    items = items.filter(i => !sel.has(i.id) && !(isEdge(i) && (sel.has(i.a.id) || sel.has(i.b.id))));
    sel.clear(); changed(true);
  }
  function copy() {
    if (!sel.size) return;
    const pick = items.filter(i => sel.has(i.id)), ids = new Set(pick.map(i => i.id));
    clip = JSON.parse(JSON.stringify(pick)).map(i => {
      if (isEdge(i)) for (const w of ["a", "b"]) if (i[w].id && !ids.has(i[w].id)) { const g = edgeGeo(byId(i.id)).pts; const p = w === "a" ? g[0] : g[g.length - 1]; i[w] = { x: p.x, y: p.y }; }
      return i;
    });
    clip.n = 0;
  }
  function paste() {
    if (!clip || !clip.length) return;
    clip.n = (clip.n || 0) + 1;
    const off = 20 * clip.n, map = {};
    const add = JSON.parse(JSON.stringify(clip)).map(i => { map[i.id] = nid(); i.id = map[i.id]; return i; });
    for (const i of add) {
      if (isEdge(i)) for (const w of ["a", "b"]) { if (i[w].id) i[w].id = map[i[w].id]; else { i[w].x += off; i[w].y += off; } }
      else { i.x += off; i.y += off; }
    }
    rec(); items.push(...add); sel = new Set(add.map(i => i.id)); changed(true);
  }
  function order(front) {
    if (!sel.size) return;
    rec();
    const a = items.filter(i => sel.has(i.id)), b = items.filter(i => !sel.has(i.id));
    items = front ? [...b, ...a] : [...a, ...b]; changed();
  }
  function align(how) {
    const ss = [...sel].map(byId).filter(i => i && !isEdge(i)); if (ss.length < 2) return;
    rec();
    const b = bbox(ss);
    for (const s of ss) {
      if (how === "left") s.x = b.x; if (how === "right") s.x = b.x + b.w - s.w; if (how === "center") s.x = r1(b.x + b.w / 2 - s.w / 2);
      if (how === "top") s.y = b.y; if (how === "bottom") s.y = b.y + b.h - s.h; if (how === "middle") s.y = r1(b.y + b.h / 2 - s.h / 2);
    }
    if (how === "hdist" || how === "vdist") {
      const k = how === "hdist" ? "x" : "y", L = how === "hdist" ? "w" : "h";
      ss.sort((p, q) => p[k] - q[k]);
      const total = ss.reduce((t, s) => t + s[L], 0), gap = (b[L] - total) / (ss.length - 1);
      let pos = b[k]; for (const s of ss) { s[k] = r1(pos); pos += s[L] + gap; }
    }
    changed();
  }
  function nudge(dx, dy) {
    if (!sel.size) return;
    rec();
    for (const id of sel) { const i = byId(id); if (isEdge(i)) { for (const w of ["a", "b"]) if (!i[w].id) { i[w].x += dx; i[w].y += dy; } } else { i.x += dx; i.y += dy; } }
    changed();
  }
  function newDiagram() {
    if (items.length && !confirmClear()) return;
    rec(); items = []; sel.clear(); z = 1; px = 40; py = 40; changed(true);
  }
  function confirmClear() { return window.confirm(T("Start a new diagram? The current one is removed (Undo brings it back).")); }

  // ---------- save / open / export ----------
  function save() { window.Color.download("diagram.json", JSON.stringify({ app: "LocalWOW Diagram", version: 1, items }, null, 1), "application/json"); }
  async function openFile(f) {
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.items)) throw 0;
      const prev = snapshot(); load(data); hist = [prev]; changed(true); fit();
    } catch (_) { window.Color.toast(T("This is not a LocalWOW diagram file.")); }
  }
  function exportSVG() {
    const list = sel.size && $(".dg-onlysel")?.checked ? items.filter(i => sel.has(i.id)) : items;
    const b = bbox(list); if (!b) { window.Color.toast(T("The diagram is empty.")); return null; }
    const pad = 20, w = Math.ceil(b.w + pad * 2), h = Math.ceil(b.h + pad * 2);
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${r1(b.x - pad)} ${r1(b.y - pad)} ${w} ${h}">` +
      (transparent ? "" : `<rect x="${r1(b.x - pad)}" y="${r1(b.y - pad)}" width="${w}" height="${h}" fill="${PAGE}"/>`) + list.map(markup).join("") + `</svg>`, w, h };
  }
  async function exportPNG() {
    const x = exportSVG(); if (!x) return;
    const scale = 2, img = new Image();
    img.src = URL.createObjectURL(new Blob([x.svg], { type: "image/svg+xml" }));
    await img.decode();
    const c = document.createElement("canvas"); c.width = x.w * scale; c.height = x.h * scale;
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    c.toBlob(b => window.Color.download("diagram.png", b), "image/png");
  }
  async function exportPDF() {
    const x = exportSVG(); if (!x) return;
    const fd = new FormData(); fd.append("svg", x.svg);
    const r = await fetch("/api/util/svg-pdf", { method: "POST", body: fd });
    if (!r.ok) { const d = await r.json().catch(() => ({})); window.Color.toast(d.error || T("Could not create the PDF.")); return; }
    window.Color.download("diagram.pdf", await r.blob());
  }

  // ---------- toolbar & keys ----------
  const ACT = {
    new: newDiagram, open: () => $(".dg-file").click(), save, undo, redo, delete: del,
    zoomin: () => zoomAt(z * 1.2), zoomout: () => zoomAt(z / 1.2), zoom100: () => zoomAt(1), fit,
    png: exportPNG, svg: () => { const x = exportSVG(); if (x) window.Color.download("diagram.svg", x.svg, "image/svg+xml"); }, pdf: exportPDF,
    full: () => { const el = $(".dg"); document.fullscreenElement ? document.exitFullscreen() : (el.requestFullscreen ? el.requestFullscreen() : el.classList.toggle("dg-max")); },
  };
  root.querySelectorAll("[data-a]").forEach(b => b.addEventListener("click", () => ACT[b.dataset.a]()));
  document.addEventListener("fullscreenchange", () => { $(".dg").classList.toggle("dg-max", !!document.fullscreenElement); setTimeout(render, 50); });
  $(".dg-file").addEventListener("change", e => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ""; });
  document.addEventListener("keydown", e => {
    if (editing) return;
    const tag = (document.activeElement || {}).tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) && document.activeElement !== stage) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === " ") { space = true; svg.classList.add("can-pan"); if (document.activeElement === stage || tag === "BODY") e.preventDefault(); return; }
    if (mod && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && k === "y") { e.preventDefault(); redo(); }
    else if (mod && k === "s") { e.preventDefault(); save(); }
    else if (mod && k === "a") { e.preventDefault(); sel = new Set(items.map(i => i.id)); render(); renderProps(); }
    else if (mod && k === "c") { copy(); }
    else if (mod && k === "x") { copy(); del(); }
    else if (mod && k === "v") { e.preventDefault(); paste(); }
    else if (mod && k === "d") { e.preventDefault(); copy(); paste(); }
    else if (mod && (k === "+" || k === "=")) { e.preventDefault(); zoomAt(z * 1.2); }
    else if (mod && k === "-") { e.preventDefault(); zoomAt(z / 1.2); }
    else if (k === "delete" || k === "backspace") { if (sel.size) { e.preventDefault(); del(); } }
    else if (k === "escape") { sel.clear(); render(); renderProps(); }
    else if ((k === "enter" || k === "f2") && sel.size === 1) { e.preventDefault(); startEdit(byId([...sel][0])); }
    else if (k.startsWith("arrow") && sel.size) { e.preventDefault(); const s = e.shiftKey ? GRID : 1; nudge(k === "arrowleft" ? -s : k === "arrowright" ? s : 0, k === "arrowup" ? -s : k === "arrowdown" ? s : 0); }
  });
  document.addEventListener("keyup", e => { if (e.key === " ") { space = false; svg.classList.remove("can-pan"); } });

  // ---------- properties panel ----------
  const sw = (list, key, cur) => `<div class="dg-sw">${list.map(c => `<button type="button" data-k="${key}" data-v="${c}" class="${c === cur ? "on" : ""}${c === "none" ? " none" : ""}" style="${c === "none" ? "" : `background:${c}`}" title="${c === "none" ? T("None") : c}"></button>`).join("")}
    <input type="color" data-k="${key}" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : "#ffffff"}" title="${T("Custom color")}"></div>`;
  const selBox = (key, opts, cur) => `<select data-k="${key}">${opts.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  const DASH = [["solid", T("Solid")], ["dashed", T("Dashed")], ["dotted", T("Dotted")]];
  const WIDTH = [[0, "0"], [1, "1"], [1.5, "1.5"], [2, "2"], [3, "3"], [4, "4"], [6, "6"]];
  const ENDS = [["none", T("None")], ["arrow", "▶ " + T("Arrow")], ["open", "> " + T("Open arrow")], ["diamond", "◆ " + T("Diamond")], ["circle", "○ " + T("Circle")]];
  function renderProps() {
    const list = [...sel].map(byId).filter(Boolean), ss = list.filter(i => !isEdge(i)), es = list.filter(isEdge);
    let h = "";
    if (!list.length) {
      h = `<h4>${T("Diagram")}</h4>
        <label class="check"><input type="checkbox" data-g="grid"${showGrid ? " checked" : ""}> ${T("Show grid")}</label>
        <label class="check"><input type="checkbox" data-g="snap"${snap ? " checked" : ""}> ${T("Snap to grid")}</label>
        <label class="check"><input type="checkbox" data-g="transparent"${transparent ? " checked" : ""}> ${T("Transparent background (PNG/SVG)")}</label>
        <h4>${T("Shortcuts")}</h4><dl class="dg-keys">
          <dt>${T("Double-click")}</dt><dd>${T("Edit text / add text")}</dd><dt>${T("Drag a dot")}</dt><dd>${T("Connect shapes")}</dd>
          <dt>${T("Click a dot")}</dt><dd>${T("Add a connected copy")}</dd><dt>${T("Space + drag")}</dt><dd>${T("Move the page")}</dd>
          <dt>Ctrl + ${T("wheel")}</dt><dd>${T("Zoom")}</dd><dt>Ctrl + C / V / D</dt><dd>${T("Copy, paste, duplicate")}</dd>
          <dt>Ctrl + Z / Y</dt><dd>${T("Undo, redo")}</dd><dt>${T("Arrow keys")}</dt><dd>${T("Move (Shift: 10 px)")}</dd></dl>
        <p class="dg-tip">${T("Your diagram is saved in this browser automatically. Use Save to keep a file.")}</p>`;
    } else {
      if (ss.length) {
        const s = ss[0].st;
        h += `<h4>${ss.length > 1 ? T("{n} shapes", { n: ss.length }) : T("Shape")}</h4>
          <label>${T("Fill")}</label>${sw(FILLS, "fill", s.fill)}
          <label>${T("Line")}</label>${sw(LINES, "stroke", s.stroke)}
          <div class="dg-row"><div><label>${T("Line width")}</label>${selBox("sw", WIDTH, s.sw)}</div><div><label>${T("Line style")}</label>${selBox("dash", DASH, s.dash)}</div></div>
          <h4>${T("Text")}</h4>
          <div class="dg-row"><div><label>${T("Size")}</label><input type="number" data-k="fs" min="6" max="96" value="${s.fs}"></div>
            <div><label>${T("Color")}</label><input type="color" data-k="color" value="${s.color}"></div></div>
          <div class="dg-tg"><button type="button" data-k="bold" data-v="${!s.bold}" class="${s.bold ? "on" : ""}"><b>B</b></button><button type="button" data-k="italic" data-v="${!s.italic}" class="${s.italic ? "on" : ""}"><i>I</i></button>
            ${["left", "center", "right"].map(a => `<button type="button" data-k="align" data-v="${a}" class="${s.align === a ? "on" : ""}" title="${T(a === "left" ? "Left" : a === "right" ? "Right" : "Center")}">${a === "left" ? "⫷" : a === "right" ? "⫸" : "≡"}</button>`).join("")}</div>`;
        if (ss.length === 1) {
          const i = ss[0];
          h += `<div class="dg-row dg-geo">${[["x", "X"], ["y", "Y"], ["w", T("Width")], ["h", T("Height")]].map(([k, l]) => `<div><label>${l}</label><input type="number" data-geo="${k}" value="${i[k]}"></div>`).join("")}</div>`;
        }
      }
      if (es.length) {
        const s = es[0].st;
        h += `<h4>${es.length > 1 ? T("{n} connectors", { n: es.length }) : T("Connector")}</h4>
          <div class="dg-tg dg-kind">${[["straight", "╱", T("Straight")], ["elbow", "┗", T("Elbow")], ["curve", "∿", T("Curved")]].map(([v, ic, l]) => `<button type="button" data-k="kind" data-v="${v}" class="${s.kind === v ? "on" : ""}" title="${l}">${ic} ${l}</button>`).join("")}</div>
          <label>${T("Line")}</label>${sw(LINES.filter(c => c !== "none"), "stroke", s.stroke)}
          <div class="dg-row"><div><label>${T("Line width")}</label>${selBox("sw", WIDTH.slice(1), s.sw)}</div><div><label>${T("Line style")}</label>${selBox("dash", DASH, s.dash)}</div></div>
          <div class="dg-row"><div><label>${T("Start")}</label>${selBox("start", ENDS, s.start)}</div><div><label>${T("End")}</label>${selBox("end", ENDS, s.end)}</div></div>
          <div class="dg-row"><div><label>${T("Label size")}</label><input type="number" data-k="fs" min="6" max="72" value="${s.fs}"></div><div><label>${T("Label color")}</label><input type="color" data-k="color" value="${s.color}"></div></div>
          <p class="dg-tip">${T("Double-click a connector to add a label.")}</p>`;
      }
      h += `<h4>${T("Arrange")}</h4><div class="dg-tg dg-arr">
          <button type="button" data-c="front">${T("To front")}</button><button type="button" data-c="back">${T("To back")}</button>
          <button type="button" data-c="dup">${T("Duplicate")}</button><button type="button" data-c="del" class="dg-del">${T("Delete")}</button></div>`;
      if (ss.length > 1) h += `<div class="dg-tg dg-align">${[["left", "⇤", T("Align left")], ["center", "↔", T("Align center")], ["right", "⇥", T("Align right")], ["top", "⤒", T("Align top")],
        ["middle", "↕", T("Align middle")], ["bottom", "⤓", T("Align bottom")], ["hdist", "⋯", T("Distribute horizontally")], ["vdist", "⋮", T("Distribute vertically")]]
        .map(([v, ic, l]) => `<button type="button" data-al="${v}" title="${l}">${ic}</button>`).join("")}</div>`;
      h += `<label class="check dg-onlyw"><input type="checkbox" class="dg-onlysel"> ${T("Export only the selection")}</label>`;
    }
    props.innerHTML = h;
    props.querySelectorAll("[data-k]").forEach(el => {
      const key = el.dataset.k;
      const val = () => { let v = el.dataset.v ?? el.value; if (key === "sw" || key === "fs") v = Math.max(0, +v || 0); if (v === "true") v = true; if (v === "false") v = false; return v; };
      if (el.tagName === "BUTTON") el.addEventListener("click", () => setProp(key, val(), true));
      else {
        el.addEventListener("input", () => setProp(key, val(), false));
        el.addEventListener("change", () => setProp(key, val(), true));
      }
    });
    props.querySelectorAll("[data-geo]").forEach(el => el.addEventListener("change", () => {
      const i = byId([...sel][0]); rec(); const k = el.dataset.geo; i[k] = Math.max(k === "w" || k === "h" ? 10 : -1e6, +el.value || 0); changed();
    }));
    props.querySelectorAll("[data-g]").forEach(el => el.addEventListener("change", () => {
      if (el.dataset.g === "grid") showGrid = el.checked; if (el.dataset.g === "snap") snap = el.checked; if (el.dataset.g === "transparent") transparent = el.checked;
      localStorage.setItem("lw-diagram-opts", JSON.stringify({ showGrid, snap, transparent })); render();
    }));
    props.querySelectorAll("[data-c]").forEach(b => b.addEventListener("click", () => ({ front: () => order(true), back: () => order(false), dup: () => { copy(); paste(); }, del }[b.dataset.c])()));
    props.querySelectorAll("[data-al]").forEach(b => b.addEventListener("click", () => align(b.dataset.al)));
  }
  let propLive = null;
  function setProp(key, v, commit) {
    const list = [...sel].map(byId).filter(Boolean);
    if (!propLive) propLive = snapshot();
    for (const i of list) {
      if (isEdge(i) && !(key in DEF_EDGE)) continue;
      if (!isEdge(i) && !(key in DEF_ST)) continue;
      i.st[key] = v;
    }
    if (commit) { if (propLive !== snapshot()) { hist.push(propLive); fut = []; } propLive = null; changed(true); }
    else render();
  }

  // ---------- start ----------
  function example() {
    const S = (t, x, y, text, st = {}) => { const [w, h] = SIZE[t]; const s = { id: nid(), t, x, y, w, h, text, st: { ...DEF_ST, ...st } }; items.push(s); return s.id; };
    const E = (a, b, text = "", st = {}) => items.push({ id: nid(), type: "edge", a: { id: a }, b: { id: b }, text, st: { ...DEF_EDGE, ...st } });
    const a = S("ellipse", 60, 40, T("Start"), { fill: "#d5e8d4", stroke: "#82b366" });
    const b = S("rounded", 60, 160, T("Open a file"), { fill: "#dae8fc", stroke: "#6c8ebf" });
    const c = S("diamond", 60, 270, T("Is it a PDF?"), { fill: "#fff2cc", stroke: "#d6b656" });
    const d = S("rounded", 270, 280, T("Convert to PDF"), { fill: "#dae8fc", stroke: "#6c8ebf" });
    const f = S("ellipse", 60, 410, T("Done"), { fill: "#f8cecc", stroke: "#b85450" });
    E(a, b); E(b, c); E(c, d, T("No")); E(c, f, T("Yes")); items.push({ id: nid(), type: "edge", a: { id: d, side: "s" }, b: { id: f, side: "e" }, text: "", st: { ...DEF_EDGE } });
  }
  try {
    const o = JSON.parse(localStorage.getItem("lw-diagram-opts") || "{}");
    if ("showGrid" in o) ({ showGrid, snap, transparent } = o);
    const saved = JSON.parse(localStorage.getItem("lw-diagram") || "null");
    if (saved && Array.isArray(saved.items)) { load(saved); z = saved.z || 1; px = saved.px ?? 40; py = saved.py ?? 40; }
    else example();
  } catch (_) { example(); }
  render(); renderProps();
  if (!localStorage.getItem("lw-diagram")) setTimeout(fit, 30);
  window.addEventListener("resize", render);

  function preview(t) {
    const st = { ...DEF_ST, fill: "none", stroke: "currentColor", sw: 1.6 };
    const [w, h] = { actor: [14, 26], text: [30, 14], cylinder: [24, 28], note: [26, 26], triangle: [28, 24] }[t] || [32, 20];
    const x = (40 - w) / 2, y = (32 - h) / 2;
    const inner = t === "text" ? `<text x="20" y="21" text-anchor="middle" font-size="14" font-family="${FONT}" fill="currentColor">Aa</text>` : body(t, x, y, w, h, st);
    return `<svg viewBox="0 0 40 32" width="40" height="32" aria-hidden="true">${inner}</svg>`;
  }
})();
