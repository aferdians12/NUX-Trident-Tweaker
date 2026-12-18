import { test, expect } from "@playwright/test";
import path from "path";

const SHOTS_DIR =
  "C:/Users/ahmad/.gemini/antigravity/brain/66e27a53-4cc8-451b-9134-6c01aea58d79/phase5-screenshots";

test.describe("Phase 5: Light Extras Mobile Verification", () => {
  test("captures mobile screenshots with extras enabled and with all extras disabled", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByTestId("connect-modal-dismiss-btn").click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByTestId("topbar-slot-label")).toHaveText("01A");
    await expect(page.getByTestId("usb-connecting-banner")).toBeHidden();

    // Open AI Search / Tone Tweaker tab
    await page.getByRole("button", { name: "AI Search" }).click();
    await expect(page.getByText("Loading module...")).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS_DIR, "mobile-tone-tweaker.png") });

    // Open Tone Match tab
    await page.getByRole("button", { name: "Tone Match" }).click();
    await expect(page.getByText("Loading module...")).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS_DIR, "mobile-tone-match.png") });

    // Disable all light extras in Settings -> verify editor works cleanly
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByLabel("Tone Tweaker").uncheck();
    await page.getByLabel("GuitarGate").uncheck();
    await page.getByLabel("Match Tone (Lite)").uncheck();
    await page.getByLabel("Patch Share Sheet").uncheck();
    await page.getByRole("button", { name: "OK" }).click();

    await page.getByRole("button", { name: "Editor" }).click();
    await expect(page.getByRole("button", { name: "AI Search" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Tone Match" })).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS_DIR, "mobile-core-only.png") });
  });
});
