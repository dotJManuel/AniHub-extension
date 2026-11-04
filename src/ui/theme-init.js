// Aplica el tema antes del primer render (script clásico, sin módulos, para evitar parpadeo).
(function () {
  try {
    var p = localStorage.getItem('theme');
    var dark = p === 'dark' || (p !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
