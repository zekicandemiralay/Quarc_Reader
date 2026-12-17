// Apply the saved theme before the first paint (no white flash in dark mode). Same logic as applyTheme() in
// src/store/settingsStore.js. This is a file of its own, not an inline script in index.html, because the page's
// Content-Security-Policy allows scripts from the app's own origin only (see CSP in vite.config.js: an EPUB's scripts must not run).
try {
  var s = JSON.parse(localStorage.getItem('quarc_reader_settings') || '{}');
  var t = s.theme || 'system';
  var d = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  var r = document.documentElement;
  if (d) r.classList.add('dark');
  r.style.colorScheme = d ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').setAttribute('content', d ? '#171717' : '#fafafa');
  r.lang = localStorage.getItem('language') || 'en';
} catch (e) {
  /* the app starts anyway */
}
