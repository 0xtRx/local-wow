// Shared color helpers for the Color Tools (no dependencies).
window.Color = (() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const hex2 = n => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");

  function parse(input) {
    if (!input) return null;
    let s = String(input).trim().toLowerCase();
    let m;
    if ((m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/))) {
      let h = m[1];
      if (h.length === 3) h = h.split("").map(c => c + c).join("");
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
    }
    if ((m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/))) return { r: +m[1], g: +m[2], b: +m[3] };
    if ((m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/))) return hslToRgb(+m[1], +m[2] / 100, +m[3] / 100);
    if ((m = s.match(/^([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)$/))) return { r: +m[1], g: +m[2], b: +m[3] };
    return null;
  }
  const toHex = ({ r, g, b }) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

  function rgbToHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return { h, s, l };
  }
  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
  }
  function rgbToHsv({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const h = d === 0 ? 0 : max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    return { h: (h + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
  }
  function rgbToCmyk({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const k = 1 - Math.max(r, g, b);
    if (k === 1) return { c: 0, m: 0, y: 0, k: 1 };
    return { c: (1 - r - k) / (1 - k), m: (1 - g - k) / (1 - k), y: (1 - b - k) / (1 - k), k };
  }

  // OKLab / OKLCH: perceptual space, used for nicer palettes and shade scales.
  const lin = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const delin = c => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  function rgbToOklch({ r, g, b }) {
    r = lin(r); g = lin(g); b = lin(b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return { l: L, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 };
  }
  function oklchToRgbRaw(L, C, H) {
    const a = C * Math.cos(H * Math.PI / 180), b = C * Math.sin(H * Math.PI / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  }
  // Reduce chroma until the color fits in sRGB (keeps hue and lightness).
  function oklchToRgb(L, C, H) {
    L = clamp(L);
    let c = C;
    for (let i = 0; i < 30; i++) {
      const v = oklchToRgbRaw(L, c, H);
      if (v.every(x => x >= -0.0005 && x <= 1.0005)) return { r: delin(clamp(v[0])), g: delin(clamp(v[1])), b: delin(clamp(v[2])) };
      c *= 0.92;
    }
    const v = oklchToRgbRaw(L, 0, H);
    return { r: delin(clamp(v[0])), g: delin(clamp(v[1])), b: delin(clamp(v[2])) };
  }

  const luminance = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  function contrast(a, b) {
    const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  }
  const textOn = rgb => (contrast(rgb, { r: 255, g: 255, b: 255 }) >= contrast(rgb, { r: 0, g: 0, b: 0 }) ? "#ffffff" : "#111111");

  function formats(rgb) {
    const r = Math.round(rgb.r), g = Math.round(rgb.g), b = Math.round(rgb.b);
    const hsl = rgbToHsl(rgb), hsv = rgbToHsv(rgb), cmyk = rgbToCmyk(rgb), ok = rgbToOklch(rgb);
    const p = v => Math.round(v * 100);
    return {
      HEX: toHex(rgb).toUpperCase(),
      RGB: `rgb(${r}, ${g}, ${b})`,
      HSL: `hsl(${Math.round(hsl.h)}, ${p(hsl.s)}%, ${p(hsl.l)}%)`,
      HSV: `hsv(${Math.round(hsv.h)}, ${p(hsv.s)}%, ${p(hsv.v)}%)`,
      CMYK: `cmyk(${p(cmyk.c)}%, ${p(cmyk.m)}%, ${p(cmyk.y)}%, ${p(cmyk.k)}%)`,
      OKLCH: `oklch(${(ok.l * 100).toFixed(1)}% ${ok.c.toFixed(3)} ${ok.h.toFixed(1)})`,
    };
  }

  // Lightness scale like design systems use (50 … 950).
  const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
  const STEP_L = [0.97, 0.93, 0.87, 0.79, 0.7, 0.62, 0.53, 0.45, 0.37, 0.29, 0.21];
  function shades(rgb) {
    const ok = rgbToOklch(rgb);
    return STEPS.map((step, i) => {
      const L = STEP_L[i];
      const edge = Math.min(L, 1 - L) / 0.5; // less chroma near white/black
      return { step, hex: toHex(oklchToRgb(L, ok.c * Math.min(1, 0.35 + edge), ok.h)) };
    });
  }

  async function copy(text, el) {
    try { await navigator.clipboard.writeText(text); }
    catch (_) {
      const ta = Object.assign(document.createElement("textarea"), { value: text });
      document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    toast((window.T || (s => s))("Copied {x}", { x: text.length > 40 ? "" : text }).trim());
    if (el) { el.classList.add("copied"); setTimeout(() => el.classList.remove("copied"), 700); }
  }
  let toastEl;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "toast"; document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove("show"), 1400);
  }
  function download(name, data, type = "text/plain") {
    const url = data instanceof Blob ? URL.createObjectURL(data) : URL.createObjectURL(new Blob([data], { type }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  // Load an image file into a small canvas for sampling.
  function loadImage(file, maxSide = 1200) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d", { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        resolve(c);
      };
      img.onerror = () => reject(new Error((window.T || (s => s))("Could not read that image.")));
      img.src = URL.createObjectURL(file);
    });
  }
  return { parse, toHex, rgbToHsl, hslToRgb, rgbToHsv, rgbToCmyk, rgbToOklch, oklchToRgb, luminance, contrast, textOn,
    formats, shades, STEPS, copy, toast, download, loadImage, clamp };
})();
