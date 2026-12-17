import { expect, test } from "@playwright/test";

const pages = ["", "work/", "work/agentforge/", "resume/", "lab/", "contact/"];

for (const locale of ["en", "it"]) {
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
