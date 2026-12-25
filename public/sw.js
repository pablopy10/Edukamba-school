/* Edukamba PWA service worker — offline shell + OneSignal web push (mesmo scope `/`). */
/* O listener `message` tem de existir na avaliação inicial do worker. */
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");

const CACHE_VERSION = "edukamba-pwa-v3";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;
const API_CACHE = `${CACHE_VERSION}-api`;

const PRECACHE_URLS = ["/", "/offline", "/manifest.webmanifest", "/pwa/icon-192.png", "/pwa/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("edukamba-pwa-") && !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isAssetRequest(url) {
  return (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/pwa/") ||
    url.pathname.startsWith("/fonts/") ||
    /\.(?:js|css|woff2?|ttf|otf|png|jpg|jpeg|gif|svg|webp|ico)$/i.test(url.pathname)
  );
}

function isNavigationRequest(request) {
  return request.mode === "navigate" || (request.method === "GET" && request.headers.get("accept")?.includes("text/html"));
}

function isSafeSupabaseGet(url, request) {
  if (request.method !== "GET") return false;
  if (!url.hostname.endsWith("supabase.co")) return false;
  if (url.pathname.includes("/auth/v1")) return false;
  if (url.pathname.includes("/storage/v1/object") && request.method !== "GET") return false;
  return url.pathname.includes("/rest/v1/");
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    void fetch(request)
      .then((res) => {
        if (res && res.ok) void cache.put(request, res.clone());
      })
      .catch(() => undefined);
    return cached;
  }
  const res = await fetch(request);
  if (res && res.ok) void cache.put(request, res.clone());
  return res;
}

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok) void cache.put(request, res.clone());
    return res;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (fallbackUrl) {
      const offline = await caches.match(fallbackUrl);
      if (offline) return offline;
    }
    throw new Error("offline");
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Só same-origin + GET REST Supabase seguros
  if (url.origin === self.location.origin) {
    if (isNavigationRequest(request)) {
      event.respondWith(
        (async () => {
          try {
            return await networkFirst(request, SHELL_CACHE);
          } catch {
            // Redireciona para a rota React /offline (URL correcta no browser)
            if (url.pathname !== "/offline") {
              return Response.redirect(new URL("/offline", self.location.origin), 302);
            }
            const offline = await caches.match("/offline");
            return (
              offline ||
              new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })
            );
          }
        })(),
      );
      return;
    }
    if (isAssetRequest(url) || url.pathname === "/manifest.webmanifest") {
      event.respondWith(cacheFirst(request, ASSET_CACHE));
      return;
    }
  }

  if (isSafeSupabaseGet(url, request)) {
    event.respondWith(
      networkFirst(request, API_CACHE).catch(
        () => new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "Content-Type": "application/json" } }),
      ),
    );
  }
});
