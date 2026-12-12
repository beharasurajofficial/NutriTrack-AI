import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

test("renders the heading and sign-in without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("http://localhost:8080");
    await expect(page.getByRole("heading", { name: "NutriTrack AI" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pilot sign-in" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("loads only the public entry script and session probe when signed out", async ({ page, request }) => {
  const scripts = [];
  const apiPaths = [];
  page.on("request", (entry) => {
    const path = new URL(entry.url()).pathname;
    if (entry.resourceType() === "script" && path.startsWith("/assets/")) scripts.push(path);
    if (path.startsWith("/api/v1/")) apiPaths.push(path);
  });
  const sessionResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/session");
  const document = await page.goto("http://localhost:8080");
  const session = await sessionResponse;
  expect(await session.json()).toEqual({ authenticated: false });
  expect(apiPaths).toEqual(["/api/v1/session"]);
  expect(scripts).toHaveLength(1);
  const stylesheet = await page.locator('link[rel="stylesheet"]').getAttribute("href");
  for (const assetPath of [...scripts, stylesheet]) {
    const response = await request.get(new URL(assetPath, page.url()).href);
    expect(response.ok()).toBeTruthy();
    const cache = response.headers()["cache-control"];
    expect(cache).toContain("public");
    expect(cache).toContain("immutable");
    expect(cache).toContain("max-age=31536000");
  }
  expect(document.headers()["cache-control"]).toContain("no-store");
  expect(session.headers()["cache-control"]).toContain("no-store");
});

test("confirms a photo draft, records fitness, and keeps user data out of offline caches", async ({ page, context }) => {
  await page.goto("http://localhost:8080");
  await page.getByLabel("Username").fill(process.env.PILOT_USERNAME);
  await page.locator("#sign-in").getByLabel("Password").fill(process.env.PILOT_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await page.getByLabel("Meal photo").setInputFiles(
    fileURLToPath(new URL("../public/icon-192.png", import.meta.url))
  );
  await page.getByRole("button", { name: "Estimate meal" }).click();
  await expect(page.getByLabel("Food", { exact: true })).toHaveValue("Meal photo");
  await expect(page.getByRole("listitem")).toHaveCount(0);
  await page.getByLabel("Food", { exact: true }).fill("Dal and rice");
  await page.getByLabel("Calories (kcal)").fill("230.5");
  await page.getByRole("button", { name: "Confirm meal" }).click();
  await expect(page.getByText("Dal and rice · 230.5 kcal")).toBeVisible();

  await page.getByLabel("Activity", { exact: true }).fill("Walking");
  await page.getByLabel("Duration (minutes)").fill("30");
  await page.getByRole("button", { name: "Log workout" }).click();
  await expect(page.getByText("Walking · 30 min")).toBeVisible();
  await page.getByLabel("Body weight (kg)").fill("70.25");
  await page.getByRole("button", { name: "Log weight" }).click();
  await expect(page.getByText("70.25 kg")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Walking · 30 min")).toBeVisible();
  await expect(page.getByText("70.25 kg")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const cachedPaths = await page.evaluate(async () => {
    const cache = await caches.open("nutritrack-offline-v1");
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cachedPaths).toEqual(["/offline.html"]);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Pilot sign-in" })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await expect(page.getByText("Dal and rice")).toHaveCount(0);
});
