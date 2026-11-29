// Registers the service worker / install prompt. A file (not an inline script) so pages work under
// the CSP's script-src 'self'. A failure here never breaks the page.
import('/public/js/pwa.js').then((m) => m.initPwa()).catch(() => {});
