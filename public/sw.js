const APP_CACHE = "derbynames-pwa-v2";
const LINEUP_CACHE = "derbynames-lineup-v4";
const LINEUP_CACHES = [LINEUP_CACHE, "derbynames-lineup-v3", "derbynames-lineup-v2"];
const STATIC = ["/", "/manifest.webmanifest", "/favicon.ico", "/pwa-icon-192.png", "/pwa-icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((cache) => cache.addAll(STATIC)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.delete("derbynames-pwa-v1").then(() => self.clients.claim()));
});

async function offlineResponse(request, pathname) {
  try {
    return await fetch(request);
  } catch {
    for (const cacheName of pathname === "/lineup" ? LINEUP_CACHES : [APP_CACHE]) {
      const cached = await caches.match(pathname, { cacheName });
      if (cached) return cached;
    }
    return new Response("Cette page n’est pas disponible hors ligne.", {
      status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function cachedLineupAsset(request) {
  // Vinxi generates a fresh manifest URL for each development HTML render.
  const key = (address) => address.replace(/(\/_build\/@manifest\/client\/)\d+(?=\/assets\?)/, "$1timestamp");
  const stable = key(request.url);
  for (const cacheName of LINEUP_CACHES) {
    const cached = await caches.match(request, { cacheName, ignoreVary: true });
    if (cached) return cached;
    if (stable !== request.url && await caches.has(cacheName)) {
      const cache = await caches.open(cacheName);
      const equivalent = (await cache.keys()).find((entry) => key(entry.url) === stable);
      if (equivalent) {
        const cachedManifest = await cache.match(equivalent, { ignoreVary: true });
        if (cachedManifest) return cachedManifest;
      }
    }
  }
  return Response.error();
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    if (url.pathname === "/" || url.pathname === "/lineup") {
      event.respondWith(offlineResponse(request, url.pathname));
    }
    return;
  }
  if (/^\/(?:_build|assets|@|src|node_modules|_server)\b/.test(url.pathname)) {
    // Serve live assets whenever available. This also keeps development hot reload working.
    event.respondWith(fetch(request).catch(() => cachedLineupAsset(request)));
  } else if (STATIC.includes(url.pathname)) {
    event.respondWith(caches.open(APP_CACHE).then((cache) => cache.match(request)).then((cached) => cached ?? fetch(request)));
  }
});
