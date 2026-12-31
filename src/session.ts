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
const ours = () => {
  if (localStorage.getItem(epochKey) !== epoch)
    throw new ApiError(0, "another device");
};
const guarded: typeof api = async (path, body, opts) => {
  ours();
  // Opened offline: nothing is sent or fetched until the server has said who
  // this is.
  if (!confirmed) {
    await confirm();
    ours();
  }
  return api(path, body, opts);
};
let confirmed = false;
let asking: Promise<void> | undefined;
function confirm() {
  return (asking ??= ask().finally(() => (asking = undefined)));
}
async function ask() {
  const before = epoch;
  const mine = run;
  let session: Session;
  try {
    session = await api<Session>("/session", undefined, { timeout: 30000 });
  } catch (e) {
    if (
      e instanceof ApiError &&
      e.status === 401 &&
      before === epoch &&
      mine === run
    )
      await out();
    throw e;
  }
  // Someone signed in or out meanwhile; that has its own answer.
  if (before !== epoch || mine !== run) throw new ApiError(0, "another device");
  await enter(session);
}
window.addEventListener("storage", (e) => {
  if (e.key !== epochKey) return;
  epoch = e.newValue;
  confirmed = false;
  locked = !!readLock();
  if (state.at === "out")
    // Someone may be halfway through pairing here; only leave for a session.
    void api<Session>("/session").then(
      (s) => enter(s),
      () => {},
    );
  else void boot();
});

// One at a time, so two answers never open the same store twice.
let turnstile: Promise<unknown> = Promise.resolve();
function inTurn(work: () => Promise<void>) {
  const next = turnstile.then(work);
  turnstile = next.catch(() => {});
  return next;
}
const enter = (session: Session, answered = true) =>
  inTurn(() => admit(session, answered));
const out = () => inTurn(leave);
async function admit(session: Session, answered: boolean) {
  confirmed = answered;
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
async function leave() {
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

/** This device's last session, for when the server cannot be asked. */
function remembered() {
  const saved = json<Session>(savedKey);
  return saved && saved.expires > Date.now() ? saved : undefined;
}
/**
 * Online, nothing stored here is shown until the server has said who this is.
 * Offline, a session that has not expired opens at once.
 */
export async function start() {
  const early = window as { nookSession?: Promise<Response> };
  const sent = early.nookSession;
  delete early.nookSession;
  const saved = !navigator.onLine && remembered();
  if (!saved) return boot(false, sent);
  const mine = run;
  await enter(saved, false).catch(() => {
    if (mine === run) return boot();
  });
}
let run = 0;
/** quiet: leave what is on screen until there is an answer. */
export async function boot(quiet = false, sent?: Promise<Response>) {
  const mine = ++run;
  if (!quiet && state.at !== "boot" && state.at !== "in") show({ at: "boot" });
  try {
    const session = await api<Session>("/session", undefined, {
      // With nothing here to fall back on, a slow answer is worth the wait.
      timeout: remembered() ? 6000 : 20000,
      sent,
    });
    if (mine === run) await enter(session);
  } catch (e) {
    if (mine !== run) return;
    if (e instanceof ApiError && e.status === 401) return out();
    if (state.at === "in") return;
    const saved = remembered();
    if (away(e) && saved) return enter(saved, false);
    show({ at: "away" });
  }
}
/** Once the first screen and its data are in, or it is clear they are not. */
export async function settled() {
  await new Promise<void>((resolve) => {
    const check = () => {
      if (state.at === "boot") return;
      subs.delete(check);
      resolve();
    };
    subs.add(check);
    check();
  });
  if (state.at === "in")
    await Promise.race([
      state.engine.sync(),
      new Promise((resolve) => setTimeout(resolve, 20000)),
    ]);
  return state.at === "in" && !state.session.temporary;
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
