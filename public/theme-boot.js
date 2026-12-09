(function () {
  try {
    var saved = window.localStorage.getItem("papirust.theme");
    var theme = saved === "obsidian" || saved === "papyrus" ? saved : "papyrus";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.backgroundColor =
      theme === "obsidian" ? "#161513" : "#faf6ee";
  } catch (_) {}
})();
