// שומר את קבצי האפליקציה כדי שתיפתח מהר וגם בלי קליטה
const CACHE = 'noymap-v8';
const SHELL = ['./', 'index.html', 'app.js', 'config.js', 'leaflet.js', 'leaflet.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'layers/buildings.geojson', 'layers/roads.geojson', 'layers/building-labels.geojson', 'layers/plan-trees.geojson', 'layers/planned.geojson'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // מפה ונתונים: ישירות מהרשת
  // קודם רשת (כדי לקבל עדכונים), ואם אין קליטה: מהעותק השמור
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
