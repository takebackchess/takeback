import { chromium, expect, test, type Page } from "@playwright/test";

// Text at 200% on a phone (260) and a phone held sideways (273).

const PAGES = ["/", "/otto", "/more", "/overview", "/games", "/puzzles", "/profile", "/plan", "/learn", "/masters", "/guide", "/openings", "/blindfold", "/memory", "/settings", "/import", "/wall", "/puzzles/endgames", "/puzzles/judge", "/puzzles/rated"];

/** Words cut into pieces: no hyphen, and on three lines or with a single letter alone. */
const torn = (page: Page) => page.evaluate(() => {
  const out: string[] = [], g = document.createRange(), main = [...document.querySelectorAll("main")].find((m) => m.offsetParent);
  const w = document.createTreeWalker(main ?? document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const n = w.currentNode as Text, e = n.parentElement!;
    if (!e.offsetParent || e.closest('.sr-only, svg, .cg-wrap, [aria-hidden="true"]')) continue;
    for (const m of n.data.matchAll(/(?<!\p{L})\p{L}{5,12}(?!\p{L})/gu)) {
      const lines: { top: number; n: number }[] = [];
      for (let i = m.index; i < m.index + m[0].length; i++) {
        g.setStart(n, i); g.setEnd(n, i + 1);
        const top = g.getBoundingClientRect().top;
        if (!lines.length || Math.abs(lines.at(-1)!.top - top) > 6) lines.push({ top, n: 1 }); else lines.at(-1)!.n++;
      }
      if (lines.length > 2 || (lines.length === 2 && lines.some((l) => l.n < 2))) out.push(m[0]);
    }
  }
  return out;
});

for (const lang of ["", "/de"]) {
  test(`at 200% text no page is wider than the phone, and no word is torn (260)${lang}`, async ({ baseURL }) => {
    test.setTimeout(90_000);
    // the browser's own text size, as a phone's settings change it: media queries in rem follow it too
    const browser = await chromium.launch({ args: ["--blink-settings=defaultFontSize=32"] });
    try {
      const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
      for (const path of PAGES) {
        await page.goto(lang + path);
        await expect(page.locator("main h1:visible").first()).toBeVisible();
        await page.waitForTimeout(300);
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} is too wide by`).toBeLessThanOrEqual(0);
        expect.soft(await torn(page), `${path} tears`).toEqual([]);
        expect.soft(await page.locator(".site-nav").evaluate((n) => getComputedStyle(n).position), "the bar scrolls away").toBe("static");
      }
    } finally { await browser.close(); }
  });
}

test("at 200% text the memory trainer's pieces stay six in a row (301)", async ({ baseURL }) => {
  const browser = await chromium.launch({ args: ["--blink-settings=defaultFontSize=32"] });
  try {
    const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    await page.goto("/memory");
    await page.getByRole("button", { name: /^Start/ }).first().click();
    await page.getByRole("button", { name: "I'm ready" }).click();
    const king = page.getByRole("button", { name: "White king" });
    await expect(king).toBeVisible();
    expect((await king.boundingBox())!.width).toBeLessThan(70);
  } finally { await browser.close(); }
});

test.describe("a phone held sideways (273)", () => {
  for (const size of [{ width: 844, height: 390 }, { width: 667, height: 375 }]) {
    test.describe(`${size.width}x${size.height}`, () => {
      test.use({ viewport: size, hasTouch: true, isMobile: true });
      for (const path of ["/puzzles/rated", "/openings/play", "/openings/basics", "/blindfold/board"]) {
        test(`the whole board is on the screen, its words beside it: ${path}`, async ({ page }) => {
          await page.goto(path);
          const board = page.locator(".board-frame:visible, .board-side [role=grid]:visible").first();
          await expect(board).toBeVisible();
          // the waiting board gives way to the real one: measure again until it stands
          await expect(async () => {
            const box = (await board.boundingBox({ timeout: 1000 }))!;
            expect(box.height).toBeLessThanOrEqual(size.height - 30);
            expect(box.height).toBeGreaterThan(230);
            expect(box.width).toBeLessThan(size.width * 0.6);
          }).toPass({ timeout: 8000 });
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        });
      }

      test("a run's clock and score stay on the screen beside the board (302), and the next board starts whole (303)", async ({ page }) => {
        const board = page.locator(".board-frame:visible").first();
        await page.goto("/puzzles/storm");
        await page.getByRole("button", { name: "Start" }).click();
        await board.evaluate((b) => b.scrollIntoView({ block: "start" }));
        for (const id of ["run-clock", "run-score"]) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 0.95 });
        const right = await board.evaluate((b) => b.getBoundingClientRect().right);
        expect(await page.getByTestId("run-clock").evaluate((e) => e.getBoundingClientRect().left)).toBeGreaterThan(right);

        await page.goto("/puzzles/rated");
        await page.getByRole("button", { name: "Show solution" }).click();
        const next = page.getByRole("button", { name: /^Next/ }).last();
        await expect(next).toBeVisible();
        await page.evaluate(() => scrollTo(0, 400));
        await next.click();
        await expect(page.getByRole("button", { name: "Show solution" })).toBeVisible();
        expect(await board.evaluate((b) => b.getBoundingClientRect().top)).toBeGreaterThanOrEqual(-1);
        await expect.poll(() => board.evaluate((b) => b.getBoundingClientRect().bottom)).toBeLessThanOrEqual(size.height); // the lowest row too
      });

      test("Focus and the solution keep the whole board on the screen", async ({ page }) => {
        await page.goto("/puzzles/rated");
        const board = page.locator(".board-frame:visible").first();
        for (const name of ["Focus", "Show solution"]) {
          await page.getByRole("button", { name, exact: true }).click();
          await board.evaluate((b) => b.scrollIntoView({ block: "start" }));
          expect((await board.boundingBox())!.height).toBeLessThanOrEqual(size.height - 30);
        }
      });
    });
  }
});
