import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  projects: [
    { name: "chromium", testMatch: "**/pilot.spec.js", use: { browserName: "chromium" } },
    { name: "mobile-webkit", testMatch: "**/mobile.spec.js", use: { ...devices["iPhone 13"] } },
  ],
});
