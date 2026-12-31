import { expect, rowsOf, test } from "./kit";

const cached = "傍晚去游泳";
const visit = async (page: any) => {
  await page.goto("/");
  await expect(page.getByText(cached)).toBeVisible();
  await page.waitForTimeout(300);
};

/** Notes whether stored text is ever in the page, however briefly. */
const watch = (page: any) =>
  page.addInitScript((text: string) => {
    (window as any).seen = false;
    new MutationObserver(() => {
      if (document.body?.textContent?.includes(text))
        (window as any).seen = true;
    }).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }, cached);
const seen = (page: any) => page.evaluate(() => (window as any).seen);

test("the page is painted before any code arrives", async ({ page }) => {
  await page.route("**/assets/*.js", () => {});
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator(".gate .brand")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("a known device shows nothing stored until the server has answered", async ({
  page,
  server,
  signIn,
}) => {
  await server.tell("seed");
  await signIn();
  await visit(page);
  const before = (await server.tell("state")).calls.length;
  await server.tell("slow", { ms: 1500 });
  await watch(page);
  await page.reload();
  await expect(page.locator(".gate .brand")).toBeVisible();
  await page.waitForTimeout(900);
  expect(await seen(page)).toBe(false);
  await expect(page.getByText(cached)).toBeVisible();
  const calls = (await server.tell("state")).calls.slice(before);
  // Asked once, early, and before anything else.
  expect(calls[0]).toBe("GET /session");
  expect(calls.filter((c: string) => c === "GET /session")).toHaveLength(1);
});

for (const status of [401, 403])
  test(`a removed device never shows what it stored, even when a ${status} is late`, async ({
    page,
    server,
    signIn,
  }) => {
    await server.tell("seed");
    await signIn();
    await visit(page);
    await server.tell("slow", { ms: 1500 });
    await server.tell("refuse", { status });
    const before = (await server.tell("state")).calls.length;
    await watch(page);
    await page.reload();
    await expect(
      page.getByRole("heading", {
        name: status === 401 ? "Connect this device" : "Can’t reach Nook",
      }),
    ).toBeVisible();
    await page.waitForTimeout(500);
    expect(await seen(page)).toBe(false);
    const calls = (await server.tell("state")).calls.slice(before);
    expect(calls.filter((c: string) => c !== "GET /session")).toEqual([]);
    if (status === 401)
      await expect
        .poll(() =>
          page.evaluate(async () => (await indexedDB.databases()).length),
        )
        .toBe(0);
  });

test("offline, a known device opens at once, and sends nothing before the server knows it", async ({
  page,
  server,
  signIn,
  context,
}) => {
  await server.tell("seed");
  await signIn();
  await visit(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Installing keeps the small Latin font, and leaves the Chinese for later.
  const kept = await page.evaluate(async () =>
    (await (await caches.open("nook-fonts")).keys()).map(
      (r) => new URL(r.url).pathname,
    ),
  );
  expect(kept).toContain("/fonts/Excalifont.woff2");
  expect(kept.length).toBeLessThan(40);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(cached)).toBeVisible({ timeout: 2000 });
  expect(
    await page.evaluate(async () => {
      const faces = await document.fonts.load("16px Excalifont", "Nook");
      return faces.map((f) => f.status);
    }),
  ).toEqual(["loaded"]);
  await page.getByLabel("Add an item").first().fill("Quick one");
  await page.keyboard.press("Enter");
  const before = (await server.tell("state")).calls.length;
  await context.setOffline(false);
  await expect
    .poll(
      async () =>
        (await rowsOf(server, "daily")).some(
          (r) => r.value.title === "Quick one",
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  const calls = (await server.tell("state")).calls.slice(before);
  const asked = calls.indexOf("GET /session");
  expect(asked).toBeGreaterThanOrEqual(0);
  expect(asked).toBeLessThan(calls.findIndex((c: string) => /sync/.test(c)));
});

test("removed while offline: shut out on return, with nothing synced", async ({
  page,
  server,
  signIn,
  context,
}) => {
  await server.tell("seed");
  await signIn();
  await visit(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(cached)).toBeVisible();
  await server.tell("refuse", { status: 401 });
  const before = (await server.tell("state")).calls.length;
  await context.setOffline(false);
  await expect(
    page.getByRole("heading", { name: "Connect this device" }),
  ).toBeVisible({ timeout: 10000 });
  await expect(page.getByText(cached)).toHaveCount(0);
  const calls = (await server.tell("state")).calls.slice(before);
  expect(calls.filter((c: string) => /sync/.test(c))).toEqual([]);
});

test("an expired session and a locked screen show nothing stored", async ({
  page,
  server,
  signIn,
}) => {
  await server.tell("seed");
  await signIn();
  await visit(page);
  await server.tell("slow", { ms: 1500 });
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("nook:session")!);
    localStorage.setItem(
      "nook:session",
      JSON.stringify({ ...s, expires: Date.now() - 1 }),
    );
  });
  await page.reload();
  await page.waitForTimeout(900);
  expect(await page.content()).not.toContain(cached);
  await expect(page.getByText(cached)).toBeVisible();

  await page.evaluate(() =>
    localStorage.setItem(
      "nook:lock",
      JSON.stringify({ salt: "a", hash: "b", minutes: 5 }),
    ),
  );
  await page.reload();
  await expect(page.getByRole("heading", { name: "Locked" })).toBeVisible();
  await page.waitForTimeout(2500);
  expect(await page.content()).not.toContain(cached);
});

test("a first visit says it is loading, not that there is nothing", async ({
  page,
  server,
  signIn,
}) => {
  await server.tell("seed");
  await signIn();
  await server.tell("slow", { ms: 1200 });
  await page.goto("/");
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
  await expect(page.locator(".dock")).toBeVisible();
  await expect(page.getByText("Nothing due today")).toHaveCount(0);
  await expect(page.getByText(cached)).toBeVisible();
});

test("code that fails to arrive is fetched again", async ({ page, signIn }) => {
  await signIn();
  let fails = 2;
  await page.route(/assets\/Loans-/, (route) =>
    fails-- > 0 ? route.abort() : route.continue(),
  );
  await page.goto("/#/loans");
  await expect(
    page.getByRole("button", { name: "New repayment plan" }),
  ).toBeVisible({ timeout: 10000 });
  expect(fails).toBeLessThanOrEqual(0);
});

test("an unreachable server is retried without being asked", async ({
  page,
  server,
  signIn,
}) => {
  await signIn();
  await page.route("**/api/**", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Can’t reach Nook" }),
  ).toBeVisible();
  await page.unroute("**/api/**");
  await expect(page.getByText("Nothing due today")).toBeVisible({
    timeout: 10000,
  });
  expect((await server.tell("state")).calls).toContain("GET /session");
});

test("Chinese handwriting comes in slices, then all of it for offline", async ({
  page,
  server,
  signIn,
}) => {
  await server.tell("seed");
  await signIn();
  const got = new Set<string>();
  page.on("request", (r) => {
    if (r.url().includes("/fonts/NookHand")) got.add(r.url());
  });
  await visit(page);
  await expect.poll(() => got.size).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  expect(got.size).toBeLessThan(40);
  await expect
    .poll(
      () =>
        page.evaluate(
          async () => (await (await caches.open("nook-fonts")).keys()).length,
        ),
      { timeout: 20000 },
    )
    .toBeGreaterThanOrEqual(55);
});
