import assert from "node:assert/strict";
import test from "node:test";
import { fresh } from "nook-ai-core/ai/presets";
import { memoryDisk } from "../src/disk";
import { Engine } from "../src/engine";
import { message, newChat, saveChat, chatsOf } from "../src/chat";
import { runAI, setDeviceAI } from "../src/ai";
import { Remote } from "./server";

const day = "2027-01-04";
const create = {
  action: "create",
  kind: "schedule",
  title: "SportsX 例会",
  type: "event",
  time: "21:00",
  day,
  body: "具体时间待定",
};
const schedule = (action: object = create) => ({
  name: "mutate_nook",
  arguments: JSON.stringify({ actions: [action] }),
});
const call = (fn: object) => ({
  tool_calls: [
    { index: 0, id: crypto.randomUUID(), type: "function", function: fn },
  ],
});
async function scenario(t: test.TestContext) {
  const r = new Remote(),
    e = new Engine(r.session(), memoryDisk(), r.call as any);
  await e.start();
  t.after(() => e.stop());
  const p = fresh("deepseek");
  const config = {
    providers: [p],
    modules: ["calendar"],
    routes: { chat: { provider: p.id, model: p.model, effort: "none" } },
    revision: "r1",
  };
  const chat = newChat("四号晚上例会");
  chat.msgs.push(
    message("user", "四号晚上 SportsX 例会，时间待定，先放晚上9点"),
  );
  saveChat(e, chat);
  const frames: object[] = [];
  const requests: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/v1/ai") return Response.json(config);
    assert.equal(url, "/api/v1/ai/stream");
    requests.push(JSON.parse(String(init.body)));
    const delta = frames.shift() ?? { content: "答复" };
    const s =
      "data: " +
      JSON.stringify({
        choices: [
          {
            delta,
            finish_reason: "tool_calls" in delta ? "tool_calls" : "stop",
          },
        ],
      }) +
      "\n\ndata: [DONE]\n\n";
    const bytes = new TextEncoder().encode(s);
    return new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < bytes.length; i += 5)
            c.enqueue(bytes.slice(i, i + 5));
          c.close();
        },
      }),
    );
  });
  const abort = new AbortController();
  const options: Parameters<typeof runAI>[2] = {
    signal: abort.signal,
    onUpdate() {},
    confirm: async () => {
      throw Error("Unexpected preview");
    },
  };
  return {
    e,
    r,
    chat,
    requests,
    config,
    frames,
    options,
    abort,
    ask: () => runAI(e, chat, options),
  };
}
test("mobile reads availability, previews, confirms, syncs once and replays a retry receipt", async (t) => {
  const { e, r, requests, frames, options, ask } = await scenario(t);
  let seen = 0;
  options.confirm = async (plan) => {
    seen++;
    assert.equal(e.list("schedule").length, 0);
    return { selected: [plan.rows[0].id] };
  };
  frames.push(
    call({
      name: "get_calendar_availability",
      arguments: JSON.stringify({ day }),
    }),
    call(schedule()),
  );
  const answer = await ask();
  assert.equal(seen, 1);
  assert.equal(requests[0].body.tools.length, 11);
  assert.match(
    requests[0].body.messages[0].content,
    /\d{4}-\d\d-\d\d \(\d\d:\d\d/,
  );
  assert.deepEqual(requests[0].body.thinking, { type: "disabled" });
  assert.match(requests[1].body.messages.at(-1).content, /free/);
  assert.match(requests[2].body.messages.at(-1).content, /"saved":true/);
  assert.equal(answer.parts.at(-1)?.text, "答复");
  await e.sync();
  const [row] = e.list<any>("schedule");
  assert.equal(row.time, "21:00");
  assert.equal(row.body, create.body);
  assert.equal(r.value("schedule", row.id).day, day);
  assert.equal(r.rows.size, 1);
  frames.push(call(schedule()));
  await ask();
  assert.equal(seen, 1);
  assert.equal(e.list("schedule").length, 1);
});
for (const mode of ["confirm", "create", "direct"] as const)
  test(mode + " policy for create and update", async (t) => {
    const { e, frames, options, ask } = await scenario(t);
    setDeviceAI(e, { modules: ["calendar"], writeMode: mode });
    let prompts = 0;
    options.confirm = async (plan) => {
      prompts++;
      return { selected: plan.rows.map((r) => r.id) };
    };
    frames.push(call(schedule()));
    await ask();
    const [row] = e.list<any>("schedule");
    frames.push(
      call(
        schedule({
          kind: "schedule",
          action: "update",
          id: row.id,
          time: "22:00",
        }),
      ),
    );
    await ask();
    assert.equal(e.list<any>("schedule")[0].time, "22:00");
    assert.equal(prompts, mode === "confirm" ? 2 : mode === "create" ? 1 : 0);
  });
for (const cause of [
  "cancel",
  "aborted",
  "revoked",
  "device",
  "server",
  "stale mode",
])
  test(cause + " blocks writes", async (t) => {
    const { e, config, frames, options, ask, abort } = await scenario(t);
    if (cause === "device")
      setDeviceAI(e, { writeMode: "direct", modules: [] });
    if (cause === "server") config.modules = [];
    frames.push(call(schedule()));
    options.confirm = async (plan) => {
      if (cause === "aborted") abort.abort();
      if (cause === "revoked") config.revision = "r2";
      if (cause === "stale mode")
        setDeviceAI(e, { writeMode: "direct", modules: ["calendar"] });
      return { selected: cause === "cancel" ? [] : plan.rows.map((r) => r.id) };
    };
    if (cause === "aborted" || cause === "stale mode")
      await assert.rejects(ask());
    else await ask();
    assert.equal(e.list("schedule").length, 0);
  });
test("local chat attachments are kept out of ordinary file sync", async (t) => {
  const { e, r, options, ask, requests } = await scenario(t);
  options.files = [new File(["sample"], "sample.txt", { type: "text/plain" })];
  await ask();
  assert.match(JSON.stringify(requests[0].body.messages.at(-1)), /sample/);
  assert.ok(chatsOf(e)[0].attachments);
  await e.sync();
  assert.equal(r.rows.size, 0);
});
