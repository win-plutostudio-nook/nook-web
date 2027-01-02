import { createRunner, type Decision } from "nook-ai-core/ai/run";
import { submitBatch } from "nook-ai-core/ai/writes";
import type { Plan } from "nook-ai-core/ai/operations";
import { planFiles } from "nook-ai-core/ai/attachments";
import type { Chat as CoreChat, Msg as CoreMsg } from "nook-ai-core/ai/types";
import {
  initial,
  type Data,
  type Module,
  type Provider,
} from "nook-ai-core/model";
import { serverProvider, type ServerAI } from "nook-ai-core/server";
import { setLocale } from "nook-ai-core/i18n";
import { api, ApiError } from "./api";
import {
  chatsOf,
  context,
  message,
  saveChat,
  type Chat,
  type Msg,
} from "./chat";
import { type Engine, fileLimit } from "./engine";
import { same } from "./merge";
import { current } from "./i18n";

const english: Record<string, string> = {
  附件无法读取: "Couldn't read an attachment",
  "云端文档已失效，重新生成将再次上传":
    "File expired or removed. Regenerate to upload again.",
  请先选择模型: "Choose a model first",
  模型拒绝了此请求: "The model declined this request",
  已达到输出上限: "Reached the output limit",
  已停止: "Stopped",
  保存失败: "Couldn't save",
  "「{name}」为空": "“{name}” is empty",
  "「{name}」需要支持图片的模型，当前为 {model}":
    "“{name}” needs a model with vision. {model} accepts text only.",
  "「{name}」请转为 PNG 或 JPEG": "Convert “{name}” to PNG or JPEG",
  "「{name}」超过 32 MiB": "“{name}” exceeds 32 MiB",
  "「{name}」超过 100 MiB": "“{name}” exceeds 100 MiB",
  "「{name}」无法发送给 {model}，请转为 PDF 或文本":
    "Convert “{name}” to PDF or text for {model}",
  "DeepSeek 每次最多引用 20 份文档，含历史消息":
    "DeepSeek accepts up to 20 documents including chat history",
  "图片编码后超过 48 MiB，含历史消息":
    "Encoded images exceed 48 MiB including chat history",
  "附件合计超过 50 MiB，含历史消息":
    "Attachments exceed 50 MiB including chat history",
  "附件编码后超过 32 MiB，含历史消息":
    "Encoded attachments exceed 32 MiB including chat history",
  "无法从「{name}」提取文字，请检查密码或提供可复制的文字":
    "Can't extract text from “{name}”. Check for password protection or provide selectable text.",
};
const translate = (text: string) =>
  current() === "en" ? (english[text] ?? text) : text;
setLocale(current, translate);
export type DeviceAI = {
  writeMode: "confirm" | "create" | "direct";
  modules: string[];
};
const modules: Module[] = [
  "daily",
  "work",
  "life",
  "notes",
  "boards",
  "calendar",
  "repayments",
];
const kinds = [
  "daily",
  "tasks",
  "notes",
  "boards",
  "schedule",
  "loans",
] as const;
export const loadServerAI = (signal?: AbortSignal) =>
  api<ServerAI>("/ai", undefined, { signal });
export const getDeviceAI = (engine: Engine): DeviceAI =>
  engine.setting<DeviceAI>("deviceAI") ?? {
    writeMode: "confirm",
    modules: modules.filter((x) => x !== "repayments"),
  };
export function setDeviceAI(engine: Engine, prefs: DeviceAI) {
  engine.set("deviceAI", structuredClone(prefs));
}
function snapshot(engine: Engine, server: ServerAI, p: Provider) {
  const device = getDeviceAI(engine);
  const ok = (m: string) =>
    server.modules.includes(m) && device.modules.includes(m);
  const data = initial();
  data.settings.ai = {
    ...data.settings.ai,
    on: engine.canEdit,
    source: "server",
    writeMode: device.writeMode,
    meetingAccess: ok("meetings"),
    providers: [p],
    access: Object.fromEntries(
      modules.map((m) => [m, { chat: ok(m), brief: false }]),
    ),
  };
  for (const k of kinds) Object.assign(data, { [k]: engine.list(k) });
  data.meetings = ok("meetings") ? engine.list("meetings") : [];
  data.applied = engine.setting<Data["applied"]>("aiReceipts");
  return data;
}
type Options = {
  signal: AbortSignal;
  files?: File[];
  onUpdate: (assistant: Msg) => void;
  confirm: (plan: Plan) => Promise<Decision>;
};
async function attach(
  engine: Engine,
  base: Chat,
  files: File[],
  p: Provider,
  signal: AbortSignal,
) {
  const turn = base.msgs.at(-1);
  if (!turn || turn.role !== "user") throw Error("Missing question");
  const rows = files.map(({ name, type, size }) => ({
    id: crypto.randomUUID(),
    name,
    type,
    size,
  }));
  planFiles(p, p.model, rows);
  if (rows.reduce((n, r) => n + r.size, 0) > fileLimit)
    throw new ApiError(413, "Too large");
  const attachments: Record<string, string> = {};
  for (const [i, f] of files.entries()) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    let binary = "";
    for (let b = 0; b < bytes.length; b += 32768)
      binary += String.fromCharCode(...bytes.subarray(b, b + 32768));
    attachments[rows[i].id] = btoa(binary);
  }
  signal.throwIfAborted();
  const latest = chatsOf(engine).find((x) => x.id === base.id);
  if (!latest || latest.deleted || latest.msgs.at(-1)?.id !== turn.id)
    throw Error("Chat changed");
  const next = {
    ...latest,
    attachments: { ...(latest.attachments as object), ...attachments },
    msgs: [...latest.msgs.slice(0, -1), { ...turn, files: rows }],
  };
  if (new TextEncoder().encode(JSON.stringify(next)).length > 30 * 1024 * 1024)
    throw new ApiError(413, "Too large");
  saveChat(engine, next);
  return next;
}
async function stream(
  body: unknown,
  revision: string,
  signal: AbortSignal,
  chunk: (text: string) => void,
) {
  const response = await fetch("/api/v1/ai/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Nook": "1" },
    body: JSON.stringify({ feature: "chat", revision, body }),
    signal,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok)
    await api("/ai/stream", undefined, {
      sent: Promise.resolve(response),
      signal,
    });
  if (!response.body)
    throw new ApiError(502, "Provider request failed", { aiReason: "empty" });
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunk(decoder.decode(value, { stream: true }));
    }
    chunk(decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
  }
}
export async function runAI(
  engine: Engine,
  base: Chat,
  options: Options,
): Promise<Msg> {
  const { signal, onUpdate, confirm } = options;
  if (!engine.canEdit) throw new ApiError(403, "Forbidden");
  let server: ServerAI;
  try {
    server = await loadServerAI(signal);
  } catch (e) {
    // Only an old server without the config endpoint gets a text-only request.
    if (!(e instanceof ApiError && e.status === 404) || options.files?.length)
      throw e;
    const { text } = await api<{ text: string }>(
      "/chat",
      { messages: context(base.msgs) },
      { signal, timeout: 90000 },
    );
    return message("assistant", text);
  }
  const provider = serverProvider(server, "chat");
  if (!provider) throw new ApiError(400, "AI key is not configured");
  const input = options.files?.length
    ? await attach(engine, base, options.files, provider, signal)
    : base;
  const chat: CoreChat = { ...input, msgs: input.msgs.slice() as CoreMsg[] };
  const files = input.attachments as Record<string, string> | undefined;
  const busy = new Map<string, () => void>();
  const pending = new Set<string>();
  const answer = () => chat.msgs.at(-1)!;
  let failure: unknown;
  const runner = createRunner({
    busy,
    gone: () => signal.aborted,
    fileData: async (id) => files?.[id],
    unstage: () => {},
    save: async () => {},
    cancel: () => {},
    request: async (_p, _path, body, chunk) => {
      try {
        await stream(body, server.revision, signal, chunk);
      } catch (e) {
        failure = e;
        throw e;
      }
    },
    notify: () => {
      const msg = answer();
      if (signal.aborted || msg?.role !== "assistant") return;
      onUpdate({
        ...msg,
        parts: msg.parts.map((part) => ({ ...part })),
      } as Msg);
      for (const part of msg.parts) {
        if (
          part.type !== "tool" ||
          part.state !== "ask" ||
          !part.preview ||
          !part.decisionKey ||
          pending.has(part.decisionKey)
        )
          continue;
        const key = part.decisionKey;
        pending.add(key);
        void confirm(part.preview).then(
          (d) => runner.answer(key, d),
          () => runner.answer(key, { selected: [] }),
        );
      }
    },
  });
  const stop = () => busy.get(chat.id)?.();
  signal.throwIfAborted();
  signal.addEventListener("abort", stop, { once: true });
  try {
    const read = () => snapshot(engine, server, provider);
    await runner.run(
      chat,
      { provider: provider.id, model: provider.model, effort: provider.effort },
      {
        providers: () => [provider],
        tasks: async () => read().tasks,
        notes: async () => read().notes,
        snapshot: async () => read(),
        submit: (batch) =>
          submitBatch(async (apply) => {
            const fresh = await loadServerAI(signal);
            signal.throwIfAborted();
            if (
              fresh.revision !== server.revision ||
              !engine.canEdit ||
              !engine.active ||
              !chatsOf(engine).some(
                (c) =>
                  c.id === chat.id &&
                  !c.deleted &&
                  [input.msgs.at(-1)?.id, answer().id].includes(
                    c.msgs.at(-1)?.id,
                  ),
              )
            )
              throw Error("AI access or chat changed");
            // Validate on a detached snapshot. Changes and the retry receipt flush together.
            const data = structuredClone(read());
            apply(data);
            for (const k of kinds)
              for (const item of data[k])
                if (!same(item, engine.get(k, item.id))) engine.put(k, item);
            engine.set("aiReceipts", data.applied);
            await engine.flush();
          }, batch),
      },
    );
    signal.throwIfAborted();
    const result = answer();
    if (
      result.error &&
      !result.parts.some((p) => p.type === "tool" && p.receipt)
    )
      throw failure ?? translate(result.error);
    if (result.error) result.error = translate(result.error);
    return result as Msg;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
