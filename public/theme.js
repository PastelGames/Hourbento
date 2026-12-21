// Runs before the app draws, so the page never flashes the wrong theme.
// (A file rather than inline: the app's security policy blocks inline scripts.)
(function () {
  var pref = "system";
  try { pref = localStorage.getItem("planner:theme") || "system"; } catch (e) {}
  var dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
