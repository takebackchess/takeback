import { test, expect } from "@playwright/test";

test("another tab upgrading the database closes it here and offers a reload", async ({ page }) => {
  await page.goto("/games");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === "blindspot"))).toBe(true);
  // what a newer Takeback in another tab does; it only succeeds if this tab lets go of the database
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("blindspot", 10_000);
    req.onsuccess = () => { req.result.close(); resolve(); };
    req.onerror = () => reject(req.error);
  }));
  await expect(page.getByRole("alert").filter({ hasText: "Takeback was updated in another tab. Reload to continue." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
});
