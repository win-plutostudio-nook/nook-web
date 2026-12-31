type Passkeys = {
  registerPasskey(): Promise<void>;
  loginPasskey(): Promise<void>;
};
const found = import.meta.glob<Passkeys>("./passkey.ts");
const load = found["./passkey.ts"];
export const passkeys = !!load && "PublicKeyCredential" in window;
export const registerPasskey = async () => (await load()).registerPasskey();
export const loginPasskey = async () => (await load()).loginPasskey();
/** Closing the system prompt is a decision, not a failure. */
export const dismissed = (e: unknown) =>
  e instanceof Error && ["NotAllowedError", "AbortError"].includes(e.name);
