// Bump the version on every release: phones keep the old files until this changes.
const CACHE = 'glam-book-v6';
const FILES = ['./', 'style.css', 'app.js', 'logic.js', 'manifest.webmanifest', 'leaflet/leaflet.js', 'leaflet/leaflet.css', 'fonts/AlloVariable.woff2', 'fonts/Allo-Oblique.woff2', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('glam-book-') && k !== CACHE).map(k => caches.delete(k))))));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(e.request, { ignoreSearch: true }))
    .then(hit => hit ?? fetch(e.request)));
});
