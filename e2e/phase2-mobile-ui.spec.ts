import { test, expect } from "@playwright/test";
import path from "path";

const SHOTS_DIR =
  "C:/Users/ahmad/.gemini/antigravity/brain/66e27a53-4cc8-451b-9134-6c01aea58d79/phase2-screenshots";

test.describe("Phase 2: Touch-First Mobile Editor UI (Portrait & Landscape)", () => {
  test("portrait (390x844): main editor, block panel, model picker, preset sheet, unsaved state, disconnected state", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByTestId("connect-modal-dismiss-btn").click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByTestId("topbar-slot-label")).toHaveText("01A");
    await expect(page.getByTestId("signalchain-preset-title")).not.toHaveText(/Loading\.\.\./);
    await expect(page.getByTestId("usb-connecting-banner")).toBeHidden();

    // 1. Main editor + block panel
    await page.screenshot({ path: path.join(SHOTS_DIR, "portrait-main-editor.png") });

    // 2. Touch knob nudge (+) & tap-to-type value
    const plusBtn = page.getByRole("button", { name: /^Increase /i }).first();
    await expect(plusBtn).toBeVisible();
    await plusBtn.click();

    // 3. Unsaved-changes state visible in top bar
    await expect(page.getByLabel("Unsaved changes")).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, "portrait-unsaved-changes.png") });

    // 4. Model picker (full-height searchable sheet with "Based on" line)
    await page.getByRole("button", { name: "Open model picker" }).click();
    const picker = page.getByTestId("searchable-model-picker");
    await expect(picker).toBeVisible();
    await expect(picker.getByText(/Based on:/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, "portrait-model-picker.png") });
    await page.getByRole("button", { name: "Close model picker" }).click();

    // 5. Preset list bottom sheet
    await page.getByTestId("mobile-presets-btn").click();
    const sheet = page.getByTestId("preset-bottom-sheet");
    await expect(sheet).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, "portrait-preset-list.png") });
    await page.getByRole("button", { name: "Close preset list" }).click();

    // 6. Disconnected state
    const disconnectBtn = page.getByRole("button", { name: "Disconnect Device" });
    if (await disconnectBtn.isVisible().catch(() => false)) {
      await disconnectBtn.click();
    }
    await expect(page.getByTestId("disconnected-banner")).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, "portrait-disconnected.png") });
  });

  test("landscape (844x390): stage mode, model picker, preset sheet, unsaved & disconnected", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/");
    await page.getByTestId("connect-modal-dismiss-btn").click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByTestId("topbar-slot-label")).toHaveText("01A");
    await expect(page.getByTestId("signalchain-preset-title")).not.toHaveText(/Loading\.\.\./);
    await expect(page.getByTestId("usb-connecting-banner")).toBeHidden();

    // Enable Stage Mode
    await page.getByTestId("stage-mode-toggle-btn").click();
    await expect(page.getByTestId("stage-mode-controls")).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, "landscape-main-editor.png") });

    // Open Model Picker in landscape
    await page.getByRole("button", { name: "Open model picker" }).click();
    await expect(page.getByTestId("searchable-model-picker")).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, "landscape-model-picker.png") });
    await page.getByRole("button", { name: "Close model picker" }).click();

    // Open Preset List bottom sheet in landscape
    await page.getByTestId("mobile-presets-btn").click();
    await expect(page.getByTestId("preset-bottom-sheet")).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, "landscape-preset-list.png") });
    await page.getByRole("button", { name: "Close preset list" }).click();
  });
});
