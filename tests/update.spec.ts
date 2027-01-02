import { expect, test } from "./kit";
import pkg from "../package.json" with { type: "json" };
import type { Page } from "@playwright/test";

const { version } = pkg;

async function open(page: Page) {
  await page.goto("/#/settings/device");
  await expect(page.locator(".about")).toContainText("Nook Web v" + version);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

test("manual check, offline failure and retry", async ({
  page,
  signIn,
  context,
}) => {
  await signIn({ role: "read" });
  await open(page);
  const row = page.locator(".about");
  await row.getByRole("button", { name: "Check for updates" }).click();
  await expect(row.getByRole("status")).toHaveText("Up to date");
  await context.setOffline(true);
  await row.getByRole("button").click();
  await expect(row.getByRole("status")).toHaveText("Couldn’t check");
  await context.setOffline(false);
  await row.getByRole("button", { name: "Try again" }).click();
  await expect(row.getByRole("status")).toHaveText("Up to date");
});

test("a failed download keeps the current page, retry offers the installed release before reload", async ({
  page,
  server,
  signIn,
}) => {
  await signIn();
  await open(page);
  const row = page.locator(".about");
  await server.tell("release", { version: "9.7.1", broken: true });
  await row.getByRole("button").click();
  await expect(row.getByRole("status")).toHaveText("Couldn’t check");
  await server.tell("release", { version: "9.7.2" });
  await row.getByRole("button", { name: "Try again" }).click();
  const update = row.getByRole("button", { name: "Update to v9.7.2" });
  await expect(update).toBeVisible();
  await expect(page.locator(".update")).toBeHidden();
  await expect(row).toContainText("Nook Web v" + version);
  await page.evaluate(() => localStorage.setItem("update-test", "kept"));
  await Promise.all([page.waitForEvent("load"), update.click()]);
  await expect(row).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("update-test"))).toBe(
    "kept",
  );
  await expect
    .poll(() => page.evaluate(() => caches.keys()))
    .toEqual(
      expect.arrayContaining([expect.stringContaining("nook-test-9.7.2-")]),
    );
});

test("returning to the app still offers a cached update, including after a reload", async ({
  page,
  server,
  signIn,
}) => {
  await signIn();
  await open(page);
  await server.tell("release", { version: "9.8.0" });
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    page.getByRole("button", { name: "Update to v9.8.0" }),
  ).toBeVisible();
  await page.goto("/#/settings/sync");
  await expect(
    page.getByRole("button", { name: "Update ready" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Update ready" }),
  ).toBeVisible();
  await page.goto("/#/settings/device");
  await expect(
    page.getByRole("button", { name: "Update to v9.8.0" }),
  ).toBeVisible();
});

test("an unreachable server does not mean up to date", async ({
  page,
  server,
  signIn,
}) => {
  await signIn();
  await open(page);
  await server.tell("down", { down: true });
  const row = page.locator(".about");
  await row.getByRole("button").click();
  await expect(row.getByRole("status")).toHaveText("Couldn’t check");
  await server.tell("down", { down: false });
  await row.getByRole("button", { name: "Try again" }).click();
  await expect(row.getByRole("status")).toHaveText("Up to date");
});

test("another tab applying an update does not reload this one", async ({
  page,
  context,
  server,
  signIn,
}) => {
  await signIn();
  await open(page);
  const other = await context.newPage();
  await open(other);
  await server.tell("release", { version: "9.9.0" });
  await page.locator(".about button").click();
  const ready = { name: "Update to v9.9.0" };
  await expect(other.getByRole("button", ready)).toBeVisible();
  await other.evaluate(() => (document.title = "Editing"));
  await Promise.all([
    page.waitForEvent("load"),
    page.getByRole("button", ready).click(),
  ]);
  await expect(other).toHaveTitle("Editing");
  await Promise.all([
    other.waitForEvent("load"),
    other.getByRole("button", ready).click(),
  ]);
  await expect(other).not.toHaveTitle("Editing");
});
