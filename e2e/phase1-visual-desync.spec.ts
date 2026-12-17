import { expect, test } from "@playwright/test";

test.describe("Phase 1 Reproduction: Visual Desync & Draft Name (Mock Mode)", () => {
  test("Repro A: Confirm & Apply generated patch updates AMP/BST models, skins, knobs, and draft name", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("connect-modal-dismiss-btn").click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByTestId("mock-mode-badge")).toContainText("Mock Mode");

    // Baseline slot 0 (01A Glassy Twin -> Fender '65 Twin Reverb, amp-twin)
    await expect(page.getByTestId("active-model-primary-name")).toContainText("Fender '65 Twin Reverb");
    await expect(page.getByTestId("skinned-enclosure")).toHaveAttribute("data-skin-id", "amp-twin");

    // Open AI Chat and generate Mark Tremonti heavy sound
    await page.getByRole("button", { name: /AI Chat/i }).click();
    await page.getByLabel("Tone tweak prompt").fill("create me a Mark Tremonti heavy sound");
    await page.getByRole("button", { name: /Preview Diff/i }).click();

    const diffCard = page.getByTestId("chat-diff-card").first();
    await expect(diffCard).toContainText("Mark Tremonti");
    await diffCard.getByRole("button", { name: /Confirm & Apply/i }).click();
    await expect(diffCard).toContainText("Applied (Undoable)");

    // Return to Editor and check what the USER SEES
    await page.getByRole("button", { name: /^Editor$/i }).click();

    // 1. Draft patch name must follow the generated patch in header, signal chain & preset list
    const nameInput = page.getByLabel("Preset name");
    await expect(nameInput).not.toHaveValue("Glassy Twin");
    await expect(nameInput).toHaveValue(/Tremonti/i);
    await expect(page.getByTestId("topbar-draft-badge")).toBeVisible();
    await expect(page.getByTestId("signalchain-preset-title")).toContainText(/Tremonti/i);
    await expect(page.getByTestId("preset-list-draft-badge")).toBeVisible();

    // 2. AMP skin & model name must reflect Dual Rectifier (not Twin Reverb)
    await expect(page.getByTestId("active-model-primary-name")).toContainText(/Dual Rectifier/i);
    await expect(page.getByTestId("skinned-enclosure")).toHaveAttribute("data-skin-id", "amp-dualrect");

    // 3. Knob slider aria-valuenow & displayed text must reflect applied values
    const gainSlider = page.getByRole("slider", { name: /Gain/i }).first();
    await expect(gainSlider).toBeVisible();
    const gainVal = Number(await gainSlider.getAttribute("aria-valuenow"));
    expect(gainVal).toBeGreaterThanOrEqual(70);

    // 4. Undo restores old name & Twin Reverb skin
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(nameInput).toHaveValue("Glassy Twin");
    await expect(page.getByTestId("active-model-primary-name")).toContainText("Fender '65 Twin Reverb");
    await expect(page.getByTestId("skinned-enclosure")).toHaveAttribute("data-skin-id", "amp-twin");
  });

  test("Repro B: Switching A -> B -> A while inspecting model & rapid 20x switch + unsaved prompt", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("connect-modal-dismiss-btn").click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByTestId("active-model-primary-name")).toContainText("Fender '65 Twin Reverb");

    // Open Model Picker and click Info on Friedman BE-100 (inspecting without selecting)
    await page.getByRole("button", { name: "Open model picker" }).click();
    await page.getByLabel(/Search models by real name/i).fill("friedman");
    await page.getByLabel(/View details for Friedman BE-100/i).click();
    await expect(page.getByTestId("model-details-panel")).toContainText("Friedman BE-100");

    // Switch patch A -> B -> A (01B -> 01A) while AMP panel is open
    await page.getByRole("button", { name: /01B/i }).click();
    await expect(page.getByTestId("active-model-primary-name")).not.toContainText("Fender '65 Twin Reverb");

    // Model Details panel must update to the new patch's AMP, not stay stuck on inspected Friedman BE-100!
    await expect(page.getByTestId("model-details-panel")).not.toContainText("Friedman BE-100");

    // Rapid A/B/A switching 10 times (20 switches total)
    for (let i = 0; i < 10; i++) {
      await page.getByRole("button", { name: /01A/i }).click();
      await page.getByRole("button", { name: /01B/i }).click();
    }
    await page.getByRole("button", { name: /01A/i }).click();
    await expect(page.getByTestId("active-model-primary-name")).toContainText("Fender '65 Twin Reverb");
    await expect(page.getByTestId("skinned-enclosure")).toHaveAttribute("data-skin-id", "amp-twin");

    // Make an edit, switch to 01B -> unsaved [Save] [Discard] [Cancel] dialog appears -> Discard restores cleanly
    await page.getByLabel("Preset name").fill("Unsaved Draft");
    await page.getByRole("button", { name: /01B/i }).click();
    await expect(page.getByTestId("unsaved-switch-dialog")).toBeVisible();
    await page.getByTestId("unsaved-switch-dialog").getByRole("button", { name: "Discard" }).click();
    await expect(page.getByTestId("unsaved-switch-dialog")).toBeHidden();
    await expect(page.getByLabel("Preset name")).not.toHaveValue("Unsaved Draft");
  });
});
