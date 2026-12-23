/* Service Worker XPlay Orbia v10 — network-first shell, 12 Slots Premium + Widgets 3D */
const CACHE_NAME = 'orbia-v10';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/css/orbia.css',
  '/js/sound.js',
  '/js/fx-webgl.js',
  '/js/welcome-slot.js',
  '/js/circular-carousel.js',
  '/js/wheel-3d.js',
  '/js/popups.js',
  '/js/app.js',
  '/manifest.json',
  '/icons/favicon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Bypass API, slot games, tiles, and large hero portraits
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/slots/') ||
    url.pathname.startsWith('/play/') ||
    url.pathname.startsWith('/tiles/') ||
    url.pathname.startsWith('/img/')
  ) {
    return;
  }

  // Static icons: cache-first
  if (url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then((cached) =>
        cached || fetch(req).then((resp) => {
          if (resp.ok) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone));
          }
          return resp;
        })
      )
    );
    return;
  }

  // HTML, JS, CSS, manifest: network-first with cache fallback
  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp.ok) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone));
        }
        return resp;
      })
      .catch(() => caches.match(req).then((c) => c || caches.match('/index.html')))
  );
});
