import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../src/api";
import { say } from "../src/errors";
import { setLanguage } from "../src/i18n";

Object.assign(globalThis, { document: { documentElement: {} } });
const failed = (aiReason?: unknown) =>
  say(
    new ApiError(502, "AI provider request failed", {
      aiReason,
      detail: "sk-secret upstream text",
    }),
  );
const reasons = [
  "output_limit",
  "empty",
  "timeout",
  "auth",
  "billing",
  "rate_limit",
  "request",
  "unavailable",
  "network",
  "invalid_response",
  "filtered",
];

for (const [lang, general, script] of [
  ["zh", "AI 服务没有回应", /[\u4e00-\u9fff]/],
  ["en", "The AI provider didn’t answer", /^[^\u4e00-\u9fff]+$/],
] as const)
  test(`every AI failure has its own words (${lang})`, () => {
    setLanguage(lang);
    const said = reasons.map(failed);
    assert.equal(new Set([...said, general]).size, reasons.length + 1);
    for (const s of said) {
      assert.match(s, script);
      assert.doesNotMatch(s, /secret/);
    }
    for (const odd of [
      undefined,
      null,
      "",
      "sk-secret",
      "constructor",
      "__proto__",
      7,
      ["auth"],
      {},
    ])
      assert.equal(failed(odd), general);
  });

test("a reason changes no other error", () => {
  setLanguage("en");
  for (const [status, error] of [
    [502, "Bad gateway"],
    [403, "Forbidden"],
    [429, "Slow down"],
    [400, "AI key is not configured"],
  ] as const)
    assert.equal(
      say(new ApiError(status, error, { aiReason: "auth" })),
      say(new ApiError(status, error)),
    );
});
