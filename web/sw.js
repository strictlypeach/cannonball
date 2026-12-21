// Offline shell: the app opens with no signal; map tiles and routing still need data.
const V = 'trtx-v92';
const SHELL = ['./', 'index.html', 'style.css', 'js/00-core.js', 'js/10-map.js', 'js/20-routing.js', 'js/30-drive.js', 'js/40-reports.js', 'js/50-warnings.js', 'js/60-account.js', 'js/70-intro.js', 'js/80-extras.js', 'js/90-ui.js', 'js/25-suggest.js', 'js/95-insights.js', 'config.js', 'places.js', 'manifest.webmanifest', 'icon.svg',
  'vendor/leaflet.js', 'vendor/leaflet-rotate.js', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/leaflet.css', 'vendor/roadheat.js', 'data/hotspots.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  // network first (fresh data), cache fallback (no signal)
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request)));
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs[0]?.focus())); });
