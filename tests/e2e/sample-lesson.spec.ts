import { expect, test } from "@playwright/test";

test("sample lesson works without an account or API key", async ({ page }) => {
  await page.goto("/demo.html");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("two bits");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const status = page.getByRole("status");
  await page.getByLabel(/Sum 1.*Carry 0/).check();
  await expect(status).toContainText("Try again");
  await page.getByLabel(/Sum 1.*Carry 1/).check();
  await expect(status).toContainText("carry right");
  await page.getByLabel(/Sum 0.*Carry 1/).check();
  await expect(status).toContainText("Correct!");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(status).toContainText("Choose an answer");
  await expect(page.locator("input:checked")).toHaveCount(0);
  await page.locator("summary").click();
  await expect(page.locator("details p")).toBeVisible();
});
