/* Service Worker do Portal - PWA (instalação na tela inicial + offline) */
const CACHE_NAME = 'portal-v1';
const ASSETS = [
  '/',
  '/index.html',
  '/css/portal.css',
  '/js/app.js',
  '/manifest.json',
  '/icons/favicon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png'
];

// Instala: coloca o shell da aplicação em cache.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

// Ativa: remove caches antigos.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Estratégia: shell da app do cache; API vai à rede com fallback ao cache.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Ignora requisições que não são HTTP(S) do mesmo origem.
  if (url.origin !== self.location.origin) return;

  // Arquivos estáticos (shell): cache-first.
  if (ASSETS.includes(url.pathname) || url.pathname === '/') {
    event.respondWith(
      caches.match(event.request).then((cached) =>
        cached || fetch(event.request).then((resp) => {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, clone));
          return resp;
        })
      )
    );
    return;
  }

  // Rotas da API (/api/*): rede-first com fallback ao cache (não cacheia por padrão).
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request))
    );
    return;
  }

  // Qualquer outra rota (SPA fallback): devolve o index.html do cache.
  event.respondWith(caches.match('/index.html'));
});
