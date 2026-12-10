// Service worker Radio Perso : le site devient installable (PWA) et fonctionne hors-ligne.
const CACHE = 'syntonie-v15';
const ASSETS = [
  './', 'index.html', 'styles.css', 'app.js', 'app2.js', 'platforms.js', 'radio.js', 'player.js', 'dj.js',
  'account.js', 'firebase-config.js', 'firebase-config.example.js', 'spotify-client-id.js',
  'deezer-app-id.js', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png', 'manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // API externes (Deezer, Spotify, iTunes, ElevenLabs) : réseau direct
  // JS / HTML / manifest : network-first — une mise à jour du site est servie tout de suite,
  // le cache ne sert que hors-ligne. Le reste (CSS, icônes) : cache-first.
  const isCode = /\.(js|html|webmanifest)$/.test(url.pathname) || url.pathname === '/' || url.pathname.endsWith('/');
  if (isCode) {
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request).then((hit) => hit || caches.match('index.html')))
    );
  } else {
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match('index.html')))
    );
  }
});
