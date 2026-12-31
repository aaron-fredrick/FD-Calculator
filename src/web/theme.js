// Runs before the page is drawn, so the chosen theme never flashes. Load it as a plain script in <head>.
(() => {
  "use strict";
  const KEY = "fd-cal:theme:v1", CHOICES = ["system", "light", "dark"];
  const systemLight = window.matchMedia("(prefers-color-scheme: light)");
  const root = document.documentElement;
  const read = () => {
    try { const saved = localStorage.getItem(KEY); return CHOICES.includes(saved) ? saved : "system"; }
    catch { return "system"; }
  };
  let choice = read();

  const apply = () => {
    root.dataset.theme = choice === "system" ? (systemLight.matches ? "light" : "dark") : choice;
    const background = getComputedStyle(root).getPropertyValue("--fd-color-bg").trim();
    if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", background);
    const control = document.getElementById("theme-choice");
    if (control) control.value = choice;
  };

  apply();
  systemLight.addEventListener("change", apply);
  window.addEventListener("storage", event => {
    if (event.key === KEY || event.key === null) { choice = read(); apply(); }
  });
  document.addEventListener("DOMContentLoaded", () => {
    apply();
    document.getElementById("theme-choice")?.addEventListener("change", event => {
      choice = event.target.value;
      try {
        if (choice === "system") localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, choice);
      } catch { /* the choice still applies to this visit */ }
      apply();
    });
  });
})();
