// The app itself, and only that. Nothing under /api is ever read or stored here.
const release = self.__WEB_VERSION__;
const files = self.__FILES__;
const cacheName = "nook-" + self.__VERSION__;
const fonts = "nook-fonts";
const slices = self.__FONTS__;

self.addEventListener("install", (e) => {
  e.waitUntil(
    Promise.all([
      caches
        .open(cacheName)
        .then((c) => Promise.all(files.map((f) => add(c, f)))),
      // The page fetched this one before there was a worker to keep it. The
      // Chinese slices are many, and come later.
      font(new Request("/fonts/Excalifont.woff2")),
    ]),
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
      .then(async () => {
        const cache = await caches.open(fonts);
        for (const r of await cache.keys())
          if (!slices.includes(new URL(r.url).pathname)) await cache.delete(r);
      })
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("message", (e) => {
  if (e.data === "version") e.ports[0]?.postMessage(release);
  if (e.data === "activate") self.skipWaiting();
  if (e.data === "fonts") e.waitUntil(allFonts());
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
/** A file named after its content never changes: use any copy there is. */
async function add(cache, file) {
  const fixed = file.startsWith("/assets/");
  const had = fixed && (await caches.match(file));
  const res =
    had || (await fetch(file, { cache: fixed ? "default" : "no-cache" }));
  if (!res.ok) throw new Error(file);
  await cache.put(file, res);
}
/** The rest of the handwriting, one slice at a time, for when it is offline. */
async function allFonts() {
  try {
    for (const f of slices) await font(new Request(f));
  } catch {
    // Offline again. The next visit carries on.
  }
}
async function font(request) {
  const cache = await caches.open(fonts);
  const saved = await cache.match(request);
  if (saved) return saved;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}
