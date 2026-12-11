/* Basecamp service worker — offline app shell so the trip loads with no signal. */
const CACHE = "basecamp-v28";
const ASSETS = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    // cache:"reload" skips the browser HTTP cache, so a fresh install never stores a stale index.html.
    caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Only manage our own app shell. Weather / Wikipedia / Firebase are cross-origin
  // and go straight to the network (they simply degrade when offline).
  if (url.origin !== location.origin) return;

  const isHTML = req.mode === "navigate" || (req.headers.get("accept") || "").indexOf("text/html") >= 0;
  if (isHTML) {
    // Network-first so updates land when online; fall back to the cached shell offline.
    // On a slow connection, give the network 3 seconds — then show the cached copy
    // (if there is one) while the network keeps going and refreshes the cache for next time.
    const cachedShell = () => caches.match("./index.html").then((r) => r || caches.match("./"));
    const network = fetch(req);
    // Refresh the cached shell only from a good answer (never cache an error page).
    // Registered first and kept alive with waitUntil so it finishes even after a cached answer.
    e.waitUntil(network.then((res) => {
      if (!(res.ok && res.type === "basic")) return;
      const copy = res.clone();
      return caches.open(CACHE).then((c) => c.put("./index.html", copy));
    }).catch(() => {}));
    const timeout = new Promise((resolve) => {
      setTimeout(() => cachedShell().then((r) => { if (r) resolve(r); }), 3000);
    });
    e.respondWith(
      Promise.race([network, timeout]).catch(() => cachedShell().then((r) => r || network))
    );
    return;
  }

  // Other same-origin assets (icons, manifest): cache-first, then network.
  e.respondWith(
    caches.match(req).then((cached) =>
      cached ||
      fetch(req).then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
    )
  );
});
