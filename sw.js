/*
 * Service worker: lets the app open offline once it has been visited.
 * It caches only the app's own files. Personal data is never in these caches; it lives in IndexedDB.
 * When you change any file in public/, raise VERSION so installed copies pick up the new files.
 */
var VERSION = 'v3';
var CACHE = 'money-planner-' + VERSION;
var FILES = [
  './', 'css/app.css', 'js/ledger.js', 'js/backup.js', 'js/store.js', 'js/app.js',
  'img/bg-waves.svg', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(FILES.map(function (f) { return new Request(new URL(f, self.registration.scope), { cache: 'reload' }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('money-planner-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Pages: try the network first so updates arrive, fall back to the saved copy when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(new URL('./', self.registration.scope), copy); });
        return res;
      }).catch(function () { return caches.match(new URL('./', self.registration.scope)); })
    );
    return;
  }

  // Files: show the saved copy straight away and refresh it in the background.
  event.respondWith(
    caches.match(req).then(function (hit) {
      var refresh = fetch(req).then(function (res) {
        if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
        return res;
      }).catch(function () { return hit; });
      return hit || refresh;
    })
  );
});
