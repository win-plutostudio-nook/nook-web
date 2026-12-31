import { useSyncExternalStore } from "react";
let waiting: ServiceWorker | null = null;
const subs = new Set<() => void>();
function found(w: ServiceWorker | null) {
  waiting = w;
  subs.forEach((f) => f());
}
export const useUpdate = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => !!waiting,
  );
export function applyUpdate() {
  navigator.serviceWorker.addEventListener(
    "controllerchange",
    () => location.reload(),
    { once: true },
  );
  waiting?.postMessage("activate");
}
/** keep: this device holds on to things between visits. */
export async function register(keep: boolean) {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.register("/sw.js", {
    updateViaCache: "none",
  });
  // Only a page that already runs an older version has something to update.
  const check = () =>
    reg.waiting && navigator.serviceWorker.controller && found(reg.waiting);
  check();
  reg.addEventListener("updatefound", () =>
    reg.installing?.addEventListener("statechange", check),
  );
  // Once Chinese handwriting is in use, keep all of it for offline.
  const saving = (navigator as { connection?: { saveData?: boolean } })
    .connection?.saveData;
  if (keep && !saving)
    setTimeout(async () => {
      const used = [...document.fonts].some(
        (f) => /Xiaolai/.test(f.family) && f.status === "loaded",
      );
      if (used)
        (await navigator.serviceWorker.ready).active?.postMessage("fonts");
    }, 8000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reg.update().catch(() => {});
  });
}
