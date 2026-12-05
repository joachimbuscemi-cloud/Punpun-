// punpun service worker: app shell offline, data always fresh when online, images cached.
const SHELL = 'punpun-shell-v1';
const IMG = 'punpun-img-v1';
const DATA = 'punpun-data-v1';
const SHELL_FILES = ['./', 'index.html', 'style.css', 'app.js', 'vendor/preact-htm.js', 'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => ![SHELL, IMG, DATA].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Data: network first, cache fallback (offline).
  if (url.pathname.includes('/data/')) {
    e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(DATA).then(c => c.put(e.request.url.split('?')[0], copy)); return r; })
      .catch(() => caches.match(e.request.url.split('?')[0])));
    return;
  }
  // Images (other sites): cache first.
  if (e.request.destination === 'image') {
    e.respondWith(caches.open(IMG).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }))));
    return;
  }
  // App shell: network first so updates show up, cache when offline.
  if (url.origin === location.origin) {
    e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
  }
});
