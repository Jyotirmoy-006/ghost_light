// Ghost Light — service worker (R97). Network-first: the live site always wins, so a new
// deploy is picked up on the next load; the cache is only a fallback for offline play in
// mouse mode. Never touches /api/room, /health or WebSocket traffic, and never caches camera
// data (none is ever requested over the network).

const CACHE = 'ghost-light-v2';
// The host page and its full ES-module graph (modules load before this worker takes
// control, so they must be precached for an offline boot). Keep in sync with host.js
// imports; the e2e offline check fails if one is missing.
const PRECACHE = [
  '/', '/index.html', '/styles.css', '/manifest.webmanifest',
  '/host.js', '/audio.js', '/effects.js', '/hints.js', '/lantern.js', '/room.js', '/screens.js',
  '/souls-render.js', '/transport.js', '/trial.js', '/aim-smoother.js', '/reticle.js',
  '/shared/aim-interp.js', '/shared/charms.js', '/shared/contrast.js', '/shared/difficulty.js',
  '/shared/flash-limit.js', '/shared/hit-test.js', '/shared/lag-comp.js', '/shared/oil.js', '/shared/plaque.js',
  '/shared/progress.js', '/shared/protocol.js', '/shared/quality.js', '/shared/rng.js', '/shared/run.js',
  '/shared/seal-visibility.js', '/shared/seals.js', '/shared/souls.js', '/shared/ui-layout.js',
  '/api/marker-codes.js',   // offline fallback only (matched ignoring the query); mouse mode draws no seals
  '/textures/wallpaper.jpg', '/textures/panel.jpg', '/textures/floor.jpg',
  '/fonts/im-fell-english-latin-400-normal.woff2', '/icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function cacheable(req) {
  if (req.method !== 'GET') return false;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return false;
  // /api/room is per session (never cached); /api/marker-codes.js is static per dictionary
  // and is needed to boot, so it may be cached for offline mouse play
  if ((u.pathname.startsWith('/api/') && u.pathname !== '/api/marker-codes.js') || u.pathname === '/health' || u.pathname === '/ws') return false;
  return true;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (!cacheable(req)) return;                     // default network handling
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
