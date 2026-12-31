import { ApiError } from "./api";
import { pick } from "./i18n";

/** The server names a reason; what it means is said here, never by upstream. */
const aiReasons: Record<string, [string, string]> = {
  output_limit: [
    "AI 的回答超出长度上限，没有写完",
    "The AI hit its length limit before finishing",
  ],
  empty: ["AI 没有返回内容", "The AI returned nothing"],
  timeout: ["AI 服务响应超时", "The AI provider took too long"],
  auth: [
    "AI 服务拒绝了密钥，或密钥没有权限",
    "The AI provider rejected the API key or its permissions",
  ],
  billing: [
    "AI 服务的余额或账单有问题",
    "The AI provider reports a billing or credit problem",
  ],
  rate_limit: [
    "AI 服务请求过多，稍后再试",
    "The AI provider is limiting requests. Try again later.",
  ],
  request: [
    "AI 服务不接受这个请求，请检查 AI 设置",
    "The AI provider refused the request. Check the AI settings.",
  ],
  unavailable: [
    "AI 服务暂时不可用，稍后再试",
    "The AI provider is unavailable. Try again later.",
  ],
  network: ["服务器连不上 AI 服务", "The server can’t reach the AI provider"],
  invalid_response: [
    "AI 服务的回应无法识别",
    "The AI provider’s answer couldn’t be read",
  ],
  filtered: [
    "AI 服务的内容过滤拦下了这次回答",
    "The AI provider’s content filter blocked the answer",
  ],
};

export function say(e: unknown): string {
  if (!(e instanceof ApiError))
    return pick("没能完成，请重试", "That didn’t work. Try again.");
  if (e.status === 0) return pick("连不上 Nook", "Can’t reach Nook");
  if (/key is not configured|unconfigured/i.test(e.message))
    return pick("还没有设置 AI 密钥", "No AI key has been set");
  if (/provider request failed/i.test(e.message)) {
    const why = e.body.aiReason;
    return typeof why === "string" && Object.hasOwn(aiReasons, why)
      ? pick(...aiReasons[why])
      : pick("AI 服务没有回应", "The AI provider didn’t answer");
  }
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
