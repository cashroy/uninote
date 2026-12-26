// Runs before the first paint. The real setting is in the database; this is a copy of it.
(function () {
  try {
    var theme = localStorage.getItem('uninote.theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch {
    // Storage is blocked. The device's own setting applies.
  }
  if (window.uninote) document.documentElement.dataset.desktop = window.uninote.platform;
})();
