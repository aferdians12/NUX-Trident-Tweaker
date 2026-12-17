// Captures the README preview screenshots (no device data, no personal info).
// Usage: VITE_PLATFORM_TARGET=android npx vite --port 5190   (in another shell)
//        node tools/capture-screenshots.mjs
import { chromium } from "@playwright/test";
import fs from "node:fs";

const BASE = process.env.BASE_URL || "http://localhost:5190";
const OUT = "docs/screenshots";
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  channel: process.env.PW_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
});

async function open(viewport, name) {
  const ctx = await browser.newContext({ viewport, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.getByTestId("connect-trident-modal").waitFor();
  return { ctx, page };
}

// Tablet landscape
{
  const { ctx, page } = await open({ width: 1280, height: 800 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/01-connect.png` });
  await page.getByTestId("connect-modal-dismiss-btn").click();
  await page.getByTestId("signalchain-preset-title").waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/02-editor-tablet.png` });
  await page.getByRole("button", { name: "Open model picker" }).first().click();
  await page.getByTestId("searchable-model-picker").waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/03-model-picker.png` });
  await page.getByRole("button", { name: "Close model picker" }).click();
  await page.getByRole("button", { name: /Tone Match/ }).click();
  await page.getByTestId("guitar-picker-modal").waitFor();
  await page.screenshot({ path: `${OUT}/04-guitar-picker.png` });
  await ctx.close();
}

// Phone portrait
{
  const { ctx, page } = await open({ width: 390, height: 844 });
  await page.getByTestId("connect-modal-dismiss-btn").click();
  await page.getByTestId("signalchain-preset-title").waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/05-editor-phone.png` });
  await page.getByTestId("mobile-presets-btn").click();
  await page.getByTestId("preset-bottom-sheet").waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/06-presets-phone.png` });
  await ctx.close();
}

// Phone landscape
{
  const { ctx, page } = await open({ width: 844, height: 390 });
  await page.getByTestId("connect-modal-dismiss-btn").click();
  await page.getByTestId("signalchain-preset-title").waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/07-editor-phone-landscape.png` });
  await ctx.close();
}

await browser.close();
console.log("Screenshots written to", OUT);
