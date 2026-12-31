// Hides Nook on a shared or unattended screen. It guards the view, not the
// database: the operating system's own lock protects the disk.
const key = "nook:lock";
type Lock = {
  salt: string;
  hash: string;
  minutes: number;
  misses?: number;
  until?: number;
};
const hex = (b: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(b as ArrayBuffer), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
async function derive(pin: string, salt: string) {
  const raw = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: new TextEncoder().encode(salt),
        iterations: 310000,
      },
      raw,
      256,
    ),
  );
}
export function readLock(): Lock | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v?.hash && v.salt ? v : undefined;
  } catch {
    return;
  }
}
const save = (v: Lock) => localStorage.setItem(key, JSON.stringify(v));
export async function setLock(pin: string, minutes: number) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  save({ salt, hash: await derive(pin, salt), minutes });
}
export function setMinutes(minutes: number) {
  const v = readLock();
  if (v) save({ ...v, minutes });
}
export const clearLock = () => localStorage.removeItem(key);
/** True when it opens; otherwise the time until which to wait. */
export async function tryPin(pin: string): Promise<true | number> {
  const v = readLock();
  if (!v) return true;
  if (v.until && v.until > Date.now()) return v.until;
  if ((await derive(pin, v.salt)) === v.hash) {
    save({ ...v, misses: undefined, until: undefined });
    return true;
  }
  const misses = (v.misses ?? 0) + 1;
  const until =
    misses % 5 ? 0 : Date.now() + 30000 * 2 ** Math.min(5, misses / 5 - 1);
  save({ ...v, misses, until: until || undefined });
  return until;
}
