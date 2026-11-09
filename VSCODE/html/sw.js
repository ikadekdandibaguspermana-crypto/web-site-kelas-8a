// Cache only public static assets. Firestore, Netlify Functions, and user data
// always go to the network and are never stored by this service worker.

const STATIC_CACHE = 'aventra-static-v1';
const STATIC_FILE = /\.(?:css|js|png|jpe?g|webp|svg|ico|woff2?)$/i;

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('aventra-static-') && key !== STATIC_CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.includes('/.netlify/functions/') || !STATIC_FILE.test(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(STATIC_CACHE);
    const cached = await cache.match(request);
    const isCode = /\.(?:css|js)$/i.test(url.pathname);
    const update = fetch(request, isCode ? { cache: 'no-cache' } : undefined).then(response => {
      if (response.ok && response.type === 'basic') cache.put(request, response.clone());
      return response;
    }).catch(() => null);
    // Online code should refresh before it runs after a deploy; images can be
    // served immediately from cache while an updated copy is fetched.
    if (isCode) return await update || cached || Response.error();
    return cached || await update || Response.error();
  })());
});
