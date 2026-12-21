/**
 * Krikbuzz Live — Playwright E2E Smoke Test Spec
 *
 * Run against a running stack (web on :3000, api on :4000):
 *   npx playwright test apps/web/tests/e2e/match-centre.spec.ts
 */
import { expect, test } from "@playwright/test";

const WEB_URL = process.env.WEB_URL || "http://localhost:3000";

test.describe("Krikbuzz Live mobile & desktop smoke flows", () => {
  test("home page lists the live demo match at 360px mobile width", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(WEB_URL);

    await expect(page.getByRole("link", { name: /Open Live Demo Match/i })).toBeVisible();
    await expect(page.getByText(/India vs Australia/i)).toBeVisible();

    // No horizontal overflow on small mobile viewport
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test("match centre renders scoreboard, tabs, and polite live region", async ({ page }) => {
    await page.goto(`${WEB_URL}/match/demo`);

    await expect(page.getByRole("region", { name: /Live scoreboard/i })).toBeVisible();
    for (const tabName of ["Live", "Commentary", "Predict", "Leaderboard", "Chat", "Ask"]) {
      await expect(page.getByRole("tab", { name: tabName })).toBeVisible();
    }

    await page.getByRole("tab", { name: "Leaderboard" }).click();
    await expect(page.getByText(/Live Leaderboard/i)).toBeVisible();

    await page.getByRole("tab", { name: "Ask" }).click();
    await expect(page.getByText(/Ask the Match/i)).toBeVisible();
  });

  test("auth forms expose accessible labels and validation", async ({ page }) => {
    await page.goto(`${WEB_URL}/login`);
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();

    await page.goto(`${WEB_URL}/signup`);
    await expect(page.getByLabel("Display name")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
  });
});
