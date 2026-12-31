// The app itself, and only that. Nothing under /api is ever read or stored here.
const files = self.__FILES__;
const cacheName = "nook-" + self.__VERSION__;
const fonts = "nook-fonts";

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(cacheName)
      .then((c) =>
        c.addAll(files.map((f) => new Request(f, { cache: "no-cache" }))),
      ),
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((all) =>
        Promise.all(
          all
            .filter(
              (k) => k.startsWith("nook-") && k !== cacheName && k !== fonts,
            )
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("message", (e) => {
  if (e.data === "activate") self.skipWaiting();
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  if (url.pathname.startsWith("/fonts/")) return e.respondWith(font(e.request));
  // Whatever was asked for, a page is the app.
  if (e.request.mode === "navigate")
    return e.respondWith(
      caches
        .match("/index.html", { cacheName })
        .then((r) => r || fetch(e.request)),
    );
  if (files.includes(url.pathname))
    e.respondWith(
      caches
        .match(url.pathname, { cacheName })
        .then((r) => r || fetch(e.request)),
    );
});
async function font(request) {
  const cache = await caches.open(fonts);
  const saved = await cache.match(request);
  if (saved) return saved;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}
