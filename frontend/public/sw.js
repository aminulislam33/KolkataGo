const CACHE_NAME = 'kolkata-go-v3';
const APP_SHELL = [
  '/',
  '/planner',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/logo.webp',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

/** Saves a good answer under the address without its query, which only defeats caching. */
function save(url, res) {
  if (res.status !== 200 || res.type !== 'basic' || res.redirected) return;
  const copy = res.clone();
  caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy)).catch(() => {});
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache API, SSE event streams, or cross-origin live data (Photon, OSM tiles, Render API).
  if (url.pathname.startsWith('/api') || url.origin !== self.location.origin) {
    return;
  }

  // Network-first for pages, and for the .txt data Next.js loads when moving between them, so
  // users get fresh deployments right away.
  if (request.mode === 'navigate' || url.pathname.endsWith('.txt')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          save(url, res);
          return res;
        })
        .catch(async (error) => {
          const cached = await caches.match(url.pathname);
          if (cached) return cached;
          // A page that was never opened is missing offline; the home page always works.
          if (request.mode === 'navigate' && url.pathname !== '/') return Response.redirect('/');
          throw error;
        })
    );
    return;
  }

  // Stale-while-revalidate for same-origin static assets (JS, CSS, images, icons).
  event.respondWith(
    caches.match(url.pathname).then((cached) => {
      const networkFetch = fetch(request).then((res) => {
        save(url, res);
        return res;
      });
      if (!cached) return networkFetch;
      networkFetch.catch(() => {});
      return cached;
    })
  );
});
