// PWA helper: service worker registration, install prompt, screen wake lock.
//
// Usage from any screen:
//   <script type="module">import('/public/js/pwa.js').then((m) => m.initPwa())</script>
//
// Install button: put any element with [data-pwa-install] in the page (hidden by default is fine).
// initPwa() un-hides it when the browser fires `beforeinstallprompt` and wires the click.
// Without such an element nothing is shown; listen for the `stagesync:installable` window event instead.
// On /:token/live the screen is kept awake (Wake Lock API, or the Capacitor KeepAwake plugin in the Android app).

let deferredPrompt = null;
let wakeLock = null;
let started = false;

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;

export const canInstall = () => !!deferredPrompt;

/** Show the browser install dialog. Resolves to 'accepted' | 'dismissed' | 'unavailable'. */
export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable';
  const ev = deferredPrompt;
  deferredPrompt = null;
  ev.prompt();
  const { outcome } = await ev.userChoice;
  updateButtons();
  return outcome;
}

function installButtons() {
  return [...document.querySelectorAll('[data-pwa-install]')];
}

function updateButtons() {
  for (const btn of installButtons()) {
    btn.hidden = !deferredPrompt;
    if (!btn.dataset.pwaBound) {
      btn.dataset.pwaBound = '1';
      btn.addEventListener('click', (e) => { e.preventDefault(); promptInstall(); });
    }
  }
}

/** Keep the screen on (projector / TV output). Safe to call repeatedly. */
export async function requestWakeLock() {
  const keepAwake = globalThis.Capacitor?.Plugins?.KeepAwake;
  if (keepAwake) {
    try { await keepAwake.keepAwake(); return true; } catch { /* fall through */ }
  }
  if (!('wakeLock' in navigator)) return false;
  try {
    if (wakeLock && !wakeLock.released) return true;
    wakeLock = await navigator.wakeLock.request('screen');
    return true;
  } catch {
    return false; // e.g. page hidden or permission policy
  }
}

export async function releaseWakeLock() {
  try { await globalThis.Capacitor?.Plugins?.KeepAwake?.allowSleep(); } catch { /* ignore */ }
  try { await wakeLock?.release(); } catch { /* ignore */ }
  wakeLock = null;
}

/**
 * Register the service worker and wire the install prompt.
 * @param {{ sw?: boolean, keepAwake?: boolean, onUpdate?: (reg: ServiceWorkerRegistration) => void }} [opts]
 *   keepAwake defaults to true on /:token/live.
 */
export function initPwa(opts = {}) {
  if (started) return;
  started = true;
  const { sw = true, onUpdate } = opts;
  const keepAwake = opts.keepAwake ?? /\/live\/?$/.test(location.pathname);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    updateButtons();
    window.dispatchEvent(new CustomEvent('stagesync:installable'));
  });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; updateButtons(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', updateButtons, { once: true });
  else updateButtons();

  // Service workers need a secure context (https or localhost).
  if (sw && 'serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) onUpdate?.(reg);
        });
      });
    }).catch((err) => console.warn('[pwa] service worker registration failed', err));
  }

  if (keepAwake) {
    requestWakeLock();
    // the browser drops the lock when the tab is hidden; take it again when visible
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') requestWakeLock(); });
  }
}
