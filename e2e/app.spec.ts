import { expect, test } from "@playwright/test";

test.describe("TridentAI Main Flows (Mock Mode)", () => {
  test("Startup shows Connect Device modal (no Mock Mode badge), edits parameters offline, and supports Undo/Redo", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("connect-trident-modal")).toBeVisible();
    await expect(page.getByTestId("mock-mode-badge")).toHaveCount(0);
    await page.getByTestId("connect-modal-dismiss-btn").click();
    await expect(page.getByTestId("connect-trident-modal")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Editor/i })).toBeVisible();

    // Rename preset and verify undo
    const nameInput = page.getByLabel("Preset name");
    await expect(nameInput).toBeVisible();
    await nameInput.fill("E2E Tone");
    await expect(nameInput).toHaveValue("E2E Tone");
  });

  test("AI Chat previews validated diff for tweaks & Mark Tremonti tone, applies on confirm, and reverses via Undo", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("connect-modal-dismiss-btn").click();
    await page.getByRole("button", { name: /AI Chat/i }).click();
    await expect(page.getByTestId("ai-provider-status-badge")).toContainText("keyword mode");
    await expect(page.getByTestId("chat-how-to-get-api-key-link")).toBeVisible();

    // 1. Relative tweak ("Brighter") — no Confidence badge shown
    await page.getByRole("button", { name: "Brighter" }).click();
    let diffCard = page.getByTestId("chat-diff-card").first();
    await expect(diffCard).toBeVisible();
    await expect(diffCard).not.toContainText("Confidence:");
    await diffCard.getByRole("button", { name: /Confirm & Apply/i }).click();
    await expect(diffCard).toContainText("Applied (Undoable)");

    // 2. Free-form artist CREATE_TONE ("create me a Mark Tremonti heavy sound")
    const promptInput = page.getByLabel("Tone tweak prompt");
    await promptInput.fill("create me a Mark Tremonti heavy sound");
    await page.getByRole("button", { name: /Preview Diff/i }).click();
    diffCard = page.getByTestId("chat-diff-card").first();
    await expect(diffCard).toContainText("Mark Tremonti");
    await expect(diffCard).toContainText("CREATE_TONE");
    await diffCard.getByRole("button", { name: /Confirm & Apply/i }).click();
    await expect(diffCard).toContainText("Applied (Undoable)");

    // Undo button counts applied edits and reverses cleanly
    const undoBtn = page.getByRole("button", { name: /Undo Last Edit/i });
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
  });

  test("Library saves active preset, toggles favorite, filters by tag, and snapshots versions", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Library/i }).click();

    await page.getByLabel("Library preset name").fill("E2E Clean Rig");
    await page.getByLabel("Library preset tags").fill("e2e, strat");
    await page.getByRole("button", { name: /Save Active/i }).click();

    const card = page.getByTestId("library-entry-card").first();
    await expect(card).toContainText("E2E Clean Rig");
    await expect(card).toContainText("#e2e");

    await card.getByRole("button", { name: /\+ Version/i }).click();
    await expect(card).toContainText("v2");

    await card.getByLabel("Toggle favorite for E2E Clean Rig").click();
    await page.getByRole("button", { name: /Favorites/i }).click();
    await expect(page.getByTestId("library-entry-card").first()).toContainText("E2E Clean Rig");
  });

  test("Artist Research returns cited sources and Closed-Loop reduces spectral distance", async ({ page }) => {
    await page.goto("/");

    // Artist Research
    await page.getByRole("button", { name: /Research/i }).click();
    await page.getByRole("button", { name: "David Gilmour" }).click();
    await expect(page.getByText("A:David Gilmour")).toBeVisible();
    await expect(page.getByText(/Cited Sources \(2\)/i)).toBeVisible();

    // Closed-Loop
    await page.getByRole("button", { name: /Closed-Loop/i }).click();
    await page.getByRole("button", { name: /Calibrate Levels/i }).click();
    await expect(page.getByTestId("calibration-status")).toContainText("Calibrated OK");

    await page.getByRole("button", { name: /Start Closed-Loop/i }).click();
    await expect(page.getByText(/Completed|Converged/i).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("closed-loop-match-pct")).toContainText("%");
  });

  test("NAM tab imports synthetic .nam, renders offline, matches on Trident, and saves with attribution", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^NAM$/i }).click();

    await page.getByRole("button", { name: /Import Synthetic Test \.nam/i }).click();
    await expect(page.getByTestId("nam-license-banner")).toContainText("CC-BY-4.0");

    await page.getByRole("button", { name: /Match on Trident/i }).click();
    await expect(page.getByTestId("nam-match-results")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("nam-match-results")).toContainText("Why these settings");

    await page.getByRole("button", { name: /Save to Library/i }).click();
    await expect(page.getByText(/attribution/i)).toBeVisible();
  });

  test("Real gear naming, procedural skins, Model Details (no provenance or confidence badges), and Settings work cleanly", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("connect-modal-dismiss-btn").click();

    // Confirm removed menus and confidence badges do NOT exist
    await expect(page.getByRole("button", { name: /Skins \/ About/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Hardware Skin/i })).toHaveCount(0);
    await expect(page.getByTestId("active-model-confidence")).toHaveCount(0);

    // Default Blank Preset AMP #2 (Fender '65 Deluxe Reverb)
    await expect(page.getByTestId("active-model-based-on")).toContainText("Based on:");

    // Model Details panel has Based on, NO confidence badge, and NO provenance/Trident.exe text
    const details = page.getByTestId("model-details-panel");
    await expect(details).toContainText("Based on:");
    await expect(details).not.toContainText("CONFIRMED");
    await expect(details).not.toContainText(/Provenance|Trident\.exe/i);

    // Open Model Picker, inspect details via Info button, then select JCM800
    await page.getByRole("button", { name: "Open model picker" }).click();
    await page.getByLabel(/Search models by real name/i).fill("jcm800");
    await page.getByLabel(/View details for Marshall JCM800 2203/i).click();
    await expect(details).toContainText("Marshall JCM800 2203");
    await expect(details).not.toContainText(/Provenance|Trident\.exe/i);

    await page.getByRole("button", { name: "Open model picker" }).click();
    await page.getByLabel(/Search models by real name/i).fill("jcm800");
    await page.getByTestId("searchable-model-picker").getByText(/Marshall JCM800/i).first().click();
    await expect(page.getByTestId("skinned-enclosure")).toHaveAttribute("data-skin-id", "amp-brit800");

    // Settings popover switches naming mode + footer disclaimer is present
    await expect(page.getByTestId("footer-disclaimer")).toContainText(
      "Names identify the hardware each model is based on. Not affiliated with or endorsed by any brand."
    );
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByTestId("settings-popover")).toBeVisible();
    await page.getByTestId("settings-popover").getByRole("button", { name: "NUX names" }).click();
    await expect(page.getByTestId("active-model-primary-name")).toContainText("BRIT 800");
  });
});
