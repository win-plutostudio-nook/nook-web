export type Role = "admin" | "write" | "read";
export type Session = {
  id: string;
  name: string;
  role: Role;
  temporary: boolean;
  workspace: string;
  expires: number;
  todayEnabled: boolean;
};
export type Kind =
  | "daily"
  | "tasks"
  | "notes"
  | "boards"
  | "schedule"
  | "loans"
  | "items"
  | "meetings"
  | "files"
  | "chats";
export type Value = { id: string } & Record<string, unknown>;
export type Rec = { kind: Kind; id: string; rev: number; value: Value | null };
export type Config = {
  ai?: import("nook-ai-core/server").ServerAI;
  todayEnabled: boolean;
  time: string;
  timezone: string;
  language: "zh" | "en";
  modules: string[];
  todayModel: string;
  chatModel: string;
  /** Null leaves it to the API; an older server sends neither. */
  todayMaxTokens?: number | null;
  chatMaxTokens?: number | null;
  todayKeySet: boolean;
  chatKeySet: boolean;
  provider: string;
};
export type Device = {
  id: string;
  name: string;
  role: Role;
  temporary: boolean;
  expires: number;
  lastSeen: number;
};

/** status 0 means the server was never reached. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
/** The server is away, as opposed to having refused. */
export const away = (e: unknown) =>
  e instanceof ApiError && (e.status === 0 || e.status >= 500);

let signedOut = () => {};
export const onSignedOut = (fn: () => void) => void (signedOut = fn);

export async function api<T>(
  path: string,
  body?: object,
  opts: {
    signal?: AbortSignal;
    timeout?: number;
    sent?: Promise<Response>;
  } = {},
): Promise<T> {
  const limit = AbortSignal.timeout(opts.timeout ?? 60000);
  let res: Response;
  let data: unknown;
  try {
    const sent =
      opts.sent ??
      fetch("/api/v1" + path, {
        method: body ? "POST" : "GET",
        headers: body
          ? { "Content-Type": "application/json", "X-Nook": "1" }
          : { "X-Nook": "1" },
        body: body && JSON.stringify(body),
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: opts.signal ? AbortSignal.any([opts.signal, limit]) : limit,
      });
    // One that was sent earlier does not know this limit.
    const late = new Promise<never>((_, reject) =>
      limit.addEventListener("abort", () => reject(limit.reason)),
    );
    late.catch(() => {});
    res = await Promise.race([sent, late]);
    data = await Promise.race([
      res.json().catch((e) => {
        if (opts.signal?.aborted || limit.aborted) throw e;
        return undefined;
      }),
      late,
    ]);
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    throw new ApiError(0, "offline");
  }
  const fields = (data ?? {}) as Record<string, unknown>;
  if (!res.ok) {
    // Pairing and sign-in answer 401 for themselves; anywhere else it means
    // this device is no longer allowed in.
    if (res.status === 401 && !/^\/(session|pair|passkey)/.test(path))
      signedOut();
    throw new ApiError(
      res.status,
      typeof fields.error === "string" ? fields.error : `HTTP ${res.status}`,
      fields,
    );
  }
  // A captive portal or proxy page is not an answer.
  if (!data || typeof data !== "object") throw new ApiError(0, "offline");
  return data as T;
}
