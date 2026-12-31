import type { Page } from "@playwright/test";
import { expect, test } from "./kit";

test.use({ isMobile: true });

/**
 * Chromium closes a sheet by itself when the hash is replaced; Safari does not.
 * With popstate kept to Back and Forward, Chromium shows the same fault.
 */
const strict = (page: Page) =>
  page.addInitScript(() => {
    let back = false;
    addEventListener("popstate", (e) => back || e.stopImmediatePropagation(), {
      capture: true,
    });
    for (const name of ["back", "forward", "go"] as const) {
      const real = history[name].bind(history) as (n?: number) => void;
      history[name] = (n?: number) => {
        back = true;
        real(n);
        setTimeout(() => (back = false), 400);
      };
    }
    (window as any).person = (n: number) => history.go(n);
  });
const person = (page: Page, steps: number) =>
  page.evaluate(
    (n) => ((window as any).person ?? ((n: number) => history.go(n)))(n),
    steps,
  );
const open = (page: Page) => page.locator("dialog[open]");
const more = (page: Page) => page.locator(".dock nav button").last();
const option = (page: Page, name: string) =>
  page.locator(".more-grid button", { hasText: name });
const title = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });
const choices = [
  ["Repayments", "loans"],
  ["Whiteboard", "boards"],
  ["AI", "ai"],
  ["Trash", "trash"],
  ["Settings", "settings"],
] as const;

for (const kind of ["any browser", "popstate only for Back"] as const)
  test.describe(kind, () => {
    test.beforeEach(async ({ page, server, signIn }) => {
      if (kind !== "any browser") await strict(page);
      await server.tell("seed");
      await signIn();
      await page.goto("/#/notes");
      await expect(title(page, "Notes")).toBeVisible();
    });

    test("every choice in More opens its page and closes More, again and again", async ({
      page,
    }) => {
      for (const round of [1, 2])
        for (const [name, at] of choices) {
          await more(page).tap();
          await option(page, name).tap();
          await expect(title(page, name), `${name} ${round}`).toBeVisible();
          await expect(open(page)).toHaveCount(0);
          // Where More was is now just the page.
          await page.touchscreen.tap(195, 8);
          await page.waitForTimeout(250);
          await expect(page).toHaveURL(new RegExp(`#/${at}$`));
          await expect(title(page, name)).toBeVisible();
        }
    });

    test("Back returns page by page and never reopens More", async ({
      page,
    }) => {
      for (const [name] of choices.slice(0, 2)) {
        await more(page).tap();
        await option(page, name).tap();
        await expect(title(page, name)).toBeVisible();
        await expect(open(page)).toHaveCount(0);
      }
      await person(page, -1);
      await expect(title(page, "Repayments")).toBeVisible();
      await person(page, -1);
      await expect(title(page, "Notes")).toBeVisible();
      await expect(open(page)).toHaveCount(0);
      await person(page, 1);
      await expect(title(page, "Repayments")).toBeVisible();
      await expect(open(page)).toHaveCount(0);
    });

    test("More goes away by tapping above it, its button, or Back, and stays on the page", async ({
      page,
    }) => {
      const ways = [
        // Twice, as people do: the second must not leave the page.
        async () => {
          await page.touchscreen.tap(195, 60);
          await page.touchscreen.tap(195, 60);
        },
        () => page.getByRole("button", { name: "Close" }).tap(),
        () => person(page, -1),
      ];
      await more(page).tap();
      await option(page, "Trash").tap();
      await expect(title(page, "Trash")).toBeVisible();
      for (const away of [...ways, ...ways]) {
        await expect(open(page)).toHaveCount(0);
        await more(page).tap();
        await expect(option(page, "Trash")).toBeVisible();
        await page.waitForTimeout(350);
        await away();
        await expect(open(page)).toHaveCount(0);
        await page.waitForTimeout(150);
        await expect(page).toHaveURL(/#\/trash$/);
      }
      // The page already open only closes More.
      await more(page).tap();
      await option(page, "Trash").tap();
      await expect(open(page)).toHaveCount(0);
      await expect(page).toHaveURL(/#\/trash$/);
      await page.waitForTimeout(300);
      await person(page, -1);
      await expect(title(page, "Notes")).toBeVisible();
    });

    test("Search takes the place of More, and its result the place of Search", async ({
      page,
    }) => {
      await more(page).tap();
      await option(page, "Search").tap();
      await page
        .getByRole("searchbox", { name: "Search", exact: true })
        .fill("首页改版");
      await page
        .locator(".results button", { hasText: "Whiteboard" })
        .first()
        .tap();
      await expect(page).toHaveURL(/#\/boards\/.+/);
      await expect(open(page)).toHaveCount(0);
      await page.waitForTimeout(300);
      await person(page, -1);
      await expect(title(page, "Notes")).toBeVisible();
      await expect(open(page)).toHaveCount(0);
    });

    test("a sheet with unsaved work is not lost to Back or a tap above it", async ({
      page,
    }) => {
      await page.goto("/#/calendar");
      await page.getByRole("button", { name: "New event" }).tap();
      const sheet = page.getByRole("dialog");
      await sheet.getByLabel("Title").fill("Dentist");
      for (const away of [
        () => person(page, -1),
        () => page.touchscreen.tap(195, 12),
      ]) {
        await away();
        await expect(sheet.getByText("Unsaved changes")).toBeVisible();
        await sheet.getByRole("button", { name: "Keep editing" }).tap();
        await expect(sheet.getByLabel("Title")).toHaveValue("Dentist");
      }
      await person(page, -1);
      await sheet.getByRole("button", { name: "Discard" }).tap();
      await expect(open(page)).toHaveCount(0);
      await expect(page).toHaveURL(/#\/calendar$/);
    });
  });

test("a page whose code is still on its way: More closes at once", async ({
  page,
  server,
  signIn,
}) => {
  await strict(page);
  await signIn();
  const held: (() => void)[] = [];
  let hold = true;
  await page.route(/assets\/(Loans|Search)-/, async (route) => {
    if (hold) await new Promise<void>((yes) => held.push(yes));
    await route.continue();
  });
  await page.goto("/");
  await expect(page.getByText("Nothing due today")).toBeVisible();
  await more(page).tap();
  await option(page, "Repayments").tap();
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
  await expect(open(page)).toHaveCount(0);
  // Search replaces More only once it arrives; the page must stay meanwhile.
  await more(page).tap();
  await option(page, "Search").tap();
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(/#\/loans$/);
  hold = false;
  held.forEach((go) => go());
  await expect(
    page.getByRole("searchbox", { name: "Search", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(350);
  await page.touchscreen.tap(195, 12);
  await expect(open(page)).toHaveCount(0);
  await expect(title(page, "Repayments")).toBeVisible();
  await page.waitForTimeout(200);
  await person(page, -1);
  await expect(page.getByText("Nothing due today")).toBeVisible();
});

test("reloading with More open leaves nothing behind in the history", async ({
  page,
  signIn,
}) => {
  await signIn();
  await page.goto("/#/notes");
  await expect(title(page, "Notes")).toBeVisible();
  await page.locator(".dock nav button").first().tap();
  await expect(page.getByText("Nothing due today")).toBeVisible();
  await more(page).tap();
  await expect(open(page)).toHaveCount(1);
  await page.reload();
  await expect(page.getByText("Nothing due today")).toBeVisible();
  await expect(open(page)).toHaveCount(0);
  await page.goBack();
  await expect(title(page, "Notes")).toBeVisible();
});
