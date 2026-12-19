// Color to Tailwind: nearest Tailwind default color (by OKLab distance) and a generated 50–950 scale.
(() => {
  const T = window.T || (s => s);
  const C = window.Color;
  const root = document.getElementById("app-root");
  const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
  const TW = {
    slate: "f8fafc f1f5f9 e2e8f0 cbd5e1 94a3b8 64748b 475569 334155 1e293b 0f172a 020617",
    gray: "f9fafb f3f4f6 e5e7eb d1d5db 9ca3af 6b7280 4b5563 374151 1f2937 111827 030712",
    zinc: "fafafa f4f4f5 e4e4e7 d4d4d8 a1a1aa 71717a 52525b 3f3f46 27272a 18181b 09090b",
    neutral: "fafafa f5f5f5 e5e5e5 d4d4d4 a3a3a3 737373 525252 404040 262626 171717 0a0a0a",
    stone: "fafaf9 f5f5f4 e7e5e4 d6d3d1 a8a29e 78716c 57534e 44403c 292524 1c1917 0c0a09",
    red: "fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d 450a0a",
    orange: "fff7ed ffedd5 fed7aa fdba74 fb923c f97316 ea580c c2410c 9a3412 7c2d12 431407",
    amber: "fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03",
    yellow: "fefce8 fef9c3 fef08a fde047 facc15 eab308 ca8a04 a16207 854d0e 713f12 422006",
    lime: "f7fee7 ecfccb d9f99d bef264 a3e635 84cc16 65a30d 4d7c0f 3f6212 365314 1a2e05",
    green: "f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d 052e16",
    emerald: "ecfdf5 d1fae5 a7f3d0 6ee7b7 34d399 10b981 059669 047857 065f46 064e3b 022c22",
    teal: "f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a 042f2e",
    cyan: "ecfeff cffafe a5f3fc 67e8f9 22d3ee 06b6d4 0891b2 0e7490 155e75 164e63 083344",
    sky: "f0f9ff e0f2fe bae6fd 7dd3fc 38bdf8 0ea5e9 0284c7 0369a1 075985 0c4a6e 082f49",
    blue: "eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a 172554",
    indigo: "eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b",
    violet: "f5f3ff ede9fe ddd6fe c4b5fd a78bfa 8b5cf6 7c3aed 6d28d9 5b21b6 4c1d95 2e1065",
    purple: "faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87 3b0764",
    fuchsia: "fdf4ff fae8ff f5d0fe f0abfc e879f9 d946ef c026d3 a21caf 86198f 701a75 4a044e",
    pink: "fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724",
    rose: "fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337 4c0519",
  };
  const ALL = [];
  for (const [n, s] of Object.entries(TW)) s.split(" ").forEach((h, i) => { const rgb = C.parse(h); ALL.push({ n, step: STEPS[i], hex: "#" + h, rgb, ok: C.rgbToOklch(rgb) }); });
  const lab = o => [o.l, o.c * Math.cos(o.h * Math.PI / 180), o.c * Math.sin(o.h * Math.PI / 180)];
  const dist = (a, b) => { const x = lab(a), y = lab(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) * 100; };
  root.innerHTML = `
    <div class="tx-grid">
      <div class="card-panel">
        <div class="dn-row"><input type="color" class="tw-pick" value="#9bc139"><input type="text" class="fn-big tw-in" value="#9bc139" spellcheck="false"></div>
        <p class="hint-line">${T("HEX, RGB, HSL or a CSS color name.")}</p>
        <h3>${T("Closest Tailwind colors")}</h3><div class="tw-near"></div>
      </div>
      <div class="card-panel">
        <h3>${T("Your own scale")}</h3>
        <div class="opt"><label>${T("Name")}</label><input type="text" class="tw-name" value="brand"></div>
        <div class="tw-scale"></div>
        <div class="ik-chips"><button type="button" class="tab-btn active" data-v="3">tailwind.config.js</button><button type="button" class="tab-btn" data-v="4">Tailwind v4 @theme</button></div>
        <pre class="code-out tw-code"></pre><button type="button" class="btn small ghost tw-copy">${T("Copy")}</button>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  let ver = "3", scale = [];
  function makeScale(rgb) {
    const ok = C.rgbToOklch(rgb);
    // Use the nearest chromatic family as a template for lightness and chroma per step.
    const fam = ok.c < .03 ? ALL.filter(x => x.n === "neutral") : (() => { const best = ALL.filter(x => x.ok.c > .03).sort((a, b) => dist(a.ok, ok) - dist(b.ok, ok))[0]; return ALL.filter(x => x.n === best.n); })();
    let anchor = 0; fam.forEach((f, i) => { if (Math.abs(f.ok.l - ok.l) < Math.abs(fam[anchor].ok.l - ok.l)) anchor = i; });
    return fam.map((f, i) => {
      if (i === anchor) return { step: f.step, hex: C.toHex(rgb), you: true };
      const dl = ok.l - fam[anchor].ok.l, w = i < anchor ? f.ok.l + dl * (1 - f.ok.l) / (1 - fam[anchor].ok.l || 1) : f.ok.l + dl * f.ok.l / (fam[anchor].ok.l || 1);
      const cr = fam[anchor].ok.c > .005 ? ok.c * f.ok.c / fam[anchor].ok.c : ok.c;
      return { step: f.step, hex: C.toHex(C.oklchToRgb(Math.min(.99, Math.max(.1, w)), cr, ok.h + (f.ok.h - fam[anchor].ok.h) * (ok.c > .03 ? .5 : 0))) };
    });
  }
  function code() {
    const n = ($(".tw-name").value.trim() || "brand").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    return ver === "3" ? `// tailwind.config.js\nmodule.exports = {\n  theme: {\n    extend: {\n      colors: {\n        ${n}: {\n${scale.map(s => `          ${s.step}: "${s.hex}",`).join("\n")}\n        },\n      },\n    },\n  },\n};`
      : `@theme {\n${scale.map(s => `  --color-${n}-${s.step}: ${s.hex};`).join("\n")}\n}`;
  }
  function run() {
    const rgb = C.parse($(".tw-in").value); $(".tw-in").classList.toggle("bad", !rgb); if (!rgb) return;
    $(".tw-pick").value = C.toHex(rgb);
    const ok = C.rgbToOklch(rgb), near = ALL.map(x => ({ ...x, d: dist(x.ok, ok) })).sort((a, b) => a.d - b.d).slice(0, 5);
    $(".tw-near").innerHTML = near.map((x, i) => `<div class="tw-row${i ? "" : " best"}"><span class="tw-sw" style="background:${x.hex}"></span><span class="tw-sw" style="background:${C.toHex(rgb)}"></span>
      <code>${x.n}-${x.step}</code><small>${x.hex}</small><small class="tw-d">${x.d < 1 ? T("exact") : x.d < 3 ? T("very close") : x.d < 7 ? T("close") : T("rough")} · ΔE ${x.d.toFixed(1)}</small>
      <span class="md-sp"></span><button type="button" class="btn small ghost" data-c="bg-${x.n}-${x.step}">bg-</button><button type="button" class="btn small ghost" data-c="text-${x.n}-${x.step}">text-</button></div>`).join("");
    root.querySelectorAll("[data-c]").forEach(b => b.addEventListener("click", () => C.copy(b.dataset.c)));
    scale = makeScale(rgb);
    $(".tw-scale").innerHTML = scale.map(s => `<button type="button" class="tw-step${s.you ? " you" : ""}" style="background:${s.hex};color:${C.textOn(C.parse(s.hex))}" data-hex="${s.hex}"><b>${s.step}</b><small>${s.hex}</small></button>`).join("");
    root.querySelectorAll(".tw-step").forEach(b => b.addEventListener("click", () => C.copy(b.dataset.hex)));
    $(".tw-code").textContent = code();
  }
  $(".tw-in").addEventListener("input", run);
  $(".tw-pick").addEventListener("input", () => { $(".tw-in").value = $(".tw-pick").value; run(); });
  $(".tw-name").addEventListener("input", () => $(".tw-code").textContent = code());
  root.querySelectorAll("[data-v]").forEach(b => b.addEventListener("click", () => { ver = b.dataset.v; root.querySelectorAll("[data-v]").forEach(x => x.classList.toggle("active", x === b)); $(".tw-code").textContent = code(); }));
  $(".tw-copy").addEventListener("click", () => C.copy(code()));
  run();
})();
