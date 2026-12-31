import { defineConfig } from "@playwright/test";
// Runs the production build. Each worker has its own mock server.
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  workers: 6,
  timeout: 30000,
  expect: { timeout: 6000 },
  use: {
    locale: "en-US",
    timezoneId: "America/Toronto",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
});
