// Runs before first paint. Unprefixed URLs are Portuguese; visitors with another
// supported language are sent to the matching prefix once, unless they chose otherwise.
(function () {
  try {
    if (/^\/(en|es)(\/|$)/.test(location.pathname)) return;
    if (/bot|crawl|spider|slurp|preview|facebookexternalhit|linkedin/i.test(navigator.userAgent))
      return;
    var prefixes = { 'pt-BR': '', 'en-US': '/en', 'es-ES': '/es' };
    var chosen = localStorage.getItem('locale');
    if (!(chosen in prefixes)) {
      chosen = 'pt-BR';
      var preferred = navigator.languages || [navigator.language];
      for (var i = 0; i < preferred.length; i++) {
        var base = preferred[i].toLowerCase().split('-')[0];
        if (base === 'pt') break;
        if (base === 'en' || base === 'es') {
          chosen = base === 'en' ? 'en-US' : 'es-ES';
          break;
        }
      }
    }
    if (prefixes[chosen]) {
      var path = location.pathname === '/' ? '' : location.pathname;
      location.replace(prefixes[chosen] + path + location.search + location.hash);
    }
  } catch (_) {
    /* storage blocked: keep the current page */
  }
})();
