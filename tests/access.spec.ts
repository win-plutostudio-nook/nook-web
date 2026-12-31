import { expect, rowsOf, test } from "./kit";

test("a phone pairs from an invitation, approved by code on another device", async ({
  page,
  server,
  signIn,
  browser,
}) => {
  await signIn({ name: "Desk" });
  await page.goto("/#/settings/devices");
  await page.getByRole("button", { name: "Show QR" }).click();
  await expect(
    page.getByRole("img", { name: "Invitation QR code" }),
  ).toBeVisible();
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (s: string) => void ((window as any).copied = s),
      },
    }),
  );
  await page.getByRole("button", { name: "Copy link" }).click();
  const link = await page.evaluate(() => (window as any).copied as string);

  const other = await (
    await browser.newContext({ baseURL: server.url, locale: "en-US" })
  ).newPage();
  await other.goto(link);
  // The invitation leaves the address bar at once.
  await expect(
    other.getByRole("heading", { name: "Connect this device" }),
  ).toBeVisible();
  expect(other.url()).toBe(server.url + "/");
  await other.getByLabel("Device name").fill("My phone");
  await other.getByRole("button", { name: "Get pairing code" }).click();
  const code = (await other.locator(".big-code").innerText()).replace(
    /\D/g,
    "",
  );
  expect(code).toHaveLength(8);

  const form = page.locator(".approve");
  await expect(form).toContainText("My phone");
  await form.getByLabel("Pairing code").fill("00000000");
  await form.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/wrong code/)).toBeVisible();
  await form.getByLabel("Pairing code").fill(code);
  await form.getByRole("button", { name: "Approve" }).click();
  await expect(other.getByText("Nothing due today")).toBeVisible();
  await expect(page.locator(".line", { hasText: "My phone" })).toContainText(
    "Can edit",
  );

  await page.getByRole("button", { name: "Remove My phone" }).click();
  await page.getByRole("button", { name: "Remove now" }).click();
  await expect(page.locator(".line", { hasText: "My phone" })).toHaveCount(0);
  await other.goto(server.url + "/#/notes");
  await other.reload();
  await expect(
    other.getByRole("heading", { name: "Connect this device" }),
  ).toBeVisible();
  await other.context().close();
});

test("a temporary device keeps nothing and is never offered admin", async ({
  page,
  server,
  signIn,
  browser,
}) => {
  await server.tell("seed");
  await page.goto("/");
  await page.getByRole("switch", { name: /Temporary/ }).check();
  await page.getByRole("button", { name: "Get pairing code" }).click();
  await expect(page.getByText("First device?")).toHaveCount(0);
  const admin = await (
    await browser.newContext({ baseURL: server.url, locale: "en-US" })
  ).newPage();
  await signIn({}, admin);
  await admin.goto("/#/settings/devices");
  await expect(admin.getByLabel("Access").locator("option")).toHaveText([
    "Can edit",
    "View only",
  ]);
  await admin.context().close();
  await server.tell("approve", { role: "write" });
  await expect(page.getByText("傍晚去游泳")).toBeVisible();
  await page.getByLabel("Add an item").first().fill("From a borrowed phone");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await rowsOf(server, "daily")).length).toBe(6);
  await page.goto("/#/settings/sync");
  const kept = () =>
    page.evaluate(async () => ({
      disks: (await indexedDB.databases()).length,
      keys: Object.keys(localStorage).filter((k) => k !== "nook:epoch"),
      session: sessionStorage.length,
    }));
  expect(await kept()).toEqual({ disks: 0, keys: [], session: 0 });
  // The cookie still signs it in; the rows come from the server again.
  await page.goto("/#/today");
  await page.reload();
  await expect(page.getByText("From a borrowed phone")).toBeVisible();
  expect(await kept()).toEqual({ disks: 0, keys: [], session: 0 });
});

test("edits made offline survive a cold start and arrive later", async ({
  page,
  server,
  signIn,
}) => {
  await server.tell("seed");
  await signIn({ role: "write" });
  await page.goto("/");
  await expect(page.getByText("傍晚去游泳")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByText("傍晚去游泳")).toBeVisible();
  await server.tell("down", { down: true });
  await page.getByLabel("Add an item").first().fill("Written on the train");
  await page.keyboard.press("Enter");
  await expect(page.locator(".dock .sync-state")).toContainText("Offline");
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.getByText("Written on the train")).toBeVisible();
  // Every page works from the cache, including ones not opened before.
  await page.goto("/#/boards");
  await expect(page.getByRole("button", { name: /^首页改版/ })).toBeVisible();
  await server.tell("down", { down: false });
  await expect
    .poll(
      async () =>
        (await rowsOf(server, "daily")).some(
          (r) => r.value.title === "Written on the train",
        ),
      { timeout: 12000 },
    )
    .toBe(true);
  await expect(page.locator(".dock .sync-state")).toHaveCount(0);
  // Nothing from the API is in a cache.
  const cached = await page.evaluate(async () => {
    const out: string[] = [];
    for (const k of await caches.keys())
      for (const r of await (await caches.open(k)).keys())
        out.push(new URL(r.url).pathname);
    return out;
  });
  expect(cached.length).toBeGreaterThan(10);
  expect(cached.filter((x) => x.startsWith("/api"))).toEqual([]);
});

test("revoked with unsent work: hidden at once, sent after pairing again", async ({
  page,
  server,
  signIn,
  context,
}) => {
  await signIn({ role: "write" });
  await page.goto("/");
  await expect(page.getByText("Nothing due today")).toBeVisible();
  await server.tell("down", { down: true });
  await page.getByLabel("Add an item").first().fill("Not sent yet");
  await page.keyboard.press("Enter");
  await expect(page.locator(".dock .sync-state")).toContainText("Offline");
  await context.clearCookies();
  await server.tell("down", { down: false });
  await expect(page.getByText("1 change here never synced")).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByText("Not sent yet")).toHaveCount(0);
  await page.getByRole("button", { name: "Get pairing code" }).click();
  await expect(page.locator(".big-code")).toBeVisible();
  await server.tell("approve", { role: "write" });
  await expect(page.getByText("Not sent yet")).toBeVisible();
  await expect.poll(async () => (await rowsOf(server, "daily")).length).toBe(1);
  expect(
    await page.evaluate(async () => (await indexedDB.databases()).length),
  ).toBe(1);
});

test("signing out clears the cache and every open tab", async ({
  page,
  server,
  signIn,
  context,
}) => {
  await server.tell("seed");
  await signIn();
  await page.goto("/");
  await expect(page.getByText("傍晚去游泳")).toBeVisible();
  const second = await context.newPage();
  await second.goto("/#/notes");
  await expect(second.getByText("周末采购")).toBeVisible();
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Confirm sign out" }).click();
  for (const p of [page, second])
    await expect(
      p.getByRole("heading", { name: "Connect this device" }),
    ).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => (await indexedDB.databases()).length))
    .toBe(0);
  // Signing in on one tab brings the other along, as the same device.
  await page.getByRole("button", { name: "Get pairing code" }).click();
  await expect(page.locator(".big-code")).toBeVisible();
  await server.tell("approve", { role: "write" });
  await expect(page.getByText("Can edit")).toBeVisible();
  await expect(second.getByText("周末采购")).toBeVisible();
});

test("auto-lock hides everything until the PIN, across reloads", async ({
  page,
  server,
  signIn,
}) => {
  await server.tell("seed");
  await signIn();
  await page.goto("/#/settings");
  await page.getByRole("switch", { name: /Auto-lock/ }).click();
  await page.getByLabel("New PIN").fill("2580");
  await page.getByLabel("Repeat PIN").fill("2580");
  await page.getByRole("button", { name: "Turn on" }).click();
  await page.getByRole("button", { name: "Lock now" }).click();
  await expect(page.getByRole("heading", { name: "Locked" })).toBeVisible();
  await page.goto("/#/today");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Locked" })).toBeVisible();
  expect(await page.content()).not.toContain("傍晚去游泳");
  await page.getByLabel("PIN", { exact: true }).fill("1111");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Wrong PIN")).toBeVisible();
  await page.getByLabel("PIN", { exact: true }).fill("2580");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("傍晚去游泳")).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("nook:lock")),
  ).not.toContain("2580");
});

test("a viewer sees everything and changes nothing", async ({
  page,
  server,
  signIn,
}) => {
  await server.tell("seed");
  await signIn({ role: "read" });
  await page.goto("/");
  await expect(page.getByText("傍晚去游泳")).toBeVisible();
  await expect(page.getByLabel("Add an item")).toHaveCount(0);
  await expect(
    page.getByRole("checkbox", { name: "傍晚去游泳" }),
  ).toBeDisabled();
  await page.goto("/#/settings");
  await expect(page.getByRole("tab")).toHaveText([
    "This device",
    "Sync",
    "System",
    "Light",
    "Dark",
    "Handwritten",
    "System",
  ]);
  expect(
    (await server.tell("state")).calls.filter(
      (c: string) => c === "POST /sync",
    ),
  ).toEqual([]);
});

test("model settings save only what changed and never show a key", async ({
  page,
  server,
  signIn,
}) => {
  await signIn();
  await page.goto("/#/settings/ai");
  await page.getByRole("switch", { name: "Write one every day" }).check();
  await page.getByLabel("Repayments").check({ force: true });
  await page.getByLabel("API key").first().fill("sk-secret");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByPlaceholder("Set. Type to replace.")).toBeVisible();
  const { config } = await server.tell("state");
  expect(config).toMatchObject({
    todayEnabled: true,
    todayKey: "sk-secret",
    chatKey: "",
    modules: ["daily", "tasks", "schedule", "loans"],
  });
  expect(await page.content()).not.toContain("sk-secret");
  await page.goto("/#/settings/activity");
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(page.locator(".log")).toContainText("Backed up");
});

test("output limits: blank is the API default, and only a change is sent", async ({
  page,
  server,
  signIn,
}) => {
  await signIn();
  await server.tell("config", { chatMaxTokens: 8192 });
  await page.goto("/#/settings/ai");
  const brief = page.getByLabel("Brief output limit");
  const chat = page.getByLabel("Chat output limit");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(brief).toHaveValue("");
  await expect(brief).toHaveAttribute("placeholder", "API default");
  await expect(chat).toHaveValue("8192");
  for (const [field, text] of [
    [brief, "4096"],
    [chat, ""],
    // No cap of our own: the largest whole number JSON carries exactly is fine.
    [chat, String(Number.MAX_SAFE_INTEGER)],
  ] as const) {
    await field.fill(text);
    await save.click();
    await expect(save).toHaveCount(0);
    await expect(field).toHaveValue(text);
  }
  // Back to what is saved is no change.
  await brief.fill("1");
  await expect(save).toBeVisible();
  await brief.fill("4096");
  await expect(save).toHaveCount(0);
  expect((await server.tell("state")).configs).toEqual([
    { todayMaxTokens: 4096 },
    { chatMaxTokens: null },
    { chatMaxTokens: Number.MAX_SAFE_INTEGER },
  ]);
});

test("an output limit that is no whole number above 0 cannot be saved", async ({
  page,
  server,
  signIn,
}) => {
  await signIn();
  await page.goto("/#/settings/ai");
  const chat = page.getByLabel("Chat output limit");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await page.getByLabel("Brief model").fill("new-model");
  for (const bad of ["0", "-5", "1.5", "1e3", "many", "9007199254740992"]) {
    await chat.fill(bad);
    await expect(chat).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Enter a whole number above 0")).toBeVisible();
    await expect(save, bad).toBeDisabled();
    await chat.press("Enter");
  }
  expect((await server.tell("state")).configs).toEqual([]);
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(chat).toHaveValue("");
  await expect(save).toHaveCount(0);
});

test("a server without output limits shows none and is sent none", async ({
  page,
  server,
  signIn,
}) => {
  await signIn();
  await server.tell("config", {
    todayMaxTokens: "absent",
    chatMaxTokens: "absent",
  });
  await page.goto("/#/settings/ai");
  await page.getByLabel("Brief model").fill("new-model");
  await expect(page.getByText("Output limit")).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  expect((await server.tell("state")).configs).toEqual([
    { todayModel: "new-model" },
  ]);
});

for (const [language, button, told] of [
  ["en", "Refresh brief", "The AI hit its length limit before finishing"],
  ["zh", "重新生成", "AI 的回答超出长度上限，没有写完"],
] as const)
  test(`a brief cut short says so and keeps the old one, ${language}`, async ({
    page,
    server,
    signIn,
  }) => {
    await signIn();
    await server.tell("brief", { text: "Call the printer.", at: Date.now() });
    await server.tell("chat", {
      fails: true,
      why: { aiReason: "output_limit", detail: "sk-secret upstream text" },
    });
    await page.goto("/icon.svg");
    await page.evaluate(
      (language) =>
        localStorage.setItem("nook:prefs", JSON.stringify({ language })),
      language,
    );
    await page.goto("/");
    await expect(page.getByText("Call the printer.")).toBeVisible();
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByText(told)).toBeVisible();
    await expect(page.getByText("Call the printer.")).toBeVisible();
    await expect(page.getByRole("button", { name: button })).toBeEnabled();
    expect(await page.content()).not.toContain("sk-secret");
  });
