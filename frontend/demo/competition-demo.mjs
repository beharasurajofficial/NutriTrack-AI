import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const output=path.resolve("demo-output");
await mkdir(output,{recursive:true});
const image=await fetch("https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset/imagery/realsense_overhead/dish_1558717604/rgb.png");
if(!image.ok) throw new Error("Nutrition5k sample download failed");
const photo=path.join(output,"apple.png");
await writeFile(photo,Buffer.from(await image.arrayBuffer()));

const browser=await chromium.launch({args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const context=await browser.newContext({viewport:{width:1280,height:720},recordVideo:{dir:output,size:{width:1280,height:720}}});
const page=await context.newPage();
const video=page.video();
const pause=ms=>page.waitForTimeout(ms);
async function caption(text) {
  await page.evaluate(message=>{
    let banner=document.getElementById("demo-caption");
    if(!banner){
      banner=document.createElement("div");banner.id="demo-caption";
      Object.assign(banner.style,{position:"fixed",bottom:"18px",right:"18px",zIndex:"99999",maxWidth:"590px",background:"#123e32",color:"white",padding:"14px 20px",borderRadius:"10px",boxShadow:"0 4px 20px #0003",font:"600 17px system-ui",pointerEvents:"none"});
      document.body.appendChild(banner);
    }
    banner.textContent=message;
  },text);
}

try {
  await page.goto("http://localhost:8080");
  await caption("NutriTrack AI • Local demonstration with synthetic records");
  await pause(3000);
  await page.locator("#sign-in").getByLabel("Username or email",{exact:true}).fill(process.env.PILOT_USERNAME);
  await page.locator("#sign-in").getByLabel("Password",{exact:true}).fill(process.env.PILOT_PASSWORD);
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Meals",exact:true})).toBeVisible();
  await caption("Nutrition • Daily calorie and macro targets"); await pause(3000);
  await page.getByRole("button",{name:"Log meals",exact:true}).click();
  await page.getByRole("button",{name:"Dictate meal description"}).click();
  await expect(page.getByRole("button",{name:"Stop dictation"})).toBeVisible();
  await caption("Dictation • Short recording; local test transcript is simulated"); await pause(1500);
  await page.getByRole("button",{name:"Stop dictation"}).click();
  await expect(page.getByLabel("Describe a meal")).toHaveValue("rice and dal");
  await pause(2000);
  await page.getByRole("button",{name:"Upload photo Choose an image"}).click();
  await page.locator(".capture-panel").getByLabel("Meal photo").setInputFiles(photo);
  await page.getByLabel("Meal details (optional)").fill("Apple");
  await page.getByLabel("Measured total portion (g, optional)").fill("142");
  await caption("Photo capture • Nutrition5k research image (CC BY 4.0) and measured weight"); await pause(2000);
  await page.getByRole("button",{name:"Estimate meal"}).click();
  await expect(page.getByRole("img",{name:"Uploaded meal photo preview"})).toBeVisible({timeout:30000});
  await page.getByLabel("Food",{exact:true}).fill("Apple");
  await page.getByLabel("Calories (kcal)").fill("74");
  await caption("Review and edit the draft before confirming • Model disabled in this local demo"); await pause(2500);
  await page.getByRole("button",{name:"Confirm meal"}).click();
  await expect(page.getByText("Apple · 74 kcal")).toBeVisible();
  await caption("Confirmed meal updates daily intake");await pause(2500);
  await page.getByRole("button",{name:"Fitness",exact:true}).click();
  await page.getByRole("button",{name:"Log workout",exact:true}).click();
  await page.getByLabel("Activity",{exact:true}).fill("Walking");
  await page.getByLabel("Duration (minutes)").fill("30");
  await page.getByRole("button",{name:"Save workout"}).click();
  await expect(page.getByText("Walking · 30 min")).toBeVisible();
  await page.getByLabel("Body weight (kg)").fill("70.25");
  await page.getByRole("button",{name:"Log weight"}).click();
  await expect(page.locator(".weight-current")).toContainText("70.25");
  await caption("Fitness • Workout history, weight-based expenditure and progress");await pause(3000);
  await page.getByRole("button",{name:"Monthly"}).click();
  await expect(page.getByRole("img",{name:"Daily active calories burned bar chart"})).toBeVisible();
  await pause(3000);
  await caption("Java API • Python AI service • PostgreSQL • Sentinel monitoring • AWS");await pause(4000);
} finally {
  await context.close();
  if(video) await video.saveAs(path.join(output,"competition-demo.webm"));
  await browser.close();
}
