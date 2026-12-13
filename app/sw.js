// Service worker: app-shell. Eigen bestanden netwerk-eerst (altijd de nieuwste versie), cache als je offline bent.
// Supabase en de CDN gaan altijd direct naar het netwerk; teamdata wordt (nog) niet offline bewaard (open punt 16).
const CACHE = 'odc-shell-v36';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'names.js', 'config.js', 'html.js', 'stats.js', 'pages.js', 'toep.js', 'darts.js', 'doncarlo.js', 'basis.js', 'fx.js', 'manifest.webmanifest',
  'icons/wapen.png', 'icons/doncarlo.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    // no-cache: altijd even bij de server navragen (GitHub Pages laat browsers bestanden anders 10 minuten bewaren)
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res.redirected && e.request.mode === 'navigate') return Response.redirect(res.url); // anders weigert de browser de pagina
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./')))
  );
});
