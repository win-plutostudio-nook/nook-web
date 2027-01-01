import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { memoryDisk, openDisk } from "../src/disk";
import { Engine } from "../src/engine";
import { merge } from "../src/merge";
import { Remote } from "./server";

type Row = { id: string; [k: string]: any };
const note = (body: string, over = {}): Row => ({
  id: randomUUID(),
  created: 1,
  updated: 1,
  body,
  files: [],
  pinned: false,
  ...over,
});
const task = (title: string, over = {}): Row => ({
  id: randomUUID(),
  created: 1,
  title,
  body: "",
  area: "work",
  stage: "todo",
  priority: 2,
  reminders: [],
  files: [],
  ...over,
});
const engines: Engine[] = [];
async function device(remote: Remote, name?: string, over = {}) {
  const e = new Engine(
    remote.session(over),
    name ? await openDisk(name) : memoryDisk(),
    remote.call as any,
  );
  engines.push(e);
  await e.start();
  return e;
}
test.afterEach(async () => {
  for (const e of engines.splice(0)) await e.stop();
});

test("edits show at once and leave only when accepted", async () => {
  const r = new Remote();
  const a = await device(r);
  const n = note("one");
  a.put("notes", n);
  assert.equal(a.list("notes").length, 1);
  assert.equal(a.waiting, 1);
  await a.sync();
  assert.equal(a.waiting, 0);
  assert.equal(r.value("notes", n.id).body, "one");
  const b = await device(r);
  await b.sync();
  assert.equal(b.get<any>("notes", n.id).body, "one");
});

test("offline edits survive a restart and go out later", async () => {
  const r = new Remote();
  const n = note("draft");
  r.online = false;
  const a = await device(r, "restart");
  a.put("notes", n);
  await a.sync();
  assert.equal(a.status.state, "offline");
  await a.stop();
  const b = await device(r, "restart");
  assert.equal(b.get<any>("notes", n.id).body, "draft");
  assert.equal(b.waiting, 1);
  r.online = true;
  await b.sync();
  assert.equal(r.value("notes", n.id).body, "draft");
  await b.stop();
  const c = await device(r, "restart");
  assert.equal(c.waiting, 0);
  assert.equal(c.list("notes").length, 1);
});

test("a row written by someone else during a push is not skipped", async () => {
  const r = new Remote();
  const a = await device(r);
  a.put("notes", note("mine"));
  const other = note("theirs");
  r.during = () => r.put("notes", other);
  await a.sync();
  assert.equal(a.get<any>("notes", other.id).body, "theirs");
});

test("edits to different parts of a row combine", async () => {
  const r = new Remote();
  const t = task("plan");
  r.put("tasks", t);
  const [a, b] = [await device(r), await device(r)];
  await Promise.all([a.sync(), b.sync()]);
  a.change<Row>("tasks", t.id, (x) => (x.title = "new plan"));
  b.change<Row>("tasks", t.id, (x) => {
    x.stage = "done";
    x.done = 5;
  });
  await a.sync();
  await b.sync();
  await a.sync();
  for (const v of [a, b].map((e) => e.get<any>("tasks", t.id))) {
    assert.equal(v.title, "new plan");
    assert.equal(v.stage, "done");
    assert.equal(v.done, 5);
  }
  assert.equal(b.clashes.length, 0);
});

test("the same field edited twice waits for a decision", async (ctx) => {
  for (const choice of ["mine", "theirs", "both"] as const)
    await ctx.test(choice, async () => {
      const r = new Remote();
      const n = note("start");
      r.put("notes", n);
      const [a, b] = [await device(r), await device(r)];
      await Promise.all([a.sync(), b.sync()]);
      a.change<Row>("notes", n.id, (x) => (x.body = "from a"));
      b.change<Row>("notes", n.id, (x) => (x.body = "from b"));
      const extra = note("unrelated");
      b.put("notes", extra);
      await a.sync();
      await b.sync();
      assert.equal(b.clashes.length, 1);
      assert.equal(r.value("notes", n.id).body, "from a");
      assert.equal(b.get<any>("notes", n.id).body, "from b");
      // One undecided row never holds the others back.
      assert.equal(r.value("notes", extra.id).body, "unrelated");
      b.resolve(b.clashes[0], choice);
      await b.sync();
      assert.equal(b.clashes.length, 0);
      assert.equal(b.waiting, 0);
      assert.equal(
        r.value("notes", n.id).body,
        choice === "mine" ? "from b" : "from a",
      );
      const bodies = b.list<any>("notes").map((x) => x.body);
      assert.equal(bodies.includes("from b"), choice !== "theirs");
    });
});

test("deleting a row someone else just edited asks first", async () => {
  const r = new Remote();
  const n = note("start");
  r.put("notes", n);
  const a = await device(r);
  await a.sync();
  a.remove("notes", n.id);
  r.put("notes", { ...n, body: "edited" });
  await a.sync();
  assert.equal(a.clashes.length, 1);
  assert.equal(r.value("notes", n.id).body, "edited");
});

test("a lost answer is recognised, even after further typing", async () => {
  const r = new Remote();
  const a = await device(r);
  const n = note("first");
  a.put("notes", n);
  r.dropAnswer = true;
  await a.sync();
  assert.equal(a.waiting, 1);
  a.change<Row>("notes", n.id, (x) => (x.body = "first second"));
  await a.sync();
  assert.equal(a.clashes.length, 0);
  assert.equal(a.waiting, 0);
  assert.equal(r.value("notes", n.id).body, "first second");
});

test("typing while a push is under way is kept", async () => {
  const r = new Remote();
  const a = await device(r);
  const n = note("a");
  a.put("notes", n);
  r.during = () => a.change<Row>("notes", n.id, (x) => (x.body = "ab"));
  await a.sync();
  assert.equal(a.clashes.length, 0);
  assert.equal(r.value("notes", n.id).body, "ab");
});

test("a restored server keeps unsent work and drops rows it lost", async () => {
  const r = new Remote();
  const a = await device(r, "rewind");
  const [kept, lost] = [note("kept"), note("lost")];
  a.put("notes", kept);
  a.put("notes", lost);
  await a.sync();
  r.rows.delete("notes/" + lost.id);
  r.cursor = r.rows.get("notes/" + kept.id)!.rev;
  if (r.cursor === 2) r.cursor = r.rows.get("notes/" + kept.id)!.rev = 1;
  const fresh = note("fresh");
  a.put("notes", fresh);
  await a.sync();
  const bodies = a.list<any>("notes").map((x) => x.body);
  assert.deepEqual(bodies.sort(), ["fresh", "kept"]);
  assert.equal(r.value("notes", fresh.id).body, "fresh");
});

test("attachments go first, with content kept out of memory", async () => {
  const r = new Remote();
  const a = await device(r, "files");
  const id = randomUUID();
  await a.addFile(id, "aGk=");
  a.put(
    "notes",
    note("with file", { files: [{ id, name: "a", type: "", size: 2 }] }),
  );
  await a.sync();
  assert.deepEqual(
    r.pushes[0].map((x) => x.kind),
    ["files", "notes"],
  );
  assert.deepEqual(r.value("files", id), { id, content: "aGk=" });
  assert.deepEqual(a.get("files", id), { id });
  const b = await device(r, "files-b");
  await b.sync();
  assert.equal(await b.file(id), "aGk=");
  b.remove("files", id);
  await b.sync();
  assert.equal(await b.file(id), undefined);
  assert.equal(r.value("files", id), null);
});

const chat = (id: string, updated: number, msgs: number[], over = {}) => ({
  id,
  content: JSON.stringify({
    id,
    title: "t",
    created: 1,
    updated,
    msgs: msgs.map((at) => ({
      id: "m" + at,
      role: "user",
      at,
      text: "q" + at,
      parts: [],
    })),
    ...over,
  }),
});
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("chats stay on this device until opted in", async () => {
  const r = new Remote();
  const a = await device(r);
  const mine = chat(randomUUID(), 1, [1]);
  a.put("chats", mine);
  await a.sync();
  assert.equal(r.rows.size, 0);
  assert.equal(a.waiting, 0);
  assert.ok(r.pulls.every((p) => !p.includes("chats")));
  a.syncChats(true);
  await a.sync();
  assert.deepEqual(r.value("chats", mine.id), mine);
  assert.match(mine.id, uuid);
});

test("turning chats on reads from the start once, each time", async () => {
  const r = new Remote();
  const a = await device(r, "chats-on");
  const [one, two] = [chat(randomUUID(), 1, [1]), chat(randomUUID(), 1, [1])];
  r.put("chats", one);
  r.put("notes", note("later"));
  await a.sync();
  assert.equal(a.list("chats").length, 0);
  a.syncChats(true);
  await a.sync();
  assert.equal(a.list("chats").length, 1);
  assert.equal(r.pulls.at(-1), "/sync?since=0&chats=1&meetings=1");
  await a.sync();
  assert.equal(r.pulls.at(-1), "/sync?since=2&chats=1&meetings=1");
  a.syncChats(false);
  r.put("chats", two);
  await a.sync();
  assert.equal(r.pulls.at(-1), "/sync?since=2&meetings=1");
  assert.equal(a.list("chats").length, 1);
  a.syncChats(true);
  r.online = false;
  await a.sync();
  await a.stop();
  // Still owed after a restart.
  r.online = true;
  const b = await device(r, "chats-on");
  await b.sync();
  assert.equal(r.pulls.at(-1), "/sync?since=0&chats=1&meetings=1");
  assert.equal(b.list("chats").length, 2);
});

test("a rewound server does not cost a device its private chats", async () => {
  const r = new Remote();
  const a = await device(r);
  const c = chat(randomUUID(), 1, [1]);
  a.syncChats(true);
  a.put("chats", c);
  a.put("notes", note("x"));
  await a.sync();
  a.syncChats(false);
  r.rows.clear();
  r.cursor = 0;
  await a.sync();
  assert.equal(a.list("chats").length, 1);
  assert.equal(a.list("notes").length, 0);
});

test("a viewer changes nothing", async () => {
  const r = new Remote();
  const a = await device(r, undefined, { role: "read" });
  a.put("notes", note("x"));
  await a.sync();
  assert.equal(a.list("notes").length, 0);
  assert.equal(r.pushes.length, 0);
});

test("another workspace is never written to", async () => {
  const r = new Remote();
  const a = await device(r);
  a.put("notes", note("x"));
  r.workspace = randomUUID();
  await a.sync();
  assert.equal(a.status.state, "error");
  assert.equal(r.pushes.length, 0);
  assert.equal(a.waiting, 1);
});

test("unsent work moves to the next pairing", async () => {
  const r = new Remote();
  const old = await device(r, "old");
  const n = note("shared");
  r.put("notes", n);
  await old.sync();
  r.online = false;
  old.change<Row>("notes", n.id, (x) => (x.body = "shared, edited"));
  const id = randomUUID();
  await old.addFile(id, "aGk=");
  await old.stop();
  const disk = await openDisk("old");
  const rows = (await disk.load()).pending;
  assert.equal(rows.length, 2);
  r.online = true;
  const next = await device(r, "new");
  await next.adopt(rows, disk.file);
  await next.sync();
  assert.equal(r.value("notes", n.id).body, "shared, edited");
  assert.equal(r.value("files", id).content, "aGk=");
  disk.close();
});

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++)
    await new Promise((r) => setTimeout(r, 30));
  assert.ok(ok());
};
test("a failed sync tries again by itself within moments", async () => {
  const r = new Remote();
  const a = await device(r);
  a.put("notes", note("x"));
  r.online = false;
  await a.sync();
  r.online = true;
  await until(() => a.waiting === 0 && a.status.state === "idle");
});

test("waking during a failing request starts a fresh one", async () => {
  const r = new Remote();
  const a = await device(r);
  a.put("notes", note("x"));
  r.online = false;
  const failing = a.sync();
  r.online = true;
  a.wake();
  await failing;
  await until(() => a.waiting === 0);
});

test("malformed rows are ignored, not shown", async () => {
  const r = new Remote();
  r.put("tasks", { id: "bad", title: 4 } as any);
  r.put("loans", { id: "bad2", currency: "<b>" } as any);
  const a = await device(r);
  await a.sync();
  assert.equal(a.list("tasks").length + a.list("loans").length, 0);
  assert.equal(a.status.state, "idle");
});

test("merging: due date and stage are one decision", () => {
  const was = task("t", { due: 10 }) as any;
  const long = { ...was, stage: "long", due: undefined };
  assert.equal(merge("tasks", was, long, { ...was, due: 20 }), undefined);
  assert.equal(
    merge("notes", null, note("a") as any, note("b") as any),
    undefined,
  );
});

test("merging: chats join their messages and keep unknown fields", () => {
  const id = randomUUID();
  const join = (x: any, y: any) =>
    JSON.parse((merge("chats", chat(id, 1, [1]) as any, x, y) as any).content);
  const out = join(
    chat(id, 3, [1, 3], { attachments: { a: 1 }, future: true }),
    chat(id, 2, [1, 2], { attachments: { b: 2 } }),
  );
  assert.deepEqual(
    out.msgs.map((m: any) => m.at),
    [1, 2, 3],
  );
  assert.deepEqual(out.attachments, { a: 1, b: 2 });
  assert.equal(out.future, true);
  const bin = chat(id, 1, [1], { deleted: 5 });
  assert.equal(join(bin, chat(id, 9, [1, 9])).deleted, undefined);
  assert.equal(join(bin, chat(id, 4, [1, 4])).deleted, 5);
});
