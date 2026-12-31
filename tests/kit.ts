import { test as base, expect, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";

type Server = { url: string; tell(what: string, body?: object): Promise<any> };
export const test = base.extend<
  { server: Server; signIn(over?: object, page?: Page): Promise<string> },
  { host: string }
>({
  host: [
    async ({}, use, info) => {
      const port = 14400 + info.workerIndex;
      const child = spawn(
        process.execPath,
        ["--import", "tsx", "tests/mock.ts", String(port)],
        { stdio: ["ignore", "pipe", "inherit"] },
      );
      const started = await Promise.race([
        once(child.stdout!, "data").then(() => true),
        once(child, "exit").then(() => false),
      ]);
      if (!started) throw new Error(`No mock server on port ${port}`);
      await use(`http://localhost:${port}`);
      child.kill();
    },
    { scope: "worker" },
  ],
  baseURL: async ({ host }, use) => use(host),
  server: async ({ host }, use) => {
    const tell = async (what: string, body: object = {}) =>
      (
        await fetch(`${host}/test/${what}`, {
          method: "POST",
          body: JSON.stringify(body),
        })
      ).json();
    await tell("reset");
    await use({ url: host, tell });
  },
  page: async ({ page }, use) => {
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(String(e.stack)));
    page.on("console", (m) => {
      if (/Content Security Policy/i.test(m.text())) faults.push(m.text());
    });
    await use(page);
    expect(faults).toEqual([]);
  },
  signIn: async ({ server, page }, use) =>
    use(async (over = {}, target = page) => {
      const res = await target
        .context()
        .request.post(server.url + "/test/device", { data: over });
      return /session=([\w-]+)/.exec(res.headers()["set-cookie"])![1];
    }),
});
export { expect };
export const rowsOf = async (server: Server, kind: string) =>
  ((await server.tell("state")).rows as any[]).filter((r) => r.kind === kind);
