import { expect, test } from "@playwright/test";

test("works on a phone-sized screen", async ({ page }) => {
  await page.request.post("/api/reset");
  await page.goto("/");
  await expect(page.getByTestId("client-list")).toHaveText("301, 303, 305");
  // nothing overflows the viewport horizontally except the scrollable key rails
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: /^Room 304/ }).click();
  await expect(page.getByRole("region", { name: "Room 304" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/05-mobile.png", fullPage: true });
});
