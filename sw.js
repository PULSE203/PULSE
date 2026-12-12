const CACHE = "pulse-cache-v5";

const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./auth.js",
  "./supabase.js",
  "./manifest.webmanifest",
  "./icons/pulse.svg",
  "./icons/pulse-180.png",
  "./icons/pulse-192.png",
  "./icons/pulse-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE).then(async cache => {
      await cache.addAll(
        ASSETS.map(url => new Request(url, {
          cache: "reload"
        }))
      );

      await self.skipWaiting();
    })
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();

      await Promise.all(
        keys
          .filter(key =>
            key.startsWith("pulse-cache-") && key !== CACHE
          )
          .map(key => caches.delete(key))
      );

      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);

  if (event.request.method !== "GET") return;
  if (url.origin !== self.location.origin) return;
  // Toujours récupérer la version depuis Internet
if (url.pathname.endsWith("/version.json")) {
  event.respondWith(
    fetch(event.request, { cache: "no-store" })
  );
  return;
}

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);

      try {
        const response = await fetch(event.request, {
          cache: "no-store"
        });

        if (response.ok) {
          await cache.put(
            event.request,
            response.clone()
          ).catch(() => {});
        }

        return response;

      } catch {
        return await cache.match(event.request)
          || Response.error();
      }
    })()
  );
});