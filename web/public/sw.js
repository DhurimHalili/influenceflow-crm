// Quick returns (owner, Dec 7 2026: "going back to the CRM on the phone … make it quick"). The app's files have
// their content hash in the name (assets/x-Ab12.js) and never change, so after the first visit they come from this
// cache instead of a network round trip each. Nothing else is touched: the page itself, version.json (updates),
// Supabase and every API call go straight to the network as before — no data is ever cached here.
const CACHE = 'if-assets-v1';
const BASE = new URL(self.registration.scope).pathname;
const KEEP = 400; // ≈ three builds of files; the oldest go first

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('if-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const appFile = url.origin === self.location.origin && url.pathname.startsWith(`${BASE}assets/`);
  const font = url.origin === 'https://fonts.gstatic.com';
  if (!appFile && !font) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) event.waitUntil(cache.put(req, res.clone()).then(() => trim(cache)).catch(() => {}));
    return res;
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - KEEP))) await cache.delete(key);
}
