import { ApiError } from "./api";
import { pick } from "./i18n";
export function say(e: unknown): string {
  if (!(e instanceof ApiError))
    return pick("没能完成，请重试", "That didn’t work. Try again.");
  if (e.status === 0) return pick("连不上 Nook", "Can’t reach Nook");
  if (/key is not configured|unconfigured/i.test(e.message))
    return pick("还没有设置 AI 密钥", "No AI key has been set");
  if (/provider request failed/i.test(e.message))
    return pick("AI 服务没有回应", "The AI provider didn’t answer");
  if (/too long/i.test(e.message))
    return pick(
      "对话太长，请新建一个",
      "This chat is too long. Start a new one.",
    );
  if (/already running/i.test(e.message))
    return pick("正在生成", "Already generating");
  if (e.status === 403)
    return pick("这台设备没有权限", "This device isn’t allowed to do that");
  if (e.status === 410) return pick("已过期", "Expired");
  if (e.status === 413) return pick("内容太大", "Too large to send");
  if (e.status === 429)
    return pick("太频繁了，稍等一会儿", "Too many attempts. Wait a moment.");
  if (e.status >= 500)
    return pick("服务器出错了", "The server ran into a problem");
  return pick("没能完成：", "Couldn’t finish: ") + e.message;
}
