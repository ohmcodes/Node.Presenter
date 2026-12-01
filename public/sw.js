/* StageSync service worker (served at /sw.js with Service-Worker-Allowed: /).
 *
 * Strategy
 *   - App code (/public/js/, /public/css/): network-first, cache as offline fallback. These files are not
 *     content-hashed, so a deploy must reach clients immediately (an old module next to a new one breaks).
 *   - Other /public/ files + the manifest: stale-while-revalidate (cache, refreshed in the background).
 *   - /assets/, /vendor/, fonts: cache-first.
 *   - HTML navigations: network-first, then the cached copy, then an inline offline page.
 *   - Never cached: /api, /socket.io, /media, /metrics, /healthz, any non-GET request, range requests,
 *     cross-origin requests, and URLs with a query string (e.g. ?k= / ?pin= secret redirects).
 *
 * Bump VERSION with every release: all caches are named after it and old ones are deleted on activate.
 */
const VERSION = 'stagesync-v0.3.0';
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const OFFLINE_URL = '/__offline';

const PRECACHE = [
  '/manifest.webmanifest',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/logo.svg',
  '/assets/icons/favicon-32.png',
  '/public/css/theme.css',
];

const NEVER = [/^\/api(\/|$)/, /^\/socket\.io(\/|$)/, /^\/media(\/|$)/, /^\/metrics$/, /^\/healthz$/, /^\/sw\.js$/];

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>StageSync - offline</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#070a12;color:#e6f1ff;
font:16px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;text-align:center;padding:16px;box-sizing:border-box}
img{width:96px;height:96px;filter:drop-shadow(0 0 18px rgba(0,229,255,.35))}h1{font-size:1.4rem;margin:.8em 0 .2em}
p{opacity:.75;margin:0 0 1.2em}button{background:linear-gradient(90deg,#00e5ff,#7c4dff);border:0;color:#04121a;
font-weight:700;padding:.7em 1.4em;border-radius:10px;cursor:pointer}</style></head>
<body><main><img src="/assets/icons/logo.svg" alt=""><h1>You are offline</h1>
<p>StageSync needs a connection to the server to stay in sync.<br>It will reconnect automatically.</p>
<button onclick="location.reload()">Retry</button></main>
<script>addEventListener('online',()=>location.reload())</script></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    // add one by one so a single missing file does not abort the install
    await Promise.all(PRECACHE.map((u) => cache.add(u).catch(() => {})));
    const pages = await caches.open(PAGE_CACHE);
    await pages.put(OFFLINE_URL, new Response(OFFLINE_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([STATIC_CACHE, PAGE_CACHE]);
    for (const key of await caches.keys()) if (key.startsWith('stagesync-') && !keep.has(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING' || event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

const isFont = (url) => /\.(woff2?|ttf|otf)$/i.test(url.pathname);
const cacheable = (res) => res && res.ok && res.type === 'basic' && !res.redirected;

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (cacheable(res)) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  const refresh = fetch(request).then((res) => {
    if (cacheable(res)) cache.put(request, res.clone());
    return res;
  });
  if (hit) {
    event.waitUntil(refresh.catch(() => {}));
    return hit;
  }
  return refresh;
}

async function networkFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  try {
    const res = await fetch(request);
    if (cacheable(res)) cache.put(request, res.clone());
    return res;
  } catch {
    return (await cache.match(request)) || Response.error();
  }
}

async function networkFirstPage(request, url) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const res = await fetch(request);
    if (cacheable(res) && !url.search) cache.put(url.pathname, res.clone());
    return res;
  } catch {
    return (await cache.match(url.pathname)) || (await cache.match(OFFLINE_URL)) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.some((re) => re.test(url.pathname))) return;

  if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(networkFirstPage(request, url));
    return;
  }
  if (url.search) return; // dynamic/static-with-query: let the network handle it
  if (url.pathname.startsWith('/public/js/') || url.pathname.startsWith('/public/css/')) {
    event.respondWith(networkFirst(request));
    return;
  }
  if (url.pathname.startsWith('/public/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(staleWhileRevalidate(request, event));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/vendor/') || isFont(url)) {
    event.respondWith(cacheFirst(request));
  }
});
