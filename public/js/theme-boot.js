// Applies the saved UI theme before first paint (classic script in <head>, so no flash). A file rather
// than an inline script so the page works under the CSP's script-src 'self'.
try { var t = JSON.parse(localStorage.getItem('ss_ui_theme')) || {}; if (t.mode === 'light') document.documentElement.dataset.theme = 'light'; if (t.accent) document.documentElement.style.setProperty('--accent', t.accent); } catch (e) { /* private mode */ }
