import { useSyncExternalStore } from "react";
import { version as webVersion } from "../package.json";
export { webVersion };

type Status = {
  state: "idle" | "checking" | "current" | "ready" | "error" | "applying";
  version?: string;
};
let status: Status = { state: "idle" };
let registration: Promise<ServiceWorkerRegistration> | undefined;
let target: ServiceWorker | undefined;
let timer: number | undefined;
const subs = new Set<() => void>();
function show(state: Status["state"], version?: string) {
  clearTimeout(timer);
  status = { state, version };
  if (state === "checking" || state === "applying")
    timer = window.setTimeout(() => show("error"), 30000);
  else if (state === "current")
    timer = window.setTimeout(() => show("idle"), 5000);
  subs.forEach((f) => f());
}
function subscribe(f: () => void) {
  subs.add(f);
  return () => subs.delete(f);
}
export const useUpdateStatus = () =>
  useSyncExternalStore(subscribe, () => status);
export const useUpdate = () =>
  useSyncExternalStore(subscribe, () => status.state === "ready");

// Ask the installed worker itself, so the label still matches a cached
// update if the server changes again or the phone goes offline.
function offer(worker: ServiceWorker) {
  if (
    status.state === "applying" ||
    (target === worker && status.state === "ready")
  )
    return;
  target = worker;
  show("ready");
  const { port1, port2 } = new MessageChannel();
  const timeout = window.setTimeout(() => port1.close(), 3000);
  port1.onmessage = ({ data }) => {
    clearTimeout(timeout);
    port1.close();
    if (
      target === worker &&
      status.state === "ready" &&
      typeof data === "string" &&
      /^\d+\.\d+\.\d+$/.test(data) &&
      data !== webVersion
    )
      show("ready", data);
  };
  worker.postMessage("version", [port2]);
}

async function connect() {
  const sw = navigator.serviceWorker;
  const reg = await sw.register("/sw.js", { updateViaCache: "none" });
  const discover = () => {
    if (reg.waiting && sw.controller) offer(reg.waiting);
  };
  const watch = () => {
    const worker = reg.installing;
    worker?.addEventListener("statechange", () => {
      discover();
      if (status.state !== "checking" || reg.installing) return;
      if (worker.state === "redundant") show("error");
      if (worker.state === "activated") show("current");
    });
  };
  reg.addEventListener("updatefound", watch);
  watch();
  discover();
  // Another tab can activate the new worker. Keep this page intact until
  // its user also chooses to reload. Ignore the very first installation.
  let controlled = !!sw.controller;
  sw.addEventListener("controllerchange", () => {
    if (status.state === "applying") return location.reload();
    if (controlled && sw.controller) offer(sw.controller);
    controlled = !!sw.controller;
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && status.state !== "checking")
      reg.update().catch(() => {});
  });
  return reg;
}
function ensureRegistration() {
  return (registration ??= connect().catch((e) => {
    registration = undefined;
    throw e;
  }));
}

export async function checkForUpdate() {
  if (status.state === "checking" || status.state === "applying") return;
  show("checking");
  const request = status;
  try {
    const reg = await ensureRegistration();
    if (status !== request) return;
    if (reg.waiting && navigator.serviceWorker.controller)
      return offer(reg.waiting);
    if (navigator.onLine === false) return show("error");
    if (!reg.installing) await reg.update();
    if (status !== request) return;
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    else if (!reg.installing) show("current");
  } catch {
    if (status === request) show("error");
  }
}

export function applyUpdate() {
  if (status.state !== "ready" || !target) return;
  if (target === navigator.serviceWorker.controller) return location.reload();
  if (target.state === "redundant") return checkForUpdate();
  show("applying");
  target.postMessage("activate");
}

/** keep: this device holds on to things between visits. */
export async function register(keep: boolean) {
  if (!("serviceWorker" in navigator)) return;
  await ensureRegistration();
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
}
