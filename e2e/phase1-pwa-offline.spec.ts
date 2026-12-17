import { test, expect } from "@playwright/test";

test.describe("Phase 1: PWA Manifest, Service Worker & Connection Check", () => {
  test("exposes valid PWA manifest, registers SW, and shows Connection check in Settings", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByText("TRIDENT TWEAKER")).toBeVisible();

    // 1. Verify manifest link and contents
    const manifestHref = await page
      .locator('link[rel="manifest"]')
      .getAttribute("href");
    expect(manifestHref).toBe("/manifest.webmanifest");

    const manifestResp = await page.request.get("/manifest.webmanifest");
    expect(manifestResp.ok()).toBe(true);
    const manifest = await manifestResp.json();
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    // 2. Verify service worker registers
    const swRegistered = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg && reg.active);
    });
    expect(swRegistered).toBe(true);

    // 3. Open Settings -> verify Connection check section & Export report
    await page.getByRole("button", { name: /settings/i }).click();
    const section = page.getByTestId("connection-check-section");
    await expect(section).toBeVisible();
    await expect(page.getByTestId("webmidi-status")).toBeVisible();
    await expect(page.getByTestId("sysex-status")).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("export-connection-report-btn").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^trident-connection-report-.*\.json$/);
  });

  test("starts offline in Mock mode from cached app shell", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByText("TRIDENT TWEAKER")).toBeVisible();

    // Wait for SW to activate, then reload once online so SW caches all app-shell JS/CSS
    await page.evaluate(async () => {
      if ("serviceWorker" in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await page.reload({ waitUntil: "networkidle" });

    // Go offline and reload
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });

    await expect(page.getByText("TRIDENT TWEAKER")).toBeVisible();
    // Mock mode presets should still load offline
    await expect(page.getByTestId("topbar-slot-label")).toHaveText("01A");
    await expect(page.getByTestId("signalchain-preset-title")).not.toHaveText(/Loading\.\.\./);
    await context.setOffline(false);
  });
});
