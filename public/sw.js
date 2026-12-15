// Countersign service worker
// Keeps a copy of the app so it opens instantly, even while the Render server is asleep.
// The page itself then shows the "waking up" screen until the server answers.
const VERSION = 'cs-v15';
const SHELL = ['/', '/shapes.json', '/sounds.json', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];
const NAV_TIMEOUT = 3500; // ms to wait for the live page before showing the saved copy

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const isOurs = res => res && res.ok && res.headers.get('X-Countersign') === '1';

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Fonts: keep a copy so the wake-up screen looks right offline.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      const res = await fetch(req); if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  if (url.pathname === '/events' || url.pathname === '/api' || url.pathname === '/health' || url.pathname.startsWith('/inbox')) return; // always live

  // Pages: try the live server briefly, fall back to the saved copy.
  if (req.mode === 'navigate') {
    // The game itself is saved as '/'; other pages (like /soundbank.html) under their own address.
    const key = (url.pathname === '/' || url.pathname === '/index.html') ? '/' : url.pathname;
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const live = fetch(req).then(res => { if (isOurs(res)) cache.put(key, res.clone()); return res; });
      const timeout = new Promise(r => setTimeout(() => r(null), NAV_TIMEOUT));
      try {
        const res = await Promise.race([live, timeout]);
        if (isOurs(res)) return res;
      } catch (err) {}
      return (await cache.match(key)) || live;
    })());
    return;
  }

  // Lists that change (sounds, shapes): live first, saved copy only when offline.
  if (url.pathname.endsWith('.json')) {
    e.respondWith(caches.open(VERSION).then(async c => {
      try { const res = await fetch(req, { cache: 'no-store' }); if (isOurs(res)) c.put(req, res.clone()); return res; }
      catch (err) { return (await c.match(req)) || Response.error(); }
    }));
    return;
  }

  // Everything else (icons, manifest, sound files): saved copy first, refresh in the background.
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(req);
    const fresh = fetch(req).then(res => { if (isOurs(res)) c.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || fresh;
  }));
});
