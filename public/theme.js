// Runs before the first paint, so a saved light or dark choice never flashes the other one.
// The content policy allows no inline script, so this is a small file of its own.
try {
  const theme = localStorage.getItem('vayad.appearance');
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.dataset.theme = theme;
    for (const tag of document.querySelectorAll('meta[name="theme-color"]')) tag.content = theme === 'dark' ? '#000000' : '#f4f4f4';
  }
} catch { /* Without storage there is no saved choice. */ }
