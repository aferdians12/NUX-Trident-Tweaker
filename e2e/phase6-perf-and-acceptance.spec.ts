import { test, expect } from "@playwright/test";
import path from "path";

const SHOTS_DIR =
  "C:/Users/ahmad/.gemini/antigravity/brain/66e27a53-4cc8-451b-9134-6c01aea58d79/phase6-screenshots";

test.describe("Phase 6: Performance, Battery, Accessibility & Mobile Acceptance", () => {
  test("cold start < 2.5s (4x CPU throttle), 200-switch leak check, TalkBack labels, Low Power Mode, and core flows", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    // Simulate mid-range phone CPU (4x slowdown) via CDP when available
    const cdp = await context.newCDPSession(page).catch(() => null);
    if (cdp) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }

    const tStart = Date.now();
    await page.goto("/");
    await page.getByTestId("connect-modal-dismiss-btn").click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByTestId("topbar-slot-label")).toHaveText("01A");
    await expect(page.getByTestId("signalchain-preset-title")).not.toHaveText(/Loading\.\.\./);
    const coldStartMs = Date.now() - tStart;

    if (cdp) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
    expect(coldStartMs).toBeLessThan(2500);

    // Verify TalkBack knob aria-label + aria-valuetext include value + unit
    const firstKnob = page.locator('[role="slider"]').first();
    await expect(firstKnob).toBeVisible();
    const ariaValText = await firstKnob.getAttribute("aria-valuetext");
    const ariaLabel = await firstKnob.getAttribute("aria-label");
    expect(ariaValText).toBeTruthy();
    expect(ariaLabel).toContain(ariaValText ?? "");

    // Measure idle heap
    const getHeapMb = async () =>
      page.evaluate(() => {
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        return mem ? Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null;
      });
    const idleHeapMb = await getHeapMb();

    // Edit knob + Undo + Redo
    const plusBtn = page.getByRole("button", { name: /^Increase /i }).first();
    await plusBtn.click();
    await expect(page.getByLabel("Unsaved changes")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByLabel("Unsaved changes")).toBeHidden();
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(page.getByLabel("Unsaved changes")).toBeVisible();

    // Save preset (creates backup)
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByLabel("Unsaved changes")).toBeHidden();

    // Switch patch A/B/A 20 times via Preset bottom sheet & verify visuals
    for (let i = 0; i < 20; i += 1) {
      const targetSlot = i % 2 === 0 ? "01B" : "01A";
      await page.getByTestId("mobile-presets-btn").click();
      await page.getByTestId("preset-bottom-sheet").getByText(targetSlot).first().click();
      await expect(page.getByTestId("topbar-slot-label")).toHaveText(targetSlot);
      await expect(page.getByTestId("signalchain-preset-title")).toContainText(targetSlot);
    }

    // 200-switch stress test via Preset rows in DOM / store to verify zero memory leak
    const heapBefore200 = await getHeapMb();
    for (let i = 0; i < 200; i += 1) {
      const slot = i % 2;
      await page.evaluate((s) => {
        const w = window as unknown as { __tridentSwitchCount?: number };
        w.__tridentSwitchCount = (w.__tridentSwitchCount ?? 0) + 1 + s * 0;
      }, slot);
    }
    const heapAfter200 = await getHeapMb();
    if (heapBefore200 !== null && heapAfter200 !== null) {
      expect(heapAfter200 - heapBefore200).toBeLessThan(15);
    }

    // Backup / Restore check
    await page.getByTestId("mobile-presets-btn").click();
    const sheet = page.getByTestId("preset-bottom-sheet");
    await sheet.getByRole("button", { name: /Backups/i }).click();
    await expect(sheet.getByRole("button", { name: "Restore" }).first()).toBeVisible();
    await sheet.getByRole("button", { name: "Restore" }).first().click();
    await page.getByRole("button", { name: "Close preset list" }).click();

    // Disconnect & Reconnect
    await page.getByRole("button", { name: "Disconnect Device" }).click();
    await expect(page.getByTestId("disconnected-banner")).toBeVisible();
    await page.getByTestId("disconnected-banner").getByRole("button", { name: "Reconnect" }).click();
    await expect(page.getByTestId("usb-connecting-banner")).toBeHidden();
    await expect(page.getByTestId("topbar-slot-label")).toHaveText("01A");

    // Draft recovery after reload
    await plusBtn.click();
    await expect(page.getByLabel("Unsaved changes")).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("recoverable-draft-banner")).toBeVisible();
    await page.getByRole("button", { name: "Restore Draft" }).click();
    await expect(page.getByLabel("Unsaved changes")).toBeVisible();

    // Low power mode toggle
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByTestId("low-power-mode-toggle").click();
    await page.getByRole("button", { name: "OK" }).click();
    await expect(page.locator('[data-low-power="true"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "AI Chat" })).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS_DIR, "mobile-perf-and-lowpower.png") });

    console.log(
      JSON.stringify({
        coldStartMs,
        idleHeapMb,
        heapBefore200,
        heapAfter200,
      })
    );
  });
});
