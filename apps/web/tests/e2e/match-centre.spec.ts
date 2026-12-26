/**
 * Krikbuzz Live — Playwright E2E Smoke & Accessibility Test Suite
 *
 * Run against a live stack (web on :3000, api on :4000):
 *   npm run test:e2e
 */
import { expect, test } from "@playwright/test";

const WEB_URL = process.env.WEB_URL || "http://localhost:3000";

test.describe("Krikbuzz Live complete match-centre E2E", () => {
  test("home page lists demo match without horizontal overflow at 360px mobile width", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(WEB_URL);

    await expect(page.getByRole("link", { name: /Open Live Demo Match/i })).toBeVisible();
    await expect(page.getByText(/India vs Australia/i)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test("match centre renders scoreboard, demo badge, all 6 tabs, keyboard nav, and live region", async ({ page }) => {
    await page.goto(`${WEB_URL}/match/demo`);

    await expect(page.getByRole("region", { name: /Live scoreboard/i })).toBeVisible();
    await expect(page.getByText(/DEMO SIMULATION/i)).toBeVisible();

    for (const tabName of ["Live", "Commentary", "Predict", "Leaderboard", "Chat", "Ask"]) {
      await expect(page.getByRole("tab", { name: tabName })).toBeVisible();
    }

    // Keyboard navigation focus test across tabs
    const liveTab = page.getByRole("tab", { name: "Live" });
    await liveTab.focus();
    await expect(liveTab).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("tab", { name: "Commentary" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("tab", { name: "Commentary" })).toHaveAttribute("aria-selected", "true");

    // Verify polite screen-reader live region exists
    await expect(page.locator('[aria-live="polite"]').first()).toBeAttached();

    // Switch through remaining sections cleanly
    await page.getByRole("tab", { name: "Leaderboard" }).click();
    await expect(page.getByText(/Live Leaderboard/i)).toBeVisible();

    await page.getByRole("tab", { name: "Ask" }).click();
    await expect(page.getByText(/Ask the Match/i)).toBeVisible();
  });

  test("scoreboard updates live without full page refresh", async ({ page }) => {
    await page.goto(`${WEB_URL}/match/demo`);
    const scoreboard = page.getByRole("region", { name: /Live scoreboard/i });
    await expect(scoreboard).toBeVisible();

    const initialText = await scoreboard.innerText();
    await page.waitForTimeout(4500);
    const updatedText = await scoreboard.innerText();
    expect(updatedText).not.toBe(initialText);
  });

  test("match centre has no horizontal overflow at 360px mobile width", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`${WEB_URL}/match/demo`);
    await expect(page.getByRole("region", { name: /Live scoreboard/i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test("auth forms expose accessible labels", async ({ page }) => {
    await page.goto(`${WEB_URL}/login`);
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();

    await page.goto(`${WEB_URL}/signup`);
    await expect(page.getByLabel("Display name")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
  });
});
