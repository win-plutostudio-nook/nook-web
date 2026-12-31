import { useSyncExternalStore } from "react";
import { api, ApiError, away, onSignedOut, type Session } from "./api";
import { dropDisk, memoryDisk, openDisk } from "./disk";
import { Engine } from "./engine";
import { clearLock, readLock } from "./lock";

export type State =
  | { at: "boot" }
  | { at: "away" }
  /** left: edits of an earlier pairing that never reached the server. */
  | { at: "out"; left: number }
  | { at: "in"; session: Session; engine: Engine };

const savedKey = "nook:session";
const storesKey = "nook:stores";
let state: State = { at: "boot" };
let locked = !!readLock();
let revision = 0;
const subs = new Set<() => void>();
function tell() {
  revision++;
  subs.forEach((f) => f());
}
function show(next: State) {
  state = next;
  tell();
}
export function useSession() {
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => revision,
  );
  return { state, locked };
}
export function lock() {
  if (!readLock() || locked) return;
  locked = true;
  tell();
}
export function unlock() {
  locked = false;
  tell();
}

// An invitation is good for one use; keep it out of the address bar, history
// and anything that records them.
let invite = /^#invite=([\w-]{16,200})$/.exec(location.hash)?.[1];
if (location.hash.startsWith("#invite="))
  history.replaceState(null, "", location.pathname);
export const hasInvite = () => !!invite;
export function takeInvite() {
  const value = invite;
  invite = undefined;
  return value;
}

const json = <T>(key: string): T | undefined => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? undefined;
  } catch {
    return;
  }
};
const stores = () => json<string[]>(storesKey) ?? [];
const setStores = (names: string[]) =>
  localStorage.setItem(storesKey, JSON.stringify([...new Set(names)]));
const nameOf = (s: Session) => `nook:${s.workspace}:${s.id}`;

async function pendingIn(name: string) {
  const disk = await openDisk(name);
  try {
    return (await disk.load()).pending;
  } finally {
    disk.close();
  }
}
/** Forget every cached workspace that holds nothing unsent. */
async function sweep() {
  let left = 0;
  for (const name of stores()) {
    // A store that cannot be read may still hold work: leave it alone.
    const n = await pendingIn(name).then(
      (rows) => rows.length,
      () => 1,
    );
    left += n;
    if (n) continue;
    await dropDisk(name);
    setStores(stores().filter((x) => x !== name));
  }
  return left;
}
export async function discardLeft() {
  for (const name of stores()) await dropDisk(name);
  localStorage.removeItem(storesKey);
  show({ at: "out", left: 0 });
}

// Tabs share one cookie. When it changes hands, a tab still working for the
// previous device must not send or store anything under the new one.
const epochKey = "nook:epoch";
let epoch = localStorage.getItem(epochKey);
function turn() {
  epoch = crypto.randomUUID();
  localStorage.setItem(epochKey, epoch);
}
const guarded: typeof api = (path, body, opts) => {
  if (localStorage.getItem(epochKey) !== epoch)
    return Promise.reject(new ApiError(0, "another device"));
  return api(path, body, opts);
};
window.addEventListener("storage", (e) => {
  if (e.key !== epochKey) return;
  epoch = e.newValue;
  locked = !!readLock();
  if (state.at === "out")
    // Someone may be halfway through pairing here; only leave for a session.
    void api<Session>("/session").then(enter, () => {});
  else void boot();
});

async function enter(session: Session) {
  if (state.at === "in") {
    if (state.session.id === session.id) return refresh(session);
    await state.engine.stop();
  }
  let engine: Engine;
  if (session.temporary) {
    localStorage.removeItem(savedKey);
    engine = new Engine(session, memoryDisk(), guarded);
    await engine.start();
    await sweep().catch(() => {});
  } else {
    const name = nameOf(session);
    engine = new Engine(session, await openDisk(name), guarded, name);
    await engine.start();
    localStorage.setItem(savedKey, JSON.stringify(session));
    const others = stores().filter(
      (x) => x !== name && x.startsWith(`nook:${session.workspace}:`),
    );
    setStores([...stores(), name]);
    if (session.role !== "read")
      for (const old of others) {
        const disk = await openDisk(old);
        await engine.adopt((await disk.load()).pending, disk.file);
        await disk.destroy();
        setStores(stores().filter((x) => x !== old));
      }
    void navigator.storage?.persist?.().catch(() => {});
  }
  show({ at: "in", session, engine });
  void engine.sync();
}
/** Role and options can change while the app is open. */
function refresh(session: Session) {
  if (state.at !== "in") return;
  state.engine.session = session;
  if (!session.temporary)
    localStorage.setItem(savedKey, JSON.stringify(session));
  if (JSON.stringify(state.session) !== JSON.stringify(session))
    show({ ...state, session });
}
async function out() {
  if (state.at === "out") return;
  const engine = state.at === "in" ? state.engine : undefined;
  if (engine) turn();
  show({ at: "boot" });
  await engine?.stop();
  localStorage.removeItem(savedKey);
  clearLock();
  locked = false;
  const left = await sweep().catch(() => 0);
  show({ at: "out", left });
}
onSignedOut(() => void out());

export async function boot() {
  if (state.at !== "boot" && state.at !== "in") show({ at: "boot" });
  try {
    await enter(await api<Session>("/session", undefined, { timeout: 6000 }));
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return out();
    if (state.at === "in") return;
    const saved = json<Session>(savedKey);
    if (away(e) && saved && saved.expires > Date.now()) return enter(saved);
    show({ at: "away" });
  }
}
/** Signed in by pairing or passkey: whoever did that may also unlock. */
export async function admitted() {
  turn();
  clearLock();
  locked = false;
  await boot();
}
export async function signOut() {
  if (state.at !== "in") return;
  const { engine } = state;
  await api("/logout", {});
  await engine.destroy();
  setStores(stores().filter((x) => x !== nameOf(engine.session)));
  await out();
}
let checked = Date.now();
export function recheck() {
  if (state.at !== "in" || Date.now() - checked < 60000) return;
  checked = Date.now();
  void boot();
}
