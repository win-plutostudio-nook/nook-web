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
export async function register() {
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
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reg.update().catch(() => {});
  });
}
