import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

test("mobile WebKit can sign in, receive a QR capture and review a draft", async ({ page, browser }) => {
  await page.goto("http://localhost:8080");
  await page.locator("#sign-in").getByLabel("Username or email", {exact:true}).fill(process.env.PILOT_USERNAME);
  await page.locator("#sign-in").getByLabel("Password", { exact: true }).fill(process.env.PILOT_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", {name:"Log meals",exact:true}).click();
  await page.getByRole("button", {name:"Camera Capture a meal"}).click();
  await page.getByRole("button", {name:"Phone via temporary QR code"}).click();
  await page.getByText("Use your phone camera", { exact: true }).click();
  await page.getByRole("button", { name: "Create phone capture code" }).click();
  const link = page.getByRole("link", { name: "Open phone capture link" });
  await expect(link).toBeVisible();
  const phone = await browser.newContext();
  try {
    const camera = await phone.newPage();
    await camera.goto(await link.getAttribute("href"));
    await camera.getByLabel("Meal photo").setInputFiles(fileURLToPath(new URL("../public/icon-192.png", import.meta.url)));
    await camera.getByRole("button", {name:"Send photo"}).click();
    await expect(camera.getByText("Photo sent.", { exact: false })).toBeVisible();
    await expect(page.getByRole("img",{name:"Photo received from your phone"})).toBeVisible();
    await page.getByRole("button", {name:"Review phone photo draft"}).click({timeout:15000});
    await expect(page.getByLabel("Food", { exact: true })).toHaveValue("Meal photo");
    await expect.poll(()=>page.getByRole("img",{name:"Uploaded meal photo preview"}).evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  } finally {
    await phone.close();
  }
  await page.locator(".profile-menu > summary").click();
  await page.getByRole("button", {name:"Sign out"}).click();
  await expect(page.getByRole("heading", {name:"Sign in"})).toBeVisible();
});
