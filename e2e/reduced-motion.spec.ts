import { expect, test, type Page } from "@playwright/test";

test.use({ contextOptions: { reducedMotion: "reduce" } });

/** The pieces of the visible board that do not stand on a square of it. */
const astray = (page: Page) => page.evaluate(() => {
  const board = [...document.querySelectorAll<HTMLElement>("cg-board")].find((e) => e.offsetParent)!;
  const b = board.getBoundingClientRect(), sq = b.width / 8;
  const off = (n: number) => Math.abs(n - Math.round(n)) > 0.08 || n < -0.08 || n > 7.08;
  const pieces = [...board.querySelectorAll<HTMLElement>("piece:not(.ghost)")].filter((e) => e.offsetWidth);
  return { pieces: pieces.length > 0, off: pieces.filter((e) => { const r = e.getBoundingClientRect(); return off((r.left - b.left) / sq) || off((r.top - b.top) / sq); }).length };
});

test("with reduced motion every piece stands on its square, on a phone and after a tablet is turned", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/openings/basics");
  await expect(page.locator("cg-board piece").first()).toBeVisible();
  await page.waitForTimeout(500); // the board settles at its size
  expect(await astray(page)).toEqual({ pieces: true, off: 0 });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(500);
  expect(await astray(page)).toEqual({ pieces: true, off: 0 });
});
