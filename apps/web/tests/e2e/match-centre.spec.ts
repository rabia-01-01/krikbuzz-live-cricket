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

  test("favicon, manifest, and all manifest icons return HTTP 200 with valid formats", async ({ request }) => {
    const faviconRes = await request.get(`${WEB_URL}/favicon.ico`);
    expect(faviconRes.status()).toBe(200);
    const icoBuf = await faviconRes.body();
    expect(icoBuf.length).toBeGreaterThan(22);
    // Valid ICO magic header: 00 00 01 00
    expect(icoBuf[0]).toBe(0x00);
    expect(icoBuf[1]).toBe(0x00);
    expect(icoBuf[2]).toBe(0x01);
    expect(icoBuf[3]).toBe(0x00);

    const manifestRes = await request.get(`${WEB_URL}/manifest.json`);
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe("Krikbuzz Live");
    expect(manifest.short_name).toBe("Krikbuzz");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    for (const icon of manifest.icons) {
      const iconRes = await request.get(`${WEB_URL}${icon.src}`);
      expect(iconRes.status()).toBe(200);
      expect(iconRes.headers()["content-type"]).toContain("image/png");
    }
  });

  test("no browser console errors or 404 resources on home and match centre", async ({ page }) => {
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto(WEB_URL, { waitUntil: "networkidle" });
    await page.goto(`${WEB_URL}/match/demo`, { waitUntil: "networkidle" });

    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test("match centre has no horizontal overflow across responsive viewports", async ({ page }) => {
    for (const width of [360, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${WEB_URL}/match/demo`);
      await expect(page.getByRole("region", { name: /Live scoreboard/i })).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow, `horizontal overflow detected at ${width}px`).toBe(false);
    }
  });

  test("service worker serves HTTP 200 and registers cleanly", async ({ page, request }) => {
    const swRes = await request.get(`${WEB_URL}/sw.js`);
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["content-type"]).toMatch(/javascript/);

    await page.goto(`${WEB_URL}/match/demo`, { waitUntil: "networkidle" });
    const hasRegistration = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const regs = await navigator.serviceWorker.getRegistrations();
      return regs.length > 0;
    });
    expect(hasRegistration).toBe(true);
  });

  test("WebSocket handles pagehide/pageshow BFCache transition cleanly without console errors", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto(`${WEB_URL}/match/demo`, { waitUntil: "networkidle" });
    await expect(page.getByRole("region", { name: /Live scoreboard/i })).toBeVisible();

    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await page.waitForTimeout(1500);

    await expect(page.getByRole("region", { name: /Live scoreboard/i })).toBeVisible();
    await expect(
      page.getByRole("region", { name: /Live scoreboard/i }).getByText(/^Live$/)
    ).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });
});
