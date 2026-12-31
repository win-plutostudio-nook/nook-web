import type { Value } from "./api";
import type { Engine } from "./engine";
import { uid } from "./model";

// The desktop app's own conversation shape. Fields this app doesn't know are
// carried along untouched.
export type Msg = {
  id: string;
  role: "user" | "assistant";
  at: number;
  text: string;
  parts: { type: string; key: string; text?: string }[];
  error?: string;
  [more: string]: unknown;
};
export type Chat = {
  id: string;
  title: string;
  created: number;
  updated: number;
  deleted?: number;
  msgs: Msg[];
  [more: string]: unknown;
};
const cache = new WeakMap<object, Chat | null>();
export function readChat(v: Value): Chat | undefined {
  let chat = cache.get(v);
  if (chat === undefined) {
    chat = null;
    try {
      const c = JSON.parse(v.content as string) as Chat;
      if (c && Array.isArray(c.msgs) && typeof c.updated === "number")
        chat = {
          ...c,
          id: v.id,
          title: String(c.title ?? ""),
          msgs: c.msgs.filter(
            (m) => m && (m.role === "user" || m.role === "assistant"),
          ),
        };
    } catch {
      // Not a conversation this version can read; it stays as it is.
    }
    cache.set(v, chat);
  }
  return chat ?? undefined;
}
export const chatsOf = (engine: Engine) =>
  engine
    .list<Value>("chats")
    .flatMap((v) => readChat(v) ?? [])
    .sort((a, b) => b.updated - a.updated);
export const saveChat = (engine: Engine, chat: Chat) =>
  engine.put("chats", { id: chat.id, content: JSON.stringify(chat) } as Value);
export const said = (m: Msg) =>
  m.text ||
  (Array.isArray(m.parts) ? m.parts : [])
    .flatMap((p) =>
      p?.type === "text" && typeof p.text === "string" ? p.text : [],
    )
    .join("\n\n");
export const newChat = (text: string): Chat => {
  const at = Date.now();
  return {
    id: uid(),
    title: text.trim().replace(/\s+/g, " ").slice(0, 60),
    created: at,
    updated: at,
    msgs: [],
  };
};
export function message(role: Msg["role"], text: string): Msg {
  return {
    id: uid(),
    role,
    at: Date.now(),
    text: role === "user" ? text : "",
    parts: role === "user" ? [] : [{ type: "text", key: "0", text }],
  };
}
/** As much of the recent conversation as the server takes, from a question on. */
export function context(msgs: Msg[], limit = 60000) {
  const out: { role: Msg["role"]; content: string }[] = [];
  let size = 0;
  for (const m of [...msgs].reverse()) {
    const content = said(m);
    if (!content.trim()) continue;
    size += content.length;
    if (size > limit || out.length >= 60) break;
    out.unshift({ role: m.role, content });
  }
  while (out[0]?.role === "assistant") out.shift();
  return out;
}
