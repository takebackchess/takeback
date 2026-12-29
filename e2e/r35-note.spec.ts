import { Chess } from "chess.js";
import { chromium, expect, test, type Locator, type Page } from "@playwright/test";

// Results that can't be stored are said in a note that stays on the screen (components/puzzle/SaveFailed.tsx). It must not lie
// over what you need next: on a phone held sideways (308), and with text twice as large (309).

const full = (page: Page) => page.evaluate(() => {
  const no = () => { throw new DOMException("full", "QuotaExceededError"); };
  IDBObjectStore.prototype.put = no; IDBObjectStore.prototype.add = no;
});
const note = (page: Page) => page.getByRole("alert").filter({ has: page.getByRole("button", { name: /Got it|Verstanden|Понятно/ }) });
const over = async (a: Locator, b: Locator) => {
  const x = (await a.boundingBox())!, y = (await b.boundingBox())!;
  return x.x < y.x + y.width && y.x < x.x + x.width && x.y < y.y + y.height && y.y < x.y + x.height;
};
const onScreen = (page: Page, what: Locator) => expect.poll(async () => {
  const b = await what.boundingBox(), v = page.viewportSize()!;
  return !!b && b.y >= 0 && b.x >= 0 && b.y + b.height <= v.height && b.x + b.width <= v.width;
}).toBe(true);
/** Bring a rated puzzle to its end. A puzzle given up, or missed, counts as an attempt as much as a solved one. */
async function finish(page: Page, how: "solved" | "wrong" | "shown") {
  const board = page.locator("[data-puzzle-id]");
  if (how === "shown") return void await board.getByRole("button", { name: /Show (the )?solution|Lösung|решение/ }).first().click();
  const [fen, line] = await page.evaluate(async (id) => {
    for (const n of [300, 400, 500, 800, 1000]) {
      const r = await fetch(`/puzzles/mix/${n}.json`), row = r.ok && ((await r.json()) as string[][]).find((p) => p[0] === id);
      if (row) return [row[1], row[2]];
    }
    throw new Error(`no line for ${id}`);
  }, await board.getAttribute("data-puzzle-id"));
  const moves = line.split(" "), box = board.locator("form input").first(), game = new Chess(fen);
  game.move({ from: moves[0].slice(0, 2), to: moves[0].slice(2, 4), promotion: moves[0][4] });
  const wrong = game.moves({ verbose: true }).filter((m) => m.lan.slice(0, 4) !== moves[1].slice(0, 4) && !m.san.includes("#")).map((m) => m.lan);
  for (const move of how === "solved" ? moves.filter((_, i) => i % 2) : wrong.slice(0, 6)) {
    if (await note(page).count()) return;
    await expect(box).toBeEnabled();
    await box.fill(move);
    await box.press("Enter");
    await page.waitForTimeout(900); // the other side answers, or the board takes the move back
  }
}

for (const [width, height] of [[844, 390], [740, 340], [667, 375]])
  for (const how of ["solved", "wrong", "shown"] as const)
    test(`held sideways, the note covers neither the way on, the move box nor the menu (308) ${width}x${height} ${how}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/puzzles/rated");
      const board = page.locator("[data-puzzle-id]"), said = note(page), id = await board.getAttribute("data-puzzle-id");
      await full(page);
      await finish(page, how);
      await onScreen(page, said);
      const next = page.getByRole("button", { name: /^(Next puzzle|Next)$/ }).first();
      const squares = board.locator("cg-board"), menu = page.locator("#nav-btn-menu"), box = page.getByLabel("Your move");
      for (const top of [null, 0, 9999]) { // where the result left the page, and at both ends of it
        if (top !== null) await page.evaluate((y) => scrollTo(0, y), top);
        await onScreen(page, said);
        expect.soft([await over(said, next), await over(said, squares), await over(said, menu)], `at ${top}`).toEqual([false, false, false]);
      }
      await next.click();
      await expect(board).not.toHaveAttribute("data-puzzle-id", id!);
      await expect(box).toBeEnabled();
      // the question comes back to the top as it is asked, however far down the last result was read
      await expect.poll(async () => (await board.evaluate((b) => b.closest(".board-side")!.getBoundingClientRect().top)) >= -1).toBe(true);
      await onScreen(page, box);
      for (const top of [null, 0]) {
        if (top !== null) await page.evaluate((y) => scrollTo(0, y), top);
        await onScreen(page, said);
        expect.soft([await over(said, box), await over(said, squares), await over(said, menu)], `next puzzle, at ${top}`).toEqual([false, false, false]);
      }
    });

test("held sideways, the note carried into a run stands clear of its clock (308)", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/puzzles/rated");
  await expect(page.locator("[data-puzzle-id]")).toBeVisible();
  await full(page);
  await finish(page, "shown");
  await page.locator("#nav-btn-menu").click();
  await page.locator('nav a[href="/puzzles"]:visible').first().click();
  await page.locator('main a[href="/puzzles/storm"]').first().dispatchEvent("click"); // folded away under a goal
  await page.getByRole("button", { name: /^Start/ }).first().click();
  const figures = page.locator(".run-figures"), squares = page.locator("main cg-board:visible");
  await expect(squares).toBeVisible();
  for (const top of [0, 150]) {
    await page.evaluate((y) => scrollTo(0, y), top);
    await onScreen(page, note(page));
    expect.soft([await over(note(page), figures), await over(note(page), squares)], `at ${top}`).toEqual([false, false]);
  }
});

// the browser's own text size, as a phone's settings change it: media queries in rem follow it
for (const [size, width, height, lang] of [[32, 390, 780, ""], [32, 360, 640, ""], [24, 390, 780, ""], [32, 390, 780, "/de"], [32, 360, 640, "/ru"]] as const)
  test(`with large text the note is one line and leaves the board free (309) ${size / 16 * 100}% ${width}x${height}${lang}`, async ({ baseURL }) => {
    const browser = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${size}`] });
    try {
      const page = await browser.newPage({ baseURL, viewport: { width, height }, reducedMotion: "reduce" });
      await page.goto(`${lang}/puzzles/rated`);
      const board = page.locator("[data-puzzle-id]"), said = note(page), squares = board.locator("cg-board");
      const id = await board.getAttribute("data-puzzle-id");
      await full(page);
      await finish(page, "solved");
      await onScreen(page, said);
      expect((await said.boundingBox())!.height).toBeLessThan(height / 5);
      const next = page.getByRole("button", { name: /^(Next puzzle|Nächste Aufgabe|Следующая)/ }).first();
      await onScreen(page, next);
      expect([await over(said, next), await over(said, squares)]).toEqual([false, false]);
      await next.click();
      await expect(board).not.toHaveAttribute("data-puzzle-id", id!);
      await onScreen(page, said.getByRole("button"));
      expect(await over(said, squares)).toBe(false);
      await said.getByRole("button").click();
      await expect(said).toHaveCount(0);
    } finally { await browser.close(); }
  });
