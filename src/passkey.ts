import { startAuthentication, startRegistration } from "@simplewebauthn/browser";

async function post(path: string, body: unknown = {}) {
  const response = await fetch("/api/v1/passkey/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Nook": "1" },
    body: JSON.stringify(body),
    credentials: "same-origin",
    redirect: "error",
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

export async function registerPasskey(): Promise<void> {
  const { challengeId, optionsJSON } = await post("register");
  const response = await startRegistration({ optionsJSON });
  await post("registered", { challengeId, response });
}

export async function loginPasskey(): Promise<void> {
  const { challengeId, optionsJSON } = await post("login");
  const response = await startAuthentication({ optionsJSON });
  await post("verified", { challengeId, response });
}
