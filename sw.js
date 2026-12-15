// Colour Hunt service worker: keeps the app shell on the phone so it opens without a connection.
const CACHE = 'colour-hunt-v9';
const ICONS = ['arrow', 'back', 'camera', 'check-circle', 'check', 'chevron', 'clock', 'close', 'dropper', 'export', 'flip', 'gallery', 'info', 'lock', 'nav-account', 'nav-camera', 'nav-cards', 'nav-home', 'nav-library', 'next-empty', 'phone', 'photos', 'plus', 'restore', 'share', 'trash', 'tray'];
const SHELL = ['./', 'index.html', 'css/styles.css', 'js/app.js', 'js/util.js', 'js/mark.js', 'manifest.webmanifest', 'assets/brand/app-icon.svg', 'assets/icon-180.png', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/icon-512-maskable.png', ...ICONS.map((n) => `assets/icons/${n}.svg`)];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); if (r.ok || r.type === 'opaque') caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
