import { test, expect } from "@playwright/test";

test("page is cross-origin isolated", async ({ page }) => {
  const res = await page.goto("/");
  expect(res?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(res?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});
