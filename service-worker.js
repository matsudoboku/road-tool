
//キャッシュ名を変更して、アクティベーション時に古いキャッシュが破棄されるようにします。
const CACHE_NAME = 'road-tool-cache-v19';
const urlsToCache = [
  './',
  'index.html',
  'style.css?v=ip8',
  'ip-stations.js?v=ip8',
  'main.js?v=ip8',
  'plan.js?v=ip8',
  'navigation.js?v=ip8',
  'split.js?v=ip8',
  'manifest.json',
  'icon-192.png',
  'icon-512.png'
];

self.addEventListener('install', event => {
  // Activate the new service worker as soon as it's finished installing
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(urlsToCache))
  );
});

// Remove old caches when CACHE_NAME changes
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames
          .filter(name => name !== CACHE_NAME)
          .map(name => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  // メインページではネットワーク優先戦略を採用し、更新が反映されるようにする
  if (event.request.mode === 'navigate' || event.request.url.endsWith('index.html')) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Fallback to cache-first for other requests
  event.respondWith(
    caches.match(event.request).then(response => {
      return response || fetch(event.request);
    })
  );
});
