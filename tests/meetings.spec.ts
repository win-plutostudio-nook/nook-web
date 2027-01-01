import { randomUUID } from "node:crypto";
import { expect, rowsOf, test } from "./kit";

const now = Date.now();
const line = (at: number, speaker: string, text: string, over = {}) => ({
  id: randomUUID(),
  at,
  speaker,
  text,
  ...over,
});
function records(taskId: string, eventId: string) {
  const base = {
    updated: now,
    mode: "online",
    duration: 2530000,
    speakers: { me: "Me", s1: "Lin" },
    notes: [],
    actions: [],
    lines: [],
    summary: "",
  };
  return [
    {
      ...base,
      id: randomUUID(),
      created: now - 1000,
      title: "Release review",
      eventId,
      summary: "## Decision\n\nShip on the 6th [00:01:28]",
      lines: [
        line(4000, "me", "Recording works now."),
        line(25000, "s1", "悬浮窗周五修好", {
          translation: "The floating window is fixed by Friday",
          target: "en",
        }),
        line(88000, "me", "We ship on the sixth.", { star: true }),
      ],
      notes: [{ id: randomUUID(), at: 25000, text: "Ask for screenshots" }],
      actions: [
        { id: randomUUID(), title: "Linked work", taskId, at: 25000 },
        { id: randomUUID(), title: "Shorten the prompt", owner: "Lin" },
      ],
    },
    {
      ...base,
      id: randomUUID(),
      created: now - 3 * 86400000,
      title: "Design walk",
      lines: [line(1000, "s1", "Make the button larger")],
    },
  ];
}
test.beforeEach(async ({ page, server, signIn }) => {
  await server.tell("seed");
  const [task] = await rowsOf(server, "tasks");
  const event = (await rowsOf(server, "schedule")).find(
    (r) => r.value.kind === "event" && !r.value.deleted,
  );
  for (const value of records(task.id, event.id))
    await server.tell("put", { kind: "meetings", value });
  await signIn();
  await page.goto("/#/meetings");
  await expect(
    page.getByRole("heading", { level: 1, name: "Meetings" }),
  ).toBeVisible();
});

test("search finds a meeting by its words and opens where they are", async ({
  page,
}) => {
  const list = page.locator(".note-list button");
  await expect(list).toHaveCount(2);
  await expect(page.locator(".day-head")).toHaveCount(2);
  await page.getByRole("searchbox").fill("fixed by friday");
  await expect(list).toHaveCount(1);
  await list.first().tap();
  await expect(page.getByRole("tab", { name: "Transcript" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(".said mark")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).tap();
  await expect(list).toHaveCount(1);
});

test("minutes lead to the moment, the task and the event, and nothing here edits or records", async ({
  page,
}) => {
  await page.locator(".note-list button", { hasText: "Release" }).tap();
  const main = page.locator(".note-main");
  await main.locator(".md .moment").tap();
  await expect(main.locator("[data-here]")).toContainText("the sixth");
  await main.getByRole("button", { name: "Marked only" }).tap();
  await expect(main.locator(".said")).toHaveCount(1);
  await page.getByRole("tab", { name: "Notes" }).tap();
  await expect(main).toContainText("Ask for screenshots");
  await expect(main.locator("textarea, input, audio")).toHaveCount(0);
  await page.getByRole("tab", { name: "Minutes" }).tap();
  await main.locator(".meeting-actions button.deed").tap();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Release review" }).tap();
  await expect(sheet).toHaveCount(0);
  await main.locator(".meeting-facts button").tap();
  await expect(
    sheet.getByRole("button", { name: "Release review" }),
  ).toBeVisible();
});
