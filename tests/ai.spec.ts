import { tools } from "nook-ai-core/ai/operationSchemas";
import { expect, rowsOf, test } from "./kit";

const ai = (over: object = {}) => ({
  revision: "r1",
  modules: ["work", "life", "daily", "notes", "boards", "calendar"],
  routes: { chat: { provider: "one", model: "kimi-k3", effort: "" } },
  providers: [
    {
      id: "one",
      kind: "kimi",
      region: "global",
      name: "Kimi",
      api: "chat",
      base: "https://api.moonshot.ai/v1",
      models: ["kimi-k3"],
      model: "kimi-k3",
      effort: "",
      maxTokens: 0,
      system: "",
      search: false,
      key: "sk-saved",
    },
  ],
  ...over,
});
const two = {
  calls: [
    {
      name: "mutate_nook",
      args: {
        actions: [
          {
            action: "create",
            kind: "task",
            title: "Book a table",
            area: "life",
          },
          {
            action: "create",
            kind: "task",
            title: "Buy flowers",
            area: "life",
          },
        ],
      },
    },
  ],
};
const titles = async (server: any) =>
  (await rowsOf(server, "tasks")).map((r) => r.value?.title);

test.beforeEach(async ({ server, signIn }) => {
  await server.tell("seed");
  await signIn();
});
async function ask(page: any, text: string) {
  await page.goto("/#/ai/new");
  await page.getByLabel("Message").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test("AI changes: nothing is written before a choice, and only the chosen ones are", async ({
  page,
  server,
}) => {
  await server.tell("ai", {
    ai: ai(),
    rounds: [{ text: "Here is the plan.", ...two }, { text: "Saved **one**." }],
  });
  await ask(page, "Plan dinner");
  const review = page.getByRole("group", { name: "Review changes" });
  await expect(review.getByText("Apply 2 changes?")).toBeVisible();
  await expect(page.locator(".answer")).toContainText("Here is the plan.");
  expect(await titles(server)).not.toContain("Book a table");
  await review.locator("summary", { hasText: "Book a table" }).click();
  await expect(review.getByText("Life", { exact: true }).first()).toBeVisible();
  await review.getByRole("checkbox", { name: /Buy flowers/ }).uncheck();
  const apply = review.getByRole("button", { name: "Apply 1", exact: true });
  await expect(apply).toBeInViewport({ ratio: 1 });
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll(".review, .thread")].some(
      (el) => el.scrollWidth > el.clientWidth + 1,
    ),
  );
  expect(wide).toBe(false);
  await apply.click();
  await expect(page.locator(".answer strong")).toHaveText("one");
  await expect(page.getByText("Applied 1 of 2")).toBeVisible();
  const results = page.getByRole("list", { name: "Results" });
  await expect(results.getByRole("listitem")).toHaveText([
    /Create.*Book a table/,
    /Not applied.*Buy flowers/,
  ]);
  await expect.poll(() => titles(server)).toContain("Book a table");
  expect(await titles(server)).not.toContain("Buy flowers");
  // The saved chat still says so.
  await page.reload();
  await expect(page.getByText("Applied 1 of 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await results.getByRole("button", { name: /Book a table/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // A review holds whole records; the saved chat must not.
  await page.goto("/#/settings/sync");
  await page.getByRole("switch", { name: /Sync AI chats/ }).click();
  await expect.poll(async () => (await rowsOf(server, "chats")).length).toBe(1);
  const [{ value }] = await rowsOf(server, "chats");
  expect(value.content).not.toContain('"preview"');
});

test("AI changes: feedback goes back and writes nothing", async ({
  page,
  server,
}) => {
  await server.tell("ai", { ai: ai(), rounds: [two, { text: "Understood." }] });
  await ask(page, "Plan dinner");
  await page.getByRole("button", { name: "Feedback" }).click();
  await page.getByLabel("What to change").fill("Only flowers");
  await page.getByRole("button", { name: "Send feedback" }).click();
  await expect(page.locator(".answer")).toContainText("Understood.");
  await expect(page.getByText("Not applied")).toBeVisible();
  const { asked } = await server.tell("state");
  expect(JSON.stringify(asked[1])).toContain("Only flowers");
  expect(await titles(server)).not.toContain("Buy flowers");
});

test("AI changes: two batches in one answer are both applied", async ({
  page,
  server,
}) => {
  const one = (title: string) => ({
    calls: [
      {
        name: "mutate_nook",
        args: {
          actions: [{ action: "create", kind: "task", title, area: "work" }],
        },
      },
    ],
  });
  await server.tell("ai", {
    ai: ai(),
    rounds: [one("First"), one("Second"), { text: "Both saved." }],
  });
  await ask(page, "Two things");
  for (const title of ["First", "Second"]) {
    const review = page.getByRole("group", { name: "Review changes" });
    await expect(review.locator("summary b")).toHaveText(title);
    await review.getByRole("button", { name: "Apply", exact: true }).click();
  }
  await expect(page.locator(".answer")).toContainText("Both saved.");
  await expect.poll(() => titles(server)).toContain("Second");
});

test("AI: stopping during a review writes nothing and keeps the words", async ({
  page,
  server,
}) => {
  await server.tell("ai", {
    ai: ai(),
    rounds: [{ text: "Here is the plan.", ...two }],
  });
  await ask(page, "Plan dinner");
  await expect(page.getByText("Apply 2 changes?")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  await expect(page.locator(".answer")).toContainText("Here is the plan.");
  await expect(page.getByText("Apply 2 changes?")).toHaveCount(0);
  await expect(page.getByText("Not applied")).toBeVisible();
  // Asking again replaces the broken answer.
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".answer")).toContainText("Done.");
  await expect(page.locator(".answer")).toHaveCount(1);
  expect(await titles(server)).not.toContain("Book a table");
});

test("AI: an answer appears as it is written, and stopping keeps it", async ({
  page,
  server,
}) => {
  await server.tell("ai", {
    ai: ai(),
    rounds: [{ text: "Half an answer", hold: true }],
  });
  await ask(page, "Tell me");
  await expect(page.locator(".answer")).toContainText("Half an answer");
  await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  await expect(page.locator(".answer")).toContainText("Half an answer");
});

test("AI: files are listed, removable and sent", async ({ page, server }) => {
  await server.tell("ai", { ai: ai(), rounds: [{ text: "Read it." }] });
  await page.goto("/#/ai/new");
  await expect(
    page.getByRole("button", { name: "Attach files" }),
  ).toBeVisible();
  const file = (name: string, text: string) => ({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(text),
  });
  await page
    .locator(".composer input[type=file]")
    .setInputFiles([file("menu.txt", "soup of the day"), file("no.txt", "x")]);
  await page.getByRole("button", { name: "Remove no.txt" }).click();
  await page.getByLabel("Message").fill("What is in it?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".answer")).toContainText("Read it.");
  await expect(page.locator(".asked")).toContainText("menu.txt");
  await expect(page.locator(".asked")).not.toContainText("no.txt");
  const { asked } = await server.tell("state");
  expect(JSON.stringify(asked[0])).toContain("soup of the day");
});

test("device AI settings stay here and narrow what the server allows", async ({
  page,
  server,
}) => {
  await server.tell("ai", {
    ai: ai({ modules: ["life", "notes"] }),
    rounds: [two, { text: "Saved." }],
  });
  await page.goto("/#/settings/device");
  const box = page.locator(".group-box", { hasText: "AI on this device" });
  await expect(box.getByRole("checkbox")).toHaveCount(2);
  await expect(box.getByText("You confirm every change")).toBeVisible();
  await box.getByLabel("Notes").uncheck({ force: true });
  await box.getByRole("tab", { name: "Create" }).click();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(box.getByRole("tab", { name: "Create" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(box.getByLabel("Notes")).not.toBeChecked();
  expect((await server.tell("state")).configs).toEqual([]);
  // New items now save without a review.
  await ask(page, "Plan dinner");
  await expect(page.locator(".answer")).toContainText("Saved.");
  await expect.poll(() => titles(server)).toContain("Buy flowers");
});

test("an older server shows neither files nor AI device settings", async ({
  page,
}) => {
  await page.goto("/#/settings/device");
  await expect(page.getByText("Appearance")).toBeVisible();
  await expect(page.getByText("AI on this device")).toHaveCount(0);
  await page.goto("/#/ai/new");
  await expect(page.getByLabel("Message")).toBeVisible();
  await expect(page.getByRole("button", { name: "Attach files" })).toHaveCount(
    0,
  );
});

test("providers: add one, route to it, and never show a saved key", async ({
  page,
  server,
}) => {
  await server.tell("ai", { ai: ai() });
  await page.goto("/#/settings/ai");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(page.getByLabel("Brief model")).toHaveCount(0);
  await expect(save).toHaveCount(0);
  await page.getByLabel("Add a provider").selectOption("OpenAI");
  const added = page.locator(".service").nth(1);
  await added.getByLabel("API key").fill("sk-new");
  await added.getByLabel("Models, one per line").fill("model-a\nmodel-b");
  await page.getByLabel("Meeting minutes model").selectOption("model-b");
  await page.getByLabel("Meeting minutes effort").selectOption("High");
  await page.getByLabel("Meetings", { exact: true }).check({ force: true });
  await save.click();
  await expect(save).toHaveCount(0);
  const { configs, config } = await server.tell("state");
  expect(configs).toHaveLength(1);
  expect(Object.keys(configs[0])).toEqual(["ai"]);
  const [kept, made] = configs[0].ai.providers;
  expect(configs[0].ai.revision).toBe("r1");
  expect(kept).not.toHaveProperty("key");
  expect(kept).not.toHaveProperty("keySet");
  expect(made).toMatchObject({
    key: "sk-new",
    models: ["model-a", "model-b"],
    model: "model-a",
  });
  expect(configs[0].ai.routes.minutes).toEqual({
    provider: made.id,
    model: "model-b",
    effort: "high",
  });
  expect(configs[0].ai.modules).toContain("meetings");
  expect(config.ai.providers[0].key).toBe("sk-saved");
  expect(await page.content()).not.toContain("sk-new");
});

test("providers: a removed model must be replaced, and a new region drops the key", async ({
  page,
  server,
}) => {
  await server.tell("ai", { ai: ai() });
  await page.goto("/#/settings/ai");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await page.locator(".service summary").click();
  await page.getByLabel("Models, one per line").fill("kimi-next");
  await expect(page.getByText("Choose another model")).toBeVisible();
  await expect(save).toBeDisabled();
  await page
    .getByLabel("Chat model", { exact: true })
    .selectOption("kimi-next");
  await page.getByRole("tab", { name: "China" }).click();
  await expect(page.getByText("No key")).toBeVisible();
  await save.click();
  await expect(save).toHaveCount(0);
  const { configs } = await server.tell("state");
  expect(configs[0].ai.providers[0]).toMatchObject({
    region: "china",
    base: "https://api.moonshot.cn/v1",
    key: "",
  });
});

test("providers: settings changed elsewhere are not overwritten", async ({
  page,
  server,
}) => {
  await server.tell("ai", { ai: ai() });
  await page.goto("/#/settings/ai");
  await page.locator(".service summary").click();
  await page.getByLabel("Provider name").fill("Mine");
  await server.tell("ai", { ai: ai({ revision: "r2", modules: ["notes"] }) });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Changed on another device")).toBeVisible();
  await expect(page.getByLabel("Provider name")).toHaveValue("Mine");
  await page.getByRole("button", { name: "Load latest" }).click();
  await expect(page.locator(".service b")).toHaveText("Kimi");
  expect((await server.tell("state")).configs).toEqual([]);
});

for (const [name, width, height] of [
  ["small phone", 320, 568],
  ["desktop", 1280, 720],
] as const)
  for (const language of ["en", "zh"])
    test(`AI settings and review fit a ${name}, ${language}`, async ({
      page,
      server,
    }, info) => {
      await server.tell("ai", { ai: ai(), rounds: [two] });
      await page.setViewportSize({ width, height });
      await page.goto("/icon.svg");
      await page.evaluate(
        (language) =>
          localStorage.setItem("nook:prefs", JSON.stringify({ language })),
        language,
      );
      const fits = async (what: string) => {
        const wide = await page.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll(".scroll, .panel, .review, .service"),
          ]
            .filter(
              (el) =>
                el.scrollWidth > el.clientWidth + 1 &&
                (el === document.documentElement ||
                  getComputedStyle(el).overflowX !== "visible"),
            )
            .map((el) => `${el.className} ${el.scrollWidth}>${el.clientWidth}`),
        );
        expect(wide, what).toEqual([]);
        await page.screenshot({ path: info.outputPath(what + ".png") });
      };
      await page.goto("/#/settings/device");
      const box = page.locator(".group-box", {
        hasText: language === "zh" ? "本机 AI" : "AI on this device",
      });
      await box.scrollIntoViewIfNeeded();
      await fits("device");
      await page.goto("/#/settings/ai");
      await page.locator(".service summary").click();
      await fits("provider");
      await page.locator(".route").first().scrollIntoViewIfNeeded();
      await fits("routes");
      await page.goto("/#/ai/new");
      await page.locator(".composer textarea").fill("Plan dinner");
      await page.locator(".composer .primary").click();
      await page.locator(".review summary").first().click();
      await fits("review");
    });

const speak = async (page: any, language: string) => {
  await page.goto("/icon.svg");
  await page.evaluate(
    (language: string) =>
      localStorage.setItem("nook:prefs", JSON.stringify({ language })),
    language,
  );
};
for (const language of ["en", "zh"]) {
  test(`every AI tool has a name of its own, ${language}`, async ({
    page,
    server,
  }) => {
    const names = [...tools.map((t) => t.name), "web_search"];
    expect(names).toHaveLength(12);
    const part = (name: string, i: number) => ({
      type: "tool",
      key: String(i),
      name,
      args: "{}",
      state: "done",
    });
    const at = Date.now();
    const chat = {
      id: "tools",
      title: "Tools",
      created: at,
      updated: at,
      msgs: [
        { id: "q", role: "user", at, text: "Hi", parts: [] },
        {
          id: "a",
          role: "assistant",
          at,
          text: "",
          parts: [...names, "future_tool", "constructor"].map(part),
        },
      ],
    };
    await server.tell("put", {
      kind: "chats",
      value: { id: chat.id, content: JSON.stringify(chat) },
    });
    await speak(page, language);
    await page.goto("/#/settings/sync");
    await page
      .getByRole("switch", { name: /Sync AI chats|同步 AI 对话/ })
      .click();
    await page.goto("/#/ai/tools");
    await expect(page.locator(".tool")).toHaveCount(14);
    const shown = await page.locator(".tool").allInnerTexts();
    const generic = language === "zh" ? "使用工具" : "Used a tool";
    expect(shown.slice(12)).toEqual([generic, generic]);
    expect(shown.slice(0, 12)).not.toContain(generic);
    expect(new Set(shown.slice(0, 12)).size).toBe(12);
    expect(shown.join()).not.toMatch(/_/);
    if (language === "zh")
      for (const name of shown) expect(name).toMatch(/[\u4e00-\u9fff]/);
  });

  test(`a new event shows its note once, open or closed, ${language}`, async ({
    page,
    server,
  }) => {
    const note = "时间待定，暂定晚上9点。";
    const more = "地点也还没有确定，等群里通知之后再更新这一条日程。";
    await server.tell("ai", {
      ai: ai(),
      rounds: [
        {
          calls: [
            {
              name: "mutate_nook",
              args: {
                actions: [
                  {
                    action: "create",
                    kind: "schedule",
                    type: "event",
                    day: "2030-01-04",
                    time: "21:00",
                    title: "SportsX",
                    body: note + "\n" + more,
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    await speak(page, language);
    await page.goto("/#/ai/new");
    await page.locator(".composer textarea").fill("SportsX");
    await page.locator(".composer .primary").click();
    const review = page.locator(".review");
    const line = review.locator(".note");
    const once = async () => {
      await expect(line).toBeInViewport({ ratio: 1 });
      await expect(line).toContainText(note);
      const words = await review.innerText();
      expect(words.split(note)).toHaveLength(2);
      return (await line.boundingBox())!.height;
    };
    await expect(review.locator("details")).toHaveAttribute("open", "");
    const open = await once();
    await review.locator("summary").click();
    await expect(review.locator("details")).not.toHaveAttribute("open", "");
    const closed = await once();
    expect(closed).toBeLessThan(32);
    expect(open).toBeGreaterThan(closed * 1.8);
    if (process.env.SHOT)
      await page.screenshot({ path: `${process.env.SHOT}-${language}.png` });
  });
}
