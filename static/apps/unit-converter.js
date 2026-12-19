// Unit Converter: length, area, volume, weight, temperature, speed, time, data, energy, pressure, power, fuel.
(() => {
  const T = window.T || (s => s);
  const K = window.ImgKit;
  const root = document.getElementById("app-root");
  const lang = document.documentElement.lang || "en";
  // factor to the base unit of each kind
  const U = {
    length: { m: 1, km: 1e3, cm: 0.01, mm: 1e-3, µm: 1e-6, nm: 1e-9, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254, nmi: 1852 },
    area: { "m²": 1, "km²": 1e6, "cm²": 1e-4, "mm²": 1e-6, ha: 1e4, a: 100, ac: 4046.8564224, "mi²": 2589988.110336, "ft²": 0.09290304, "in²": 0.00064516, "yd²": 0.83612736 },
    volume: { l: 1, ml: 1e-3, cl: 0.01, dl: 0.1, "m³": 1000, "cm³": 1e-3, "gal (US)": 3.785411784, "gal (UK)": 4.54609, "qt (US)": 0.946352946, "pt (US)": 0.473176473, "cup (US)": 0.2365882365, "fl oz (US)": 0.0295735295625, tbsp: 0.01478676478125, tsp: 0.00492892159375, "ft³": 28.316846592, "in³": 0.016387064 },
    weight: { kg: 1, g: 1e-3, mg: 1e-6, t: 1000, lb: 0.45359237, oz: 0.028349523125, st: 6.35029318, ct: 2e-4, "ton (US)": 907.18474 },
    temperature: { "°C": 0, "°F": 0, K: 0 },
    speed: { "km/h": 1 / 3.6, "m/s": 1, mph: 0.44704, kn: 0.514444444, "ft/s": 0.3048, Mach: 343 },
    time: { s: 1, ms: 1e-3, µs: 1e-6, min: 60, h: 3600, d: 86400, wk: 604800, mo: 2629746, yr: 31556952 },
    data: { B: 1, kB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, PB: 1e15, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4, bit: 0.125, Mbit: 125000, Gbit: 1.25e8 },
    energy: { J: 1, kJ: 1e3, cal: 4.184, kcal: 4184, Wh: 3600, kWh: 3.6e6, BTU: 1055.05585262, eV: 1.602176634e-19 },
    pressure: { Pa: 1, hPa: 100, kPa: 1e3, bar: 1e5, mbar: 100, psi: 6894.757293168, atm: 101325, mmHg: 133.322387415 },
    power: { W: 1, kW: 1e3, MW: 1e6, PS: 735.49875, hp: 745.69987158227 },
    fuel: { "l/100 km": 0, "km/l": 0, "mpg (US)": 0, "mpg (UK)": 0 },
  };
  const NAMES = { length: T("Length"), area: T("Area"), volume: T("Volume"), weight: T("Weight"), temperature: T("Temperature"), speed: T("Speed"), time: T("Time"), data: T("Data size"), energy: T("Energy"), pressure: T("Pressure"), power: T("Power"), fuel: T("Fuel use") };
  const DEF = { length: ["km", "mi"], area: ["m²", "ft²"], volume: ["l", "gal (US)"], weight: ["kg", "lb"], temperature: ["°C", "°F"], speed: ["km/h", "mph"], time: ["h", "min"], data: ["GB", "GiB"], energy: ["kcal", "kJ"], pressure: ["bar", "psi"], power: ["kW", "PS"], fuel: ["l/100 km", "mpg (US)"] };
  root.innerHTML = `
    <div class="ik-chips uc-kinds">${Object.keys(U).map(k => `<button type="button" class="tab-btn" data-k="${k}">${NAMES[k]}</button>`).join("")}</div>
    <div class="card-panel uc-main">
      <div class="uc-side"><input type="text" inputmode="decimal" class="fn-big uc-a"><select class="uc-ua"></select></div>
      <button type="button" class="btn ghost uc-swap" aria-label="${T("Swap")}">⇄</button>
      <div class="uc-side"><input type="text" inputmode="decimal" class="fn-big uc-b"><select class="uc-ub"></select></div>
    </div>
    <div class="card-panel"><h3 class="uc-allh"></h3><div class="uc-all"></div></div>`;
  const $ = s => root.querySelector(s);
  let kind = "length";
  const num = s => { s = String(s).trim().replace(/\s/g, ""); if (/,/.test(s) && (lang === "de" || !/\./.test(s))) s = s.replace(/\./g, "").replace(",", "."); else s = s.replace(/,/g, ""); return s === "" ? NaN : Number(s); };
  const show = v => !Number.isFinite(v) ? "–" : Math.abs(v) >= 1e15 || (Math.abs(v) < 1e-6 && v !== 0) ? v.toExponential(6).replace(/\.?0+e/, "e") : new Intl.NumberFormat(lang, { maximumSignificantDigits: 10 }).format(v);
  function toBase(v, u) {
    if (kind === "temperature") return u === "°C" ? v : u === "°F" ? (v - 32) * 5 / 9 : v - 273.15;
    if (kind === "fuel") return u === "l/100 km" ? v : u === "km/l" ? 100 / v : u === "mpg (US)" ? 235.214583 / v : 282.480936 / v;
    return v * U[kind][u];
  }
  function fromBase(v, u) {
    if (kind === "temperature") return u === "°C" ? v : u === "°F" ? v * 9 / 5 + 32 : v + 273.15;
    if (kind === "fuel") return u === "l/100 km" ? v : u === "km/l" ? 100 / v : u === "mpg (US)" ? 235.214583 / v : 282.480936 / v;
    return v / U[kind][u];
  }
  function setKind(k) {
    kind = k;
    root.querySelectorAll(".uc-kinds .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.k === k));
    const opts = Object.keys(U[k]).map(u => `<option>${K.esc(u)}</option>`).join("");
    $(".uc-ua").innerHTML = $(".uc-ub").innerHTML = opts;
    [$(".uc-ua").value, $(".uc-ub").value] = DEF[k];
    $(".uc-a").value = k === "temperature" ? "20" : "1";
    calc("a");
  }
  function calc(from) {
    const [src, dst, us, ud] = from === "a" ? [".uc-a", ".uc-b", ".uc-ua", ".uc-ub"] : [".uc-b", ".uc-a", ".uc-ub", ".uc-ua"];
    const v = num($(src).value);
    const base = toBase(v, $(us).value);
    $(dst).value = Number.isFinite(v) ? show(fromBase(base, $(ud).value)) : "";
    const av = num($(".uc-a").value), ab = toBase(av, $(".uc-ua").value);
    $(".uc-allh").textContent = Number.isFinite(av) ? `${show(av)} ${$(".uc-ua").value} =` : "";
    $(".uc-all").innerHTML = Number.isFinite(av) ? Object.keys(U[kind]).filter(u => u !== $(".uc-ua").value)
      .map(u => `<button type="button" class="uc-chip" data-u="${K.esc(u)}"><b>${show(fromBase(ab, u))}</b> ${K.esc(u)}</button>`).join("") : "";
    root.querySelectorAll(".uc-chip").forEach(b => b.addEventListener("click", () => { $(".uc-ub").value = b.dataset.u; calc("a"); }));
  }
  root.querySelectorAll(".uc-kinds .tab-btn").forEach(b => b.addEventListener("click", () => setKind(b.dataset.k)));
  $(".uc-a").addEventListener("input", () => calc("a")); $(".uc-b").addEventListener("input", () => calc("b"));
  $(".uc-ua").addEventListener("change", () => calc("a")); $(".uc-ub").addEventListener("change", () => calc("a"));
  $(".uc-swap").addEventListener("click", () => { const a = $(".uc-ua").value; $(".uc-ua").value = $(".uc-ub").value; $(".uc-ub").value = a; $(".uc-a").value = $(".uc-b").value; calc("a"); });
  setKind("length");
})();
