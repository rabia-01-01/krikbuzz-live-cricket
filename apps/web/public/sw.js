const CACHE_VERSION = "krikbuzz-shell-v1";
const SHELL_ASSETS = [
  "/",
  "/match/demo",
  "/manifest.json",
  "/favicon.ico",
  "/icon-192.png",
  "/icon-512.png"
];

function isSensitiveOrDynamicApi(url) {
  if (url.pathname.startsWith("/api/")) return true;
  if (url.pathname.startsWith("/ws")) return true;
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Never cache non-GET requests or requests carrying auth headers
  if (req.method !== "GET" || req.headers.has("authorization")) return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isSensitiveOrDynamicApi(url)) return;

  // Navigation requests: network-first, fall back to cached shell when offline
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("/")))
    );
    return;
  }

  // Static assets (icons, manifest, Next.js hashed chunks): cache-first with background refresh
  if (
    url.pathname.startsWith("/_next/static/") ||
    SHELL_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const network = fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              void caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
  }
});
