// Light / dark theme. Loaded in <head> (not a module) so the right theme is set
// before the page paints. The choice is kept in localStorage; with no choice saved
// the page follows the device setting.
(function () {
  var KEY = 'alisto-theme';
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  var root = document.documentElement;

  function saved() {
    try {
      return localStorage.getItem(KEY);
    } catch (e) {
      return null;
    }
  }
  function apply(theme) {
    var dark = theme === 'dark' || (theme !== 'light' && media.matches);
    root.classList.toggle('dark', dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    return dark;
  }

  apply(saved());
  media.addEventListener('change', function () {
    if (!saved()) window.dispatchEvent(new CustomEvent('themechange', { detail: { dark: apply(null) } }));
  });

  window.alistoTheme = {
    isDark: function () {
      return root.classList.contains('dark');
    },
    toggle: function () {
      var next = root.classList.contains('dark') ? 'light' : 'dark';
      try {
        localStorage.setItem(KEY, next);
      } catch (e) {}
      var dark = apply(next);
      window.dispatchEvent(new CustomEvent('themechange', { detail: { dark: dark } }));
      return dark;
    },
  };
})();
