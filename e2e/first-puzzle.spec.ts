import { expect, test, type Page } from "@playwright/test";

// A beginner on a small phone, from the front page through a miss, its solution and the next puzzle.
test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

const onScreen = async (page: Page, what: ReturnType<Page["locator"]>) => {
  await expect(what).toBeVisible();
  const box = (await what.boundingBox())!, bar = (await page.locator(".site-nav").boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(box.y + box.height).toBeLessThanOrEqual(667);
};

for (const lang of ["", "de", "ru"]) test(`just starting: how to move in words, options folded, the board and the next step always on screen ${lang}`, async ({ page }) => {
  await page.goto(`/${lang ? `${lang}/` : ""}more`);
  await page.locator('main a[href$="/otto"]:visible').first().tap();
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await page.goto(`/${lang ? `${lang}/` : ""}puzzles/rated`);
  const board = page.locator("[data-puzzle-id] cg-board"), band = page.getByTestId("puzzle-band");
  await expect(page.getByTestId("puzzle-status")).not.toBeEmpty();
  await onScreen(page, board);
  await expect(page.getByTestId("calc-toggle")).toBeHidden();
  const box = page.locator("[data-puzzle-id] form input");
  if (!lang) {
    await expect(page.getByLabel("Tap a piece, then a square. Or type your move:")).toBeVisible();
    await expect(page.getByText("2+ moves")).toBeHidden();
    await expect(page.getByTestId("puzzle-rating")).not.toContainText("provisional");
  }
  // the puzzle is a random one: any legal one-step move of the player's own will do
  const id = await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id");
  const sides = (await page.getByTestId("puzzle-position").textContent())!.split(". "); // White's pieces, then Black's
  const own = sides[(await page.locator("[data-puzzle-id] .cg-wrap.orientation-black").count()) ? 1 : 0].match(/[a-h][1-8]/g)!;
  const steps = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (const uci of own.flatMap((q) => steps.map(([f, r]) => q + String.fromCharCode(q.charCodeAt(0) + f) + (Number(q[1]) + r))).filter((u) => /^([a-h][1-8]){2}$/.test(u))) {
    if (await band.getByRole("button").count()) break;
    await box.fill(uci, { timeout: 2000 }).catch(() => {}); // gone once the puzzle is over
    await box.press("Enter", { timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(150);
  }
  const next = band.locator("button.bg-plate");
  await onScreen(page, next);
  // two lines fit above the buttons: the engine's "That takes your queen." comes a moment later
  const words = (await page.getByTestId("puzzle-status").boundingBox())!;
  expect((await next.boundingBox())!.y - words.y).toBeGreaterThanOrEqual(56);
  await onScreen(page, board);
  await expect(box).toHaveCount(0); // no dead move box under the result
  const show = band.getByRole("button").nth(1);
  if (await show.count()) { // the king move may have been the answer
    await show.tap();
    await expect(page.getByTestId("puzzle-solution")).toBeVisible();
    await onScreen(page, board);
    await onScreen(page, next);
  }
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await next.tap();
  await expect(page.locator("[data-puzzle-id]")).not.toHaveAttribute("data-puzzle-id", id!);
  await onScreen(page, board);
});

for (const lang of ["", "de", "ru", "es"]) test(`stuck: the solution is one tap away, counts as a miss, and leads on ${lang}`, async ({ page }) => {
  await page.goto(`/${lang ? `${lang}/` : ""}more`);
  const start = page.locator('main a[href$="/otto"]:visible').first();
  const size = (await start.boundingBox())!; // a full-width button, not a word in the small print
  expect(size.height).toBeGreaterThanOrEqual(44);
  expect(size.width).toBeGreaterThan(300);
  await start.tap();
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await page.goto(`/${lang ? `${lang}/` : ""}puzzles/rated`);
  await expect(page.getByTestId("puzzle-status")).not.toBeEmpty();
  const board = page.locator("[data-puzzle-id] cg-board"), id = await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id");
  const show = page.getByTestId("give-up");
  await onScreen(page, show);
  await show.tap();
  await expect(page.getByTestId("puzzle-solution")).toBeVisible();
  await expect(page.getByTestId("puzzle-rating")).toContainText("(-");
  await expect(show).toHaveCount(0);
  await onScreen(page, board);
  const next = page.getByTestId("puzzle-band").locator("button.bg-plate");
  await onScreen(page, next);
  await next.tap();
  await expect(page.locator("[data-puzzle-id]")).not.toHaveAttribute("data-puzzle-id", id!);
  await onScreen(page, board);
});
