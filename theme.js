// light / dark switch; the choice is remembered in this browser
(() => {
  const root = document.documentElement, button = document.getElementById("theme");
  const show = () => {
    const dark = root.dataset.theme === "dark";
    button.textContent = dark ? "☀ Light" : "☾ Dark";
    button.setAttribute("aria-label", `Switch to ${dark ? "light" : "dark"} mode`);
    document.querySelector('meta[name="theme-color"]').content = dark ? "#0e0d0c" : "#f7f4ee";
  };
  button.onclick = () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("theme", root.dataset.theme); } catch {}
    show();
  };
  show();
})();
