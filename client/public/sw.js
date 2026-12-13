/**
 * Folio Service Worker
 * Strategy:
 *   - Static assets (JS/CSS/fonts/icons): Cache-first, fallback to network
 *   - API GET requests: Network-first, fallback to cache (stale data is fine offline)
 *   - API mutating requests (POST/PATCH/DELETE): Network-only; failures bubbled to client
 *   - Navigation (HTML): Network-first, fallback to cached shell
 */

const CACHE_NAME = "folio-v2";
const SHELL_URL = "/";

// Assets to pre-cache on install (the app shell)
const PRECACHE_URLS = [
  "/",
  "/manifest.json",
];

// ── Install ──────────────────────────────────────────────────────────────────
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Pre-cache shell — failures are non-fatal
      return cache.addAll(PRECACHE_URLS).catch(() => {});
    })
  );
  self.skipWaiting();
});

// ── Activate ─────────────────────────────────────────────────────────────────
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// ── Fetch ────────────────────────────────────────────────────────────────────
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET and cross-origin requests (except fonts)
  const isFontRequest = url.hostname === "api.fontshare.com" || url.hostname.endsWith("fontshare.com");
  if (request.method !== "GET" && !isFontRequest) {
    // For mutating API requests — just pass through; the client handles queueing
    return;
  }

  // Live cross-device traffic (event stream, polling, mirroring, shared files):
  // always straight to the network, never cached.
  if (url.pathname.startsWith("/api/continuity/")) {
    return;
  }

  // API GET: network-first → cache fallback
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(networkFirstWithCache(request));
    return;
  }

  // Navigation requests (HTML pages): network-first → shell fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(SHELL_URL, clone));
          }
          return res;
        })
        .catch(() => caches.match(SHELL_URL))
    );
    return;
  }

  // Static assets (JS/CSS/images/fonts): cache-first → network fallback → cache store
  event.respondWith(cacheFirstWithNetwork(request));
});

// ── Strategies ───────────────────────────────────────────────────────────────

async function networkFirstWithCache(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(request);
    if (res.ok) {
      cache.put(request, res.clone());
    }
    return res;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({ error: "offline", offline: true }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
}

async function cacheFirstWithNetwork(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const res = await fetch(request);
    if (res.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, res.clone());
    }
    return res;
  } catch {
    return new Response("Offline", { status: 503 });
  }
}

// ── Notification click: bring Folio to the front ─────────────────────────────
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((c) => "focus" in c);
      if (existing) return existing.focus();
      return self.clients.openWindow("/?devices=1");
    })
  );
});

// ── Message: skip waiting ─────────────────────────────────────────────────────
self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting") {
    self.skipWaiting();
  }
});
