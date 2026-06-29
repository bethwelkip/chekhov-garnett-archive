(function () {
  var root = document.documentElement;
  var toggle = document.querySelector("[data-theme-toggle]");
  var storageKey = "chekhov-theme";

  function updateTheme(nextTheme) {
    var isDark = nextTheme === "dark";
    root.classList.toggle("dark", isDark);
    try {
      localStorage.setItem(storageKey, nextTheme);
    } catch (error) {}
  }

  if (toggle) {
    toggle.addEventListener("click", function () {
      updateTheme(root.classList.contains("dark") ? "light" : "dark");
    });
  }

  if (document.body.getAttribute("data-progress-page") === "true") {
    var bar = document.querySelector("[data-reading-progress] span");

    if (bar) {
      var updateProgress = function () {
        var el = document.documentElement;
        var max = el.scrollHeight - el.clientHeight;
        var ratio = max > 0 ? Math.min(el.scrollTop / max, 1) : 0;
        bar.style.width = ratio * 100 + "%";
      };

      updateProgress();
      window.addEventListener("scroll", updateProgress, { passive: true });
      window.addEventListener("resize", updateProgress);
    }
  }
})();
