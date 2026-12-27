// Bump the version on every release: phones keep the old files until this changes.
const CACHE = 'glam-book-v27';
importScripts(`alerts.js?${CACHE}`); // the version keeps an old copy from being reused
const FILES = ['./', 'style.css', 'app.js', 'logic.js', 'notes.js', 'assistant.js', 'calendar.js', 'theme.js', 'alerts.js', 'manifest.webmanifest', 'leaflet/leaflet.js', 'leaflet/leaflet.css', 'fonts/AlloVariable.woff2', 'fonts/Allo-Oblique.woff2', 'icon-180.png', 'icon-512.png'];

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

// --- notifications: the push is only a wake-up call, the words come from this phone's storage ---
const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
async function takeDue() {
  const db = await done(indexedDB.open('glam-book'));
  try {
    const t = db.transaction(['notes', 'jobs', 'clients', 'kit', 'meta'], 'readwrite');
    const [notes, jobs, clients, kit, last] = await Promise.all([
      ...['notes', 'jobs', 'clients', 'kit'].map(s => done(t.objectStore(s).getAll())), done(t.objectStore('meta').get('shown'))]);
    const shown = last?.keys ?? [], due = dueAlerts({ notes, jobs, clients, kit }, shown);
    await done(t.objectStore('meta').put({ id: 'shown', keys: [...shown, ...due.map(a => a.key)].slice(-200) }));
    // The red number on the app icon: reminders due and jobs past their time, until he answers. The same 30 seconds of slack as dueAlerts.
    const soon = Date.now() + 30000;
    return { due, waiting: notes.filter(n => n.at && +new Date(n.at) <= soon).length + jobs.filter(j => isLate(j, soon)).length };
  } finally {
    db.close();
  }
}

self.addEventListener('push', e => e.waitUntil((async () => {
  let due = [], waiting;
  try { ({ due, waiting } = await takeDue()); } catch { /* the fallback below still shows */ }
  // iPhone cuts off an app that gets a push and shows nothing, so there is always one.
  if (!due.length) due = [{ key: 'none', title: 'Glam Book', body: 'Open the app to see your reminders.' }];
  await Promise.all(due.map(a => self.registration.showNotification(a.title, { body: a.body, tag: a.key, icon: 'icon-180.png' })));
  if (waiting !== undefined) await self.navigator.setAppBadge?.(waiting).catch(() => {});
})()));

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(open => (open[0] ? open[0].focus() : clients.openWindow('./'))));
});
