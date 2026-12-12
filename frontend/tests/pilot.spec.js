import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

test("confirms a photo draft, records fitness, and keeps user data out of offline caches", async ({ page, context }) => {
  await page.goto("http://localhost:8080");
  await page.getByLabel("Username").fill(process.env.PILOT_USERNAME);
  await page.getByLabel("Password").fill(process.env.PILOT_PASSWORD);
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
