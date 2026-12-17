import { expect, test } from "@playwright/test";

const pages = [
  "",
  "work/",
  "work/agentforge/",
  "resume/",
  "playground/",
  "playground/pathfinding/",
  "playground/neural-network/",
  "playground/swarm-invaders/",
  "contact/",
];

for (const locale of ["en", "it", "es"]) {
  for (const path of pages) {
    test(`${locale}/${path} renders without errors`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const res = await page.goto(`/${locale}/${path}`);
      expect(res?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("h1").first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}

test("language switch keeps the current page", async ({ page, isMobile }) => {
  await page.goto("/en/resume/");
  if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("a[data-lang-switch]:visible").first().click();
  await expect(page).toHaveURL(/\/it\/resume\/$/);
});

test("the home page turns into a platformer and back", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/en/");
  await page.locator("[data-play-page]").click();
  await expect(page.locator(".pp-canvas")).toHaveCount(1);
  await expect(page.locator(".pp-count")).toHaveText(/^0 \/ \d+ commits$/);
  await expect(page.locator("html")).toHaveClass(/pp-playing/);
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(400);
  await page.keyboard.up("ArrowRight");
  await page.locator(".pp-quit").click();
  await expect(page.locator(".pp-canvas")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveClass(/pp-playing/);
  expect(errors).toEqual([]);
});

test("the header Play button on another page opens the game on home", async ({ page }) => {
  await page.goto("/en/resume/");
  await page.locator("[data-play-page]").click();
  await expect(page).toHaveURL(/\/en\/$/);
  await expect(page.locator(".pp-canvas")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".pp-canvas")).toHaveCount(0);
});

test("falling off the bottom of the page costs a life", async ({ page }) => {
  await page.goto("/en/");
  await page.locator("[data-play-page]").click();
  await expect(page.locator(".pp-lives i")).toHaveCount(3);
  await expect(page.locator(".pp-level .pp-long")).toHaveText("Level 1 of 5");
  await page.keyboard.down("ArrowDown");
  await expect(page.locator(".pp-lives i.lost")).toHaveCount(1, { timeout: 15_000 });
  await page.keyboard.up("ArrowDown");
  await expect(page.locator(".pp-toast")).toHaveText("You fell off the page.");
});

test("a run carries over to the next page with more commits", async ({ page }) => {
  await page.goto("/en/");
  await page.evaluate(() =>
    sessionStorage.setItem(
      "iava:pp:carry",
      JSON.stringify({ level: 1, lives: 2, elapsed: 3000, at: Date.now() }),
    ),
  );
  await page.goto("/en/work/");
  await expect(page.locator(".pp-level .pp-long")).toHaveText("Level 2 of 5");
  await expect(page.locator(".pp-count")).toHaveText("0 / 12 commits");
  await expect(page.locator(".pp-lives i.lost")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".pp-canvas")).toHaveCount(0);
});

test("the switcher offers all three languages", async ({ page, isMobile }) => {
  await page.goto("/it/work/");
  if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
  await page.locator('a[data-lang-switch][hreflang="es"]:visible').click();
  await expect(page).toHaveURL(/\/es\/work\/$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
});

test.describe("device language", () => {
  test.use({ locale: "it-IT" });
  test.beforeEach(async ({ page }) => {
    // Behave like a real visitor: the redirect skips automated browsers.
    await page.addInitScript(() =>
      Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }),
    );
  });

  test("an Italian device lands on the Italian page", async ({ page }) => {
    await page.goto("/en/resume/");
    await expect(page).toHaveURL(/\/it\/resume\/$/);
  });

  test("a language picked in the switcher wins over the device", async ({ page, isMobile }) => {
    await page.goto("/it/work/");
    if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
    await page.locator('a[data-lang-switch][hreflang="es"]:visible').click();
    await expect(page).toHaveURL(/\/es\/work\/$/);
    await page.goto("/en/contact/");
    await expect(page).toHaveURL(/\/es\/contact\/$/);
  });
});

test("project shots open full size and close with Escape", async ({ page }) => {
  await page.goto("/en/work/codeguessr/");
  const shots = page.locator("a[data-zoom]");
  await expect(shots).toHaveCount(3);
  await shots.first().click();
  await expect(page.locator("dialog.viewer")).toHaveAttribute("open", "");
  await expect(page.locator(".viewer-img")).toHaveAttribute("alt", /missions/);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.viewer")).not.toHaveAttribute("open");
});
