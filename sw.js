/**
 * Ayah's Dry Clean and Laundry Shop — Service Worker (sw.js)
 * Enables complete offline capability, asset caching, and PWA installation.
 */

const CACHE_NAME = 'ayah-laundry-closed-v1';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './code.gs',
  './assets/favicon.svg',
  './assets/logo-placeholder.svg',
  './css/variables.css',
  './css/base.css',
  './css/layout.css',
  './css/components.css',
  './css/form.css',
  './css/table.css',
  './css/bir.css',
  './css/receipt.css',
  './css/responsive.css',
  './js/app.js',
  './js/auth.js',
  './js/config.js',
  './js/db.js',
  './js/state.js',
  './js/sync.js',
  './js/ui/header.js',
  './js/ui/form.js',
  './js/ui/table.js',
  './js/ui/bir.js',
  './js/ui/settings.js',
  './js/ui/toast.js',
  './js/ui/modal.js',
  './js/ui/receipt.js',
  './js/utils/codes.js',
  './js/utils/currency.js',
  './js/utils/dates.js',
  './js/utils/export.js',
  './js/utils/sanitize.js',
  './js/utils/validation.js'
];

// Install: pre-cache static application shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
      .catch((err) => console.warn('[SW] Precache failed:', err))
  );
});

// Activate: clean up outdated caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch: Stale-While-Revalidate for app assets; Network-Only for Google Sheets API
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // 1. Bypass cache for Google Apps Script Web App calls and non-GET requests
  if (req.method !== 'GET' || url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com')) {
    return;
  }

  // 2. Navigation requests: serve cached index.html if offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const cached = await caches.match('./index.html');
        return cached || new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
      })
    );
    return;
  }

  // 3. Network-First with Cache Fallback for local assets and fonts
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      try {
        const networkResponse = await fetch(req);
        if (networkResponse && networkResponse.status === 200) {
          cache.put(req, networkResponse.clone());
        }
        return networkResponse;
      } catch (err) {
        const cachedResponse = await cache.match(req);
        return cachedResponse || new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
      }
    })
  );
});
