import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// This file runs only in the Chromium project; use deterministic media hardware.
test.use({launchOptions:{args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]}});

async function openMealEntry(page) {
  await page.goto("http://localhost:8080");
  await page.locator("#sign-in").getByLabel("Username or email", {exact:true}).fill(process.env.PILOT_USERNAME);
  await page.locator("#sign-in").getByLabel("Password", {exact:true}).fill(process.env.PILOT_PASSWORD);
  await page.getByRole("button", {name:"Sign in",exact:true}).click();
  const setup = page.getByRole("button", {name:"Skip for now"});
  if (await setup.isVisible()) await setup.click();
  await page.getByRole("button", {name:"Log meals",exact:true}).click();
}

test.describe("device capture with a simulated Chromium camera", () => {
  test("captures a frame, stops the camera, retakes and reviews the draft", async ({page}) => {
    await openMealEntry(page);
    await page.getByRole("button",{name:"Camera Capture a meal"}).click();
    await page.getByRole("button",{name:"Camera on this device"}).click();
    const open=page.getByRole("button",{name:"Open live camera / retake"});
    const video=page.locator("video.camera-preview");
    await open.click();
    await expect.poll(()=>video.evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
    await page.getByRole("button",{name:"Take photo"}).click();
    await expect(page.getByText("Photo ready. Estimate the meal or retake.")).toBeVisible();
    await expect.poll(()=>video.evaluate(v=>v.srcObject===null)).toBe(true);
    await open.click();
    await expect.poll(()=>video.evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
    await page.getByRole("button",{name:"Take photo"}).click();
    await expect(page.getByText("Photo ready. Estimate the meal or retake.")).toBeVisible();
    await page.getByLabel("Measured total portion (g, optional)").fill("100");
    await page.getByRole("button",{name:"Estimate meal"}).click();
    await expect(page.getByRole("heading",{name:"Review meal estimate"})).toBeVisible({timeout:90000});
    await expect(page.getByText("Portion provided: 100 g.",{exact:false})).toBeVisible();
    const preview=page.getByRole("img",{name:"Uploaded meal photo preview"});
    await expect(preview).toBeVisible();
    await expect.poll(()=>preview.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  });
});

test("dictation records simulated microphone audio, transcribes and recovers from provider errors", async ({page}) => {
  await openMealEntry(page);
  const text=page.getByLabel("Describe a meal");
  await text.fill("Lunch:");
  const dictate=page.getByRole("button",{name:"Dictate meal description"});
  await dictate.click();
  await expect(page.getByRole("button",{name:"Stop dictation"})).toBeVisible();
  await page.waitForTimeout(500); // Let the simulated audio device collect a short recording.
  await page.getByRole("button",{name:"Stop dictation"}).click();
  await expect(text).toHaveValue("Lunch: rice and dal",{timeout:15000});
  await page.route("**/api/v1/dictation",route=>route.fulfill({status:503,body:"{}"}));
  await dictate.click();
  await expect(page.getByRole("button",{name:"Stop dictation"})).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByRole("button",{name:"Stop dictation"}).click();
  await expect(page.getByText("Transcription could not finish. Try again or type your description.")).toBeVisible();
  await text.fill("Manual fallback");
  await expect(text).toHaveValue("Manual fallback");
});

test("microphone permission denial offers an actionable retry", async ({page}) => {
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException("Permission denied","NotAllowedError");};
  });
  await openMealEntry(page);
  await page.getByRole("button",{name:"Dictate meal description"}).click();
  await expect(page.getByText("Microphone permission was denied. Allow microphone access and try again.")).toBeVisible();
  await page.getByLabel("Describe a meal").fill("Manual meal");
});

test("camera permission denial leaves the meal photo picker usable", async ({page}) => {
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException("Permission denied","NotAllowedError");};
  });
  await openMealEntry(page);
  await page.getByRole("button",{name:"Camera Capture a meal"}).click();
  await page.getByRole("button",{name:"Camera on this device"}).click();
  await page.getByRole("button",{name:"Open live camera / retake"}).click();
  await expect(page.getByText("Camera unavailable. Use the photo picker instead.")).toBeVisible();
  await expect(page.locator(".capture-panel").getByLabel("Meal photo")).toBeEnabled();
});

test("registers a unique username, verifies email, renews access and deletes the participant", async ({ page, request }) => {
  const email = randomUUID() + "@example.test";
  const password = randomUUID();
  const username = "test_" + randomUUID().replaceAll("-","").slice(0,20);
  const origin = process.env.TEST_ORIGIN || "http://localhost:8080";
  await page.goto(origin);
  await page.locator("#sign-in").getByRole("button", {name:"Create account"}).click();
  const signup = page.locator("#registration");
  await signup.getByLabel("Email").fill(email);
  await signup.getByLabel("Choose a username").fill(username);
  await signup.getByLabel("Password", {exact:true}).fill(password);
  await expect(signup.locator(".eye-closed")).toBeVisible();
  await expect(signup.locator(".eye-open")).toBeHidden();
  await signup.getByRole("button",{name:"Show password"}).click();
  await expect(signup.getByLabel("Password", {exact:true})).toHaveAttribute("type","text");
  await expect(signup.locator(".eye-open")).toBeVisible();
  await expect(signup.locator(".eye-closed")).toBeHidden();
  await signup.getByRole("button",{name:"Hide password"}).click();
  await expect(signup.locator(".eye-closed")).toBeVisible();
  await expect(signup.getByLabel("Password",{exact:true})).toHaveAttribute("type","password");
  await signup.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  const inbox = (process.env.MAILPIT_URL || "http://127.0.0.1:8025") + "/api/v1";
  let message;
  await expect.poll(async () => {
    const result = await (await request.get(inbox + "/messages")).json();
    message = result.messages.find(item => item.To.some(recipient => recipient.Address === email));
    return Boolean(message);
  }).toBe(true);
  const { Text } = await (await request.get(inbox + "/message/" + message.ID)).json();
  await page.goto("about:blank");
  await page.goto(Text.match(/https?:[^\s]+#verify=[\w-]+/)[0]);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page.getByRole("status")).toContainText("Email verified");
  await page.locator("#sign-in").getByLabel("Username or email", {exact:true}).fill(username);
  await page.locator("#sign-in").getByLabel("Password", { exact: true }).fill(password);
  await page.locator("#sign-in").getByRole("button",{name:"Show password"}).click();
  await expect(page.locator("#sign-in .eye-open")).toBeVisible();
  await page.locator("#sign-in").getByRole("button",{name:"Hide password"}).click();
  await expect(page.locator("#sign-in .eye-closed")).toBeVisible();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("1 day streak")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Set up your profile"})).toBeVisible();
  await page.getByRole("button",{name:"Skip for now"}).click();
  await expect(page.getByRole("heading",{name:"Set up your profile"})).toBeHidden();
  await expect(page.getByText("Account security")).toBeHidden();
  await page.locator(".profile-menu > summary").click();
  await expect(page.getByText("Account security")).toBeVisible();
  await expect(page.getByText("Daily calorie target",{exact:true})).toBeVisible();
  await expect(page.getByText("Personal and medical details")).toBeVisible();
  await expect(page.getByText("Nutrition goals and energy settings")).toHaveCount(0);
  await page.getByText("Personal and medical details").click();
  await page.getByLabel("Display name").fill("Fitness participant");
  await page.getByLabel("Age (years)").fill("30");
  await page.getByLabel("Height (cm)").fill("175");
  await page.getByLabel("Energy equation").selectOption("MALE");
  await page.getByLabel("Usual activity level").selectOption("1.2");
  await page.getByLabel("Blood group (optional)").selectOption("O+");
  await page.getByRole("button",{name:"Save personal details"}).click();
  await expect(page.getByText("Personal details saved.")).toBeVisible();
  await page.getByText("Profile photo",{exact:true}).click();
  await page.getByRole("button",{name:"Leaf avatar"}).click();
  await expect(page.getByRole("button",{name:"Leaf avatar"})).toHaveAttribute("aria-pressed","true");
  await page.getByLabel("Upload profile photo").setInputFiles(fileURLToPath(new URL("../public/icon-192.png",import.meta.url)));
  await expect(page.locator(".profile-menu > summary img")).toBeVisible();
  await expect(page.getByRole("link", {name:"Export my data"})).toBeVisible();
  await page.context().clearCookies({ name: "nt_access" });
  await page.reload();
  await expect(page.getByText("1 day streak")).toBeVisible();
  await page.locator(".profile-menu > summary").click();
  await page.getByText("Account security").click();
  await page.getByText("Delete account", { exact: true }).click();
  await page.getByLabel("Confirm current password").fill(password);
  await page.getByLabel("Type DELETE").fill("DELETE");
  await page.getByRole("button", { name: "Permanently delete account" }).click();
  await expect(page.getByRole("status")).toContainText("Account deleted");
});

test("renders the heading and sign-in without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("http://localhost:8080");
    await expect(page.getByRole("heading", { name: "NutriTrack AI" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("pairs an unsigned phone, receives one photo, and rejects redemption replay", async ({ browser, page }) => {
  await page.goto("http://localhost:8080");
  await page.locator("#sign-in").getByLabel("Username or email", {exact:true}).fill(process.env.PILOT_USERNAME);
  await page.locator("#sign-in").getByLabel("Password", {exact:true}).fill(process.env.PILOT_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Use your phone camera", {exact:true})).toBeHidden();
  await page.getByRole("button", {name:"Log meals",exact:true}).click();
  await page.getByRole("button", {name:"Camera Capture a meal"}).click();
  await expect(page.getByRole("button", {name:"Camera on this device"})).toBeVisible();
  await page.getByRole("button", {name:"Camera on this device"}).click();
  await expect(page.getByRole("button", {name:"Open live camera / retake"})).toBeVisible();
  await page.getByRole("button", {name:"Phone via temporary QR code"}).click();
  await page.getByText("Use your phone camera", { exact: true }).click();
  await page.getByRole("button", { name: "Create phone capture code" }).click();
  const link = page.getByRole("link", { name: "Open phone capture link" });
  await expect(link).toBeVisible();
  const url = await link.getAttribute("href");
  const phone = await browser.newContext();
  try {
    const camera = await phone.newPage();
    await camera.goto(url);
    await camera.getByLabel("Meal photo").setInputFiles(
      fileURLToPath(new URL("../public/icon-192.png", import.meta.url))
    );
    expect(new URL(camera.url()).hash).toBe("");
    await camera.getByRole("button", { name: "Send photo" }).click();
    await expect(camera.getByText("Photo sent.", { exact: false })).toBeVisible();
    await expect(page.getByRole("img",{name:"Photo received from your phone"})).toBeVisible();
    await expect.poll(()=>page.getByRole("img",{name:"Photo received from your phone"}).evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Review phone photo draft" }).click();
    await expect(page.getByLabel("Food", { exact: true })).toHaveValue("Meal photo");
  await expect(page.getByRole("img",{name:"Uploaded meal photo preview"})).toBeVisible();
  await expect.poll(()=>page.getByRole("img",{name:"Uploaded meal photo preview"}).evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    await camera.goto(url);
    await expect(camera.getByText("This link expired or was already used.", { exact: false })).toBeVisible();
  } finally {
    await phone.close();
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
  await page.route("**/api/v1/foods/barcodes/3017620422003", (route) => route.fulfill({
    json: { name: "Example spread", kcalPer100: 500, proteinPer100: 5, carbsPer100: 50, fatPer100: 30 },
  }));
  await page.goto("http://localhost:8080");
  await page.locator("#sign-in").getByLabel("Username or email", {exact:true}).fill(process.env.PILOT_USERNAME);
  await page.locator("#sign-in").getByLabel("Password", {exact:true}).fill(process.env.PILOT_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  const history={NUTRITION:[],FITNESS:[]};
  await page.route("**/api/v1/assistant/history?*",route=>route.fulfill({json:history[new URL(route.request().url()).searchParams.get("mode")]}));
  await page.route("**/api/v1/assistant",route=>{
    const {topic,question,date}=route.request().postDataJSON();
    const answer=topic+" reply";
    history[topic].push({id:randomUUID(),logDate:date,createdAt:new Date().toISOString(),question,answer});
    return route.fulfill({json:{answer}});
  });
  const nutrition=page.locator(".header-assistant.nutrition");
  const fitness=page.locator(".header-assistant.fitness");
  await nutrition.locator("summary").click();
  await nutrition.getByLabel("Your question").fill("Nutrition question");
  await nutrition.getByRole("button",{name:"Ask assistant"}).click();
  await expect(nutrition.getByText("NUTRITION reply")).toBeVisible();
  await fitness.locator("summary").click();
  await expect(nutrition.getByText("NUTRITION reply")).toBeHidden();
  await fitness.getByLabel("Your question").fill("Fitness question");
  await fitness.getByRole("button",{name:"Ask assistant"}).click();
  await expect(fitness.getByText("FITNESS reply")).toBeVisible();
  await nutrition.locator("summary").click();
  await expect(nutrition.getByText("NUTRITION reply")).toBeVisible();
  await expect(nutrition.getByText("FITNESS reply")).toHaveCount(0);
  await nutrition.locator("summary").click();
  await expect(page.getByLabel("Describe a meal")).toBeHidden();
  await page.getByRole("button", {name:"Log meals",exact:true}).click();
  await page.getByRole("button", { name: "Dictate meal description" }).click();
  await expect(page.getByRole("button",{name:"Stop dictation"})).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByRole("button",{name:"Stop dictation"}).click();
  await expect(page.getByLabel("Describe a meal")).toHaveValue("rice and dal");
  await page.getByRole("button", {name:"Barcode Packaged food"}).click();
  await page.getByText("Packaged food barcode", { exact: true }).click();
  await page.getByLabel("Barcode number").fill("3017620422003");
  await page.getByRole("button", { name: "Look up barcode" }).click();
  await expect(page.getByText("Example spread")).toBeVisible();
  await page.getByLabel("Portion in the label’s unit (g or mL)").fill("25");
  await page.getByRole("button", { name: "Use product in meal draft" }).click();
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("125");
  await expect(page.getByLabel("Protein (g, optional)")).toHaveValue("1.25");
  await expect(page.getByRole("listitem")).toHaveCount(0);
  await expect(page.getByText("Packaged food draft.", { exact: false })).toBeVisible();

  await page.getByRole("button", {name:"Upload photo Choose an image"}).click();
  await page.getByLabel("Meal details (optional)").fill("");
  await page.locator("#root").getByLabel("Meal photo").setInputFiles(
    fileURLToPath(new URL("../public/icon-192.png", import.meta.url))
  );
  await page.getByRole("button", { name: "Estimate meal" }).click();
  await expect(page.getByLabel("Food", { exact: true })).toHaveValue("Meal photo");
  await expect(page.getByRole("img",{name:"Uploaded meal photo preview"})).toBeVisible();
  await expect.poll(()=>page.getByRole("img",{name:"Uploaded meal photo preview"}).evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("listitem")).toHaveCount(0);
  await page.getByLabel("Food", { exact: true }).fill("Dal and rice");
  await page.getByLabel("Calories (kcal)").fill("230.5");
  await page.getByRole("button", { name: "Confirm meal" }).click();
  await expect(page.getByText("Dal and rice · 230.5 kcal")).toBeVisible();
  await page.getByRole("button", { name: "Edit Dal and rice · 230.5 kcal" }).click();
  await page.getByLabel("Protein (g, optional)").fill("12");
  await page.getByRole("button", { name: "Save meal changes" }).click();
  await expect(page.locator(".macro-card").filter({has:page.getByRole("heading",{name:"Protein",exact:true})}).getByText("12 g",{exact:true})).toBeVisible();

  await page.getByRole("button", {name: "Fitness", exact:true}).click();
  await expect(page.getByRole("heading", {name:"Meals"})).toBeHidden();
  await expect(page.getByLabel("Activity",{exact:true})).toBeHidden();
  await page.getByRole("button",{name:"Log workout",exact:true}).click();
  await page.getByLabel("Activity", { exact: true }).fill("Walking");
  await page.getByLabel("Duration (minutes)").fill("30");
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(page.getByText("Walking · 30 min")).toBeVisible();
  await page.getByLabel("Body weight (kg)").fill("70.25");
  await page.getByRole("button", { name: "Log weight" }).click();
  await expect(page.locator(".weight-current")).toContainText("70.25");
  await expect(page.getByText(/Walking · 30 min · .*active kcal estimated/)).toBeVisible();
  await page.getByRole("button",{name:"Monthly"}).click();
  await expect(page.getByRole("img",{name:"Daily active calories burned bar chart"})).toBeVisible();
  await expect(page.getByRole("img",{name:"Logged body weight line chart"})).toBeVisible();

  await page.reload();
  await expect(page.getByText(/Walking · 30 min/)).toBeVisible();
  await expect(page.locator(".weight-current")).toContainText("70.25");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const cachedPaths = await page.evaluate(async () => {
    const cache = await caches.open("nutritrack-offline-v1");
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cachedPaths).toEqual(["/offline.html"]);
  await page.locator(".profile-menu > summary").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await expect(page.getByText("Dal and rice")).toHaveCount(0);
});
