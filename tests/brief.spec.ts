import { expect, test } from "./kit";

const text = [
  "## Today's plan",
  "",
  "**First** · Review the proof.",
  "",
  "| Time | Priority | Place | Plan |",
  "| --- | --- | --- | --- |",
  "| 11:30 | P0 | Printer | Collect the printed pages |",
  "| 13:00 | P1 | Office | Deliver the package |",
  "",
  "- Check the address",
  "- Bring the receipt",
  "",
  "[Directions](https://example.test/route)",
  "",
  "![offline](https://example.test/photo.png) <img src='/unexpected'>",
].join("\n");

test("Today collapses rendered Markdown, with wide tables inside the card even offline", async ({
  page,
  signIn,
  server,
  context,
}) => {
  await signIn();
  await server.tell("brief", { text, at: Date.now() });
  await page.goto("/");
  const brief = page.locator(".brief");
  const more = brief.getByRole("button", { name: "More" });
  const window = brief.locator(".brief-window");
  const table = brief.getByRole("table");
  await expect(
    brief.getByRole("heading", { name: "Today's plan" }),
  ).toBeVisible();
  await expect(brief.locator("strong")).toHaveText("First");
  await expect(brief.locator("img")).toHaveCount(0);
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toHaveAttribute(
    "aria-controls",
    (await window.getAttribute("id")) as string,
  );
  await expect
    .poll(() => window.evaluate((e) => e.clientHeight < e.scrollHeight))
    .toBe(true);
  await more.tap();
  await expect(brief.getByRole("button", { name: "Less" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect
    .poll(() => window.evaluate((e) => e.clientHeight >= e.scrollHeight - 1))
    .toBe(true);
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(
    table.getByRole("cell", { name: "Collect the printed pages" }),
  ).toBeVisible();
  await expect(brief.getByRole("listitem")).toHaveCount(2);
  await expect(brief.getByRole("link", { name: "Directions" })).toHaveAttribute(
    "href",
    "https://example.test/route",
  );
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    await expect
      .poll(() => brief.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
      .toBe(true);
    if (width < 400) {
      const scroller = brief.locator(".md-table");
      await expect
        .poll(() =>
          scroller.evaluate((e) => {
            e.scrollLeft = 80;
            return e.scrollLeft;
          }),
        )
        .toBeGreaterThan(0);
    }
  }
  await brief.getByRole("button", { name: "Less" }).click();
  await expect(more).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await expect(table.getByRole("row")).toHaveCount(3);
});

test("a short read-only brief stays formatted without a disclosure button", async ({
  page,
  signIn,
  server,
}) => {
  await signIn({ role: "read" });
  await server.tell("brief", {
    text: "**午后**\n\n- 取书\n- 还书",
    at: Date.now(),
  });
  await page.goto("/");
  const brief = page.locator(".brief");
  await expect(brief.locator("strong")).toHaveText("午后");
  await expect(brief.getByRole("listitem")).toHaveCount(2);
  await expect(brief.getByRole("button")).toHaveCount(0);
});
