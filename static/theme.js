(() => {
  const root = document.documentElement;
  const btn = document.getElementById("theme-toggle");
  const T = window.T || (s => s);
  const label = () => btn.setAttribute("aria-label", T(root.dataset.theme === "dark" ? "Switch to light mode" : "Switch to dark mode"));
  label();
  btn.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("theme", root.dataset.theme); } catch (_) {}
    label();
  });
  // EN / DE switch: remember the choice for a year, then reload in that language.
  document.querySelectorAll(".lang-switch [data-lang]").forEach(b => b.addEventListener("click", () => {
    if (b.classList.contains("active")) return;
    document.cookie = `lang=${b.dataset.lang}; path=/; max-age=31536000; SameSite=Lax`;
    location.reload();
  }));
})();
