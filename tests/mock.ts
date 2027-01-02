// The server's contract, in memory, for browser tests and local development.
//   node --import tsx tests/mock.ts [port]
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { createGzip } from "node:zlib";
import { seed } from "./seed";

const port = Number(process.argv[2] ?? 1431);
const dist =
  process.env.NOOK_DIST ?? new URL("../dist/", import.meta.url).pathname;
type Dev = {
  id: string;
  name: string;
  role: string;
  temporary: boolean;
  expires: number;
  lastSeen: number;
};
type Rec = { kind: string; id: string; rev: number; value: any };
let workspace: string,
  cursor: number,
  rows: Map<string, Rec>,
  devices: Map<string, Dev>,
  requests: Map<string, any>;
let invites: Set<string>,
  audit: any[],
  config: any,
  brief: any,
  down: boolean,
  calls: string[],
  configs: any[],
  chatFails: boolean,
  why: object | undefined,
  slow: number,
  refuse: number,
  rounds: Round[],
  asked: any[];
/** One provider answer: words, then tool calls. hold keeps it open. */
type Round = {
  text?: string;
  calls?: { name: string; args: object }[];
  hold?: boolean;
};
// Serve a changed worker to exercise the browser's real install/activate cycle.
let release: { version: string; broken?: boolean } | undefined;
function reset() {
  release = undefined;
  workspace = randomUUID();
  cursor = 0;
  rows = new Map();
  devices = new Map();
  requests = new Map();
  invites = new Set();
  audit = [];
  calls = [];
  configs = [];
  down = chatFails = false;
  why = undefined;
  slow = refuse = 0;
  rounds = [];
  asked = [];
  brief = { text: "", at: 0 };
  config = {
    todayEnabled: false,
    time: "07:00",
    timezone: "America/Toronto",
    language: "zh",
    modules: ["daily", "tasks", "schedule"],
    todayModel: "test-model",
    chatModel: "test-model",
    todayMaxTokens: null,
    chatMaxTokens: null,
    todayKey: "",
    chatKey: "",
    provider: "https://ai.example/v1",
  };
}
reset();
const put = (kind: string, value: any, id = value.id) =>
  rows.set(kind + "/" + id, { kind, id, rev: ++cursor, value });
class Fail extends Error {
  constructor(
    public status: number,
    message: string,
    public more = {},
  ) {
    super(message);
  }
}
const providerFailure = () =>
  new Fail(502, "AI provider request failed", why ?? {});
const log = (event: string, device: string) =>
  audit.unshift({ at: Date.now(), event, device });
const shown = () => {
  const { todayKey, chatKey, ai, ...rest } = config;
  return {
    ...rest,
    ...(ai && { ai: publicAI() }),
    todayKeySet: !!todayKey,
    chatKeySet: !!chatKey,
  };
};
/** Saved keys are only ever reported as set. */
const publicAI = () => ({
  ...config.ai,
  providers: config.ai.providers.map(({ key, ...p }: any) => ({
    ...p,
    keySet: !!key,
  })),
});
const mime: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain",
};

createServer(async (req, res) => {
  const url = new URL(req.url!, "http://localhost");
  if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/test/")) {
    if (down) return void req.socket.destroy();
    if (release && url.pathname === "/sw.js") {
      const script = readFileSync(join(dist, "sw.js"), "utf8")
        .replace(
          /const release = .*?;/,
          "const release = " + JSON.stringify(release.version) + ";",
        )
        .replace('"nook-" +', '"nook-test-' + release.version + '-" +')
        .replace(
          '"/icon.svg"',
          release.broken ? '"/bad-asset.svg"' : '"/icon.svg"',
        );
      res.setHeader("Content-Type", "text/javascript");
      return res.end(script);
    }
    if (url.pathname === "/bad-asset.svg") {
      res.writeHead(503);
      return res.end();
    }
    let file = join(dist, normalize(url.pathname));
    if (url.pathname === "/" || !existsSync(file))
      file = join(dist, "index.html");
    res.setHeader(
      "Content-Type",
      mime[extname(file)] ?? "application/octet-stream",
    );
    if (/\.(html|js|css|svg)$/.test(file)) {
      res.setHeader("Content-Encoding", "gzip");
      return void createReadStream(file).pipe(createGzip()).pipe(res);
    }
    return void createReadStream(file).pipe(res);
  }
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  const path = url.pathname.replace("/api/v1", "");
  const send = (status: number, data: any) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  if (path.startsWith("/test/")) {
    if (path === "/test/reset") reset();
    if (path === "/test/release") release = body;
    if (path === "/test/seed")
      for (const [kind, list] of Object.entries(seed(Date.now())))
        for (const v of list) put(kind, v);
    if (path === "/test/put") put(body.kind, body.value, body.id);
    if (path === "/test/brief") ((brief = body), (config.todayEnabled = true));
    if (path === "/test/down") down = body.down;
    if (path === "/test/slow") slow = body.ms;
    if (path === "/test/refuse") refuse = body.status;
    if (path === "/test/chat") ((chatFails = body.fails), (why = body.why));
    if (path === "/test/config")
      for (const [k, v] of Object.entries(body))
        if (v === "absent") delete config[k];
        else config[k] = v;
    if (path === "/test/ai") {
      if (body.ai) config.ai = body.ai;
      if (body.rounds) rounds = body.rounds;
    }
    if (path === "/test/approve")
      for (const r of requests.values()) r.role = body.role;
    if (path === "/test/device") {
      const d = {
        id: randomUUID(),
        name: "Test",
        role: "admin",
        temporary: false,
        expires: Date.now() + 9e9,
        lastSeen: Date.now(),
        ...body,
      };
      devices.set(d.id, d);
      res.setHeader(
        "Set-Cookie",
        `session=${d.id}; Path=/; HttpOnly; SameSite=Strict`,
      );
    }
    return send(200, {
      rows: [...rows.values()],
      calls,
      config,
      configs,
      asked,
      requests: [...requests.values()],
      devices: [...devices.values()],
    });
  }
  if (down) return void req.socket.destroy();
  if (slow) await new Promise((r) => setTimeout(r, slow));
  if (refuse) return send(refuse, { error: "refused" });
  const post = req.method === "POST";
  calls.push(`${req.method} ${path}${url.search}`);
  const sid = /session=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
  const me = sid ? devices.get(sid) : undefined;
  const session = (d: Dev) => ({
    id: d.id,
    name: d.name,
    role: d.role,
    temporary: d.temporary,
    workspace,
    expires: d.expires,
    todayEnabled: config.todayEnabled,
  });
  try {
    if (
      post &&
      (req.headers["x-nook"] !== "1" ||
        !req.headers["content-type"]?.startsWith("application/json"))
    )
      throw new Fail(415, "bad request");
    if (path === "/pair/start") {
      if (body.invite && !invites.delete(body.invite))
        throw new Fail(403, "invite expired");
      const r = {
        id: randomUUID(),
        secret: randomUUID(),
        code: String(10000000 + Math.floor(Math.random() * 89999999)),
        name: body.name,
        temporary: !!body.temporary,
        expires: Date.now() + 120000,
      };
      requests.set(r.id, r);
      return send(200, {
        id: r.id,
        secret: r.secret,
        code: r.code,
        expires: r.expires,
      });
    }
    if (path === "/pair/claim") {
      const r = requests.get(body.id);
      if (!r || r.secret !== body.secret)
        throw new Fail(410, "pairing expired");
      if (!r.role) return send(200, { pending: true });
      requests.delete(r.id);
      const d = {
        id: r.id,
        name: r.name,
        role: r.role,
        temporary: r.temporary,
        expires: Date.now() + (r.temporary ? 8 * 3600e3 : 90 * 864e5),
        lastSeen: Date.now(),
      };
      devices.set(d.id, d);
      log("login", d.id);
      res.setHeader(
        "Set-Cookie",
        `session=${d.id}; Path=/; HttpOnly; SameSite=Strict`,
      );
      return send(200, session(d));
    }
    if (!me) throw new Fail(401, "authentication required");
    if (path === "/session") return send(200, session(me));
    if (path === "/logout") {
      devices.delete(me.id);
      res.setHeader("Set-Cookie", "session=; Path=/; Max-Age=0");
      return send(200, { ok: true });
    }
    if (path === "/sync" && !post) {
      const since = Number(url.searchParams.get("since"));
      return send(200, {
        workspace,
        cursor,
        records: [...rows.values()]
          .filter(
            (r) =>
              r.rev > since &&
              (r.kind !== "chats" || url.searchParams.get("chats") === "1"),
          )
          .sort((a, b) => a.rev - b.rev),
      });
    }
    if (post && me.role === "read") throw new Fail(403, "Forbidden");
    if (path === "/sync") {
      if (body.workspace !== workspace)
        throw new Fail(409, "Workspace mismatch");
      const at = (c: any) => rows.get(c.kind + "/" + c.id);
      const stale = body.changes.filter(
        (c: any) => (at(c)?.rev ?? 0) !== c.base,
      );
      if (stale.length)
        throw new Fail(409, "conflict", {
          records: stale.flatMap((c: any) => at(c) ?? []),
        });
      return send(200, {
        records: body.changes.map(
          (c: any) => (put(c.kind, c.value, c.id), at(c)),
        ),
        cursor,
      });
    }
    if (path === "/today") {
      if (post && chatFails) throw providerFailure();
      if (post)
        brief = {
          text: "先收尾首页文案，再处理昨天到期的滤芯。\n14:00 与印刷厂通话。",
          at: Date.now(),
        };
      return send(200, brief);
    }
    if (path === "/ai" && config.ai) return send(200, publicAI());
    if (path === "/ai/stream" && post && config.ai) {
      if (body.revision !== config.ai.revision)
        throw new Fail(409, "AI configuration changed");
      asked.push(body);
      const round = rounds.shift() ?? { text: "Done." };
      const say = (delta: object, finish_reason: string | null = null) =>
        res.write(
          `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
        );
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const word of round.text?.match(/\S+\s*/g) ?? []) {
        say({ content: word });
        await new Promise((r) => setTimeout(r, 15));
      }
      if (round.hold) return;
      round.calls?.forEach((c, index) =>
        say({
          tool_calls: [
            {
              index,
              id: randomUUID(),
              type: "function",
              function: { name: c.name, arguments: JSON.stringify(c.args) },
            },
          ],
        }),
      );
      say({}, round.calls ? "tool_calls" : "stop");
      res.write("data: [DONE]\n\n");
      return void res.end();
    }
    if (path === "/chat") {
      await new Promise((r) => setTimeout(r, 300));
      if (chatFails) throw providerFailure();
      return send(200, {
        text:
          `**${body.messages.length}** ` +
          body.messages.at(-1).content +
          "\n\n<img src=x onerror=alert(1)>\n\n- [ ] one\n- [x] two",
      });
    }
    if (me.role !== "admin" || me.temporary)
      throw new Fail(403, "administrator required");
    if (path === "/pair/invite") {
      const token = randomUUID() + "abcdefg";
      invites.add(token);
      return send(200, {
        url: `http://${req.headers.host}/#invite=${token}`,
        expires: Date.now() + 120000,
      });
    }
    if (path === "/admin/pending")
      return send(200, {
        requests: [...requests.values()]
          .filter((r) => !r.role)
          .map(({ id, name, temporary, expires }) => ({
            id,
            name,
            temporary,
            expires,
          })),
      });
    if (path === "/admin/approve") {
      const r = requests.get(body.id);
      if (r?.code !== body.code || (r.temporary && body.role === "admin"))
        throw new Fail(400, "wrong code");
      r.role = body.role;
      log("approve", me.id);
      return send(200, { ok: true });
    }
    if (path === "/admin/deny")
      return (requests.delete(body.id), send(200, { ok: true }));
    if (path === "/admin/devices")
      return send(200, { devices: [...devices.values()] });
    if (path === "/admin/revoke")
      return (
        devices.delete(body.id),
        log("revoke", me.id),
        send(200, { ok: true })
      );
    if (path === "/admin/audit") return send(200, { events: audit });
    if (path === "/admin/backup")
      return (log("backup", me.id), send(200, { ok: true }));
    if (path === "/admin/config") {
      if (post) {
        if (body.ai && body.ai.revision !== config.ai?.revision)
          throw new Fail(409, "AI configuration changed");
        for (const [k, v] of Object.entries(body))
          if (
            !(k in config) ||
            (k.endsWith("MaxTokens") &&
              v !== null &&
              !(Number.isSafeInteger(v) && (v as number) > 0))
          )
            throw new Fail(400, "Invalid " + k);
        configs.push(structuredClone(body));
        if (body.ai) {
          for (const p of body.ai.providers)
            p.key ??= config.ai.providers.find((x: any) => x.id === p.id)?.key;
          body.ai.revision = randomUUID();
        }
        Object.assign(config, body);
      }
      return send(200, shown());
    }
    throw new Fail(404, "not found");
  } catch (e: any) {
    send(e.status ?? 500, { error: e.message, ...e.more });
  }
}).listen(port, "127.0.0.1", () => console.log("mock on " + port));
