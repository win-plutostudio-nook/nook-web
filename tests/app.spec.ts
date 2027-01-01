import { randomUUID } from "node:crypto";
import { expect, rowsOf, test } from "./kit";

test.beforeEach(async ({ server, signIn }) => {
  await server.tell("seed");
  await signIn();
});
const find = async (server: any, kind: string, title: string) =>
  (await rowsOf(server, kind)).find((r) => r.value?.title === title)?.value;

test("daily list: paste, finish, carry forward, make a task", async ({
  page,
  server,
}) => {
  await page.goto("/");
  await page
    .getByLabel("Add an item")
    .first()
    .evaluate((el) => {
      const data = new DataTransfer();
      data.setData("text", "- [ ] one\n2. two\n");
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  await page.getByRole("checkbox", { name: "one" }).click();
  await expect
    .poll(async () => (await find(server, "daily", "one"))?.done)
    .toBeTruthy();
  await page.getByRole("button", { name: "More for two" }).click();
  await page.getByRole("button", { name: "Move to tomorrow" }).click();
  await expect(page.getByText("Moved to tomorrow")).toBeVisible();
  await page.getByRole("tab", { name: "Tomorrow" }).click();
  await expect(
    page.getByRole("button", { name: "two", exact: true }),
  ).toBeVisible();
  // The desktop's own shape: the original moves, a record of it stays behind.
  await expect
    .poll(
      async () =>
        (await rowsOf(server, "daily")).filter((r) => r.value.title === "two")
          .length,
    )
    .toBe(2);
  const [a, b] = (await rowsOf(server, "daily"))
    .filter((r) => r.value.title === "two")
    .map((r) => r.value)
    .sort((x) => (x.forwarded ? -1 : 1));
  expect(a).toMatchObject({ forwarded: b.day, sourceId: b.id });
  await page.getByRole("button", { name: "More for two" }).click();
  await page.getByRole("button", { name: "Add to Kanban, Life" }).click();
  await expect
    .poll(() => find(server, "tasks", "two"))
    .toMatchObject({
      area: "life",
      stage: "todo",
      priority: 2,
      files: [],
      reminders: [],
    });
});

test("tasks: complete with undo, edit in a sheet, Back closes it", async ({
  page,
  server,
}) => {
  await page.goto("/");
  await page.getByRole("checkbox", { name: "Complete 归还图书" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Complete 归还图书" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "归还图书" }).click();
  const sheet = page.getByRole("dialog", { name: "Task" });
  await sheet.getByLabel("Task title").fill("归还三本书");
  await sheet.getByRole("tab", { name: "Doing" }).click();
  await sheet.getByLabel("Due time").fill("");
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect
    .poll(() => find(server, "tasks", "归还三本书"))
    .toMatchObject({ stage: "doing", dateOnly: true, reminders: [] });
});

test("kanban on a phone: stages are pages; add and archive", async ({
  page,
  server,
}) => {
  await page.goto("/#/kanban");
  await page.getByRole("tab", { name: /^Doing/ }).click();
  await expect(page.locator('[data-column="doing"]')).toBeInViewport({
    ratio: 0.8,
  });
  await page.getByRole("button", { name: "Add to Doing" }).click();
  await page.getByPlaceholder("Task title").fill("Call the printer");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => find(server, "tasks", "Call the printer"))
    .toMatchObject({ stage: "doing", area: "work" });
  await page.getByRole("tab", { name: /^Done/ }).click();
  await page.getByRole("button", { name: "Archive all" }).click();
  await expect
    .poll(async () => (await find(server, "tasks", "导出图标素材")).archived)
    .toBeTruthy();
});

test.describe("with a mouse", () => {
  test.use({ hasTouch: false, viewport: { width: 1240, height: 798 } });
  test("kanban on a desktop: drag a card to another stage", async ({
    page,
    server,
  }) => {
    await page.goto("/#/kanban");
    await page
      .locator(".card", { hasText: "更新设计系统的色板" })
      .dragTo(page.locator('[data-column="hold"]'));
    await expect
      .poll(
        async () => (await find(server, "tasks", "更新设计系统的色板")).stage,
      )
      .toBe("hold");
  });
});

test("notes: write, tick a box in place, attach and preview a picture", async ({
  page,
  server,
}) => {
  await page.goto("/#/notes");
  await page
    .getByLabel("New note")
    .fill("Packing\n\n- [ ] charger\n- [ ] passport");
  await page.getByRole("button", { name: "Save note" }).click();
  await page.locator(".note-list button", { hasText: "Packing" }).click();
  await page.getByRole("checkbox", { name: "passport" }).click();
  const body = async () =>
    (await rowsOf(server, "notes")).find((r) =>
      r.value.body.startsWith("Packing"),
    )?.value;
  await expect
    .poll(async () => (await body())?.body)
    .toBe("Packing\n\n- [ ] charger\n- [x] passport");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  await page
    .locator('.note-main input[type="file"]')
    .setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "dot.png" }).click();
  await expect(page.getByRole("img", { name: "dot.png" })).toBeVisible();
  await expect.poll(async () => (await body()).files.length).toBe(1);
  const [file] = await rowsOf(server, "files");
  expect(file.value).toEqual({
    id: (await body()).files[0].id,
    content: png.toString("base64"),
  });
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete file" }).click();
  await expect
    .poll(async () => (await rowsOf(server, "files"))[0].value)
    .toBe(null);
});

test("hostile text stays text", async ({ page, server }) => {
  const seen: string[] = [];
  page.on("request", (r) => seen.push(r.url()));
  page.on("dialog", () => seen.push("dialog"));
  await server.tell("put", {
    kind: "notes",
    value: {
      id: randomUUID(),
      created: 1,
      updated: Date.now() + 1000,
      title: "Hostile",
      pinned: true,
      body: "<img src=x onerror=alert(1)><script>alert(2)</script>\n\n[bad](javascript:alert(3)) [good](https://example.com)\n\n![pixel](https://evil.example/p.png)",
      files: [{ id: "x", name: "a.svg", type: "image/svg+xml", size: 9 }],
    },
  });
  await page.goto("/#/notes");
  await page.locator(".note-list button", { hasText: "Hostile" }).click();
  await expect(page.getByRole("link")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "good" })).toHaveAttribute(
    "rel",
    /noopener noreferrer/,
  );
  await expect(page.locator(".md img, .md script, .files img")).toHaveCount(0);
  expect(
    seen.filter((u) => u === "dialog" || !u.startsWith(server.url)),
  ).toEqual([]);
});

test("calendar: create a repeating reminder, then finish one", async ({
  page,
  server,
}) => {
  await page.goto("/#/calendar");
  await page.getByRole("button", { name: "New event" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("tab", { name: "Reminder" }).click();
  await sheet.getByLabel("Title").fill("Stretch");
  await sheet.getByLabel("Start time").fill("08:00");
  await sheet.getByLabel("Repeat", { exact: true }).selectOption("day");
  await page.goBack();
  await expect(sheet.getByText("Unsaved changes")).toBeVisible();
  await sheet.getByRole("button", { name: "Keep editing" }).click();
  await sheet.getByRole("button", { name: "Create" }).click();
  await expect
    .poll(() => find(server, "schedule", "Stretch"))
    .toMatchObject({
      kind: "reminder",
      time: "08:00",
      minutesBefore: [],
      repeat: { unit: "day", interval: 1 },
    });
  await page.getByRole("checkbox", { name: "Complete Stretch" }).click();
  await expect
    .poll(
      async () => (await find(server, "schedule", "Stretch")).history?.length,
    )
    .toBe(1);
  const row = await find(server, "schedule", "Stretch");
  expect(row.next > row.day).toBe(true);
});

test("repayments: build a plan and record a part payment", async ({
  page,
  server,
}) => {
  await page.goto("/#/loans");
  await page.getByRole("button", { name: "New repayment plan" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Lender").fill("Aspen");
  await sheet.getByLabel("Amount each").fill("120.50");
  await sheet.getByLabel("Months").fill("3");
  await sheet.getByRole("button", { name: "Add installments" }).click();
  await sheet.getByRole("button", { name: "Create" }).click();
  const loan = async () =>
    (await rowsOf(server, "loans")).find((r) => r.value.platform === "Aspen")
      ?.value;
  await expect
    .poll(async () => (await loan())?.installments.map((i: any) => i.amount))
    .toEqual([12050, 12050, 12050]);
  await page.getByRole("button", { name: "Pay Aspen" }).first().click();
  await page.getByLabel("Payment amount").fill("20.5");
  await page.getByRole("button", { name: "Pay part" }).click();
  await expect.poll(async () => (await loan()).installments[0].paid).toBe(2050);
});

test("AI: answers, retries, and stays on this device", async ({
  page,
  server,
}) => {
  await page.goto("/#/ai");
  await page.getByRole("button", { name: "New chat" }).click();
  await server.tell("chat", { fails: true });
  await page.getByLabel("Message").fill("What first?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The AI provider didn’t answer")).toBeVisible();
  await server.tell("chat", { fails: false });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".answer strong")).toHaveText("1");
  await expect(page.locator(".answer img")).toHaveCount(0);
  // Leaving this page once crashed on browsers where scrolling returns a promise.
  await page.goto("/#/settings/sync");
  await page.waitForTimeout(1500);
  expect(await rowsOf(server, "chats")).toEqual([]);
  await page.getByRole("switch", { name: /Sync AI chats/ }).click();
  await expect.poll(async () => (await rowsOf(server, "chats")).length).toBe(1);
  const [{ id, value }] = await rowsOf(server, "chats");
  const chat = JSON.parse(value.content);
  expect(chat.id).toBe(id);
  expect(chat.msgs.map((m: any) => [m.role, m.text])).toEqual([
    ["user", "What first?"],
    ["assistant", ""],
  ]);
  expect(chat.msgs[1].parts[0].type).toBe("text");
  const { calls } = await server.tell("state");
  expect(calls).toContain("GET /sync?since=0&chats=1&meetings=1");
});

test("the same line changed in two places is shown side by side", async ({
  page,
  server,
}) => {
  await page.goto("/#/notes");
  await page.locator(".note-list button", { hasText: "周末采购" }).click();
  const row = (await rowsOf(server, "notes")).find(
    (r) => r.value.title === "周末采购",
  );
  await server.tell("down", { down: true });
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Note text").fill("mine");
  await server.tell("down", { down: false });
  await server.tell("put", {
    kind: "notes",
    value: { ...row.value, body: "theirs" },
  });
  await page
    .getByRole("button", { name: "1 to choose" })
    .click({ timeout: 15000 });
  await expect(page.locator(".versions")).toContainText("mine");
  await expect(page.locator(".versions")).toContainText("theirs");
  await page.getByRole("button", { name: "Keep both" }).click();
  await expect
    .poll(async () =>
      (await rowsOf(server, "notes"))
        .map((r) => r.value.body)
        .filter((b) => /^(mine|theirs)$/.test(b))
        .sort(),
    )
    .toEqual(["mine", "theirs"]);
});

test("trash: restore, and delete for good with its links", async ({
  page,
  server,
}) => {
  await page.goto("/#/notes");
  await page.locator(".note-list button", { hasText: "周五评审" }).click();
  await page.getByRole("button", { name: "Move to trash" }).click();
  await page.goto("/#/trash");
  await page.getByRole("button", { name: /^Delete for good/ }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Empty", { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await find(server, "tasks", "重写首页文案")).noteIds)
    .toEqual([]);
  expect((await rowsOf(server, "notes")).filter((r) => !r.value)).toHaveLength(
    1,
  );
});

test("search opens what it finds, and Back returns", async ({ page }) => {
  await page.goto("/#/kanban");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("searchbox").fill("印刷厂");
  await page.locator(".results button").click();
  await expect(page.getByRole("dialog", { name: "Event" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/kanban/);
});

for (const [name, width, height] of [
  ["small phone", 320, 568],
  ["phone", 390, 844],
  ["phone on its side", 740, 360],
  ["tablet", 820, 1180],
  ["desktop", 1280, 720],
] as const)
  for (const language of ["en", "zh"])
    test(`every page fits a ${name}, ${language}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/icon.svg");
      await page.evaluate(
        (language) =>
          localStorage.setItem("nook:prefs", JSON.stringify({ language })),
        language,
      );
      await page.goto("/");
      for (const at of [
        "today",
        "kanban",
        "calendar",
        "loans",
        "notes",
        "boards",
        "ai",
        "trash",
        "settings",
        "settings/sync",
        "settings/devices",
        "settings/ai",
        "settings/activity",
      ]) {
        await page.goto("/#/" + at);
        await expect(page.locator(".page")).toBeVisible();
        await page.waitForTimeout(60);
        const wide = await page.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll(".view, .scroll, .page, .panel"),
          ]
            // Lists bleed to the screen edge on purpose; only what can scroll or be cut off counts.
            .filter(
              (el) =>
                el.scrollWidth > el.clientWidth + 1 &&
                !el.matches(".columns *") &&
                (el === document.documentElement ||
                  getComputedStyle(el).overflowX !== "visible"),
            )
            .map(
              (el) =>
                el.className + " " + el.scrollWidth + ">" + el.clientWidth,
            ),
        );
        expect(wide, `${at} ${language}`).toEqual([]);
        const title = page.locator(".page h1").first();
        if (width >= 390 && (await title.isVisible()))
          expect(
            // A heading for screen readers only is 1px wide.
            await title.evaluate((el) =>
              el.clientWidth > 2 ? el.scrollWidth - el.clientWidth : 0,
            ),
            `${at} title`,
          ).toBeLessThanOrEqual(1);
      }
    });
