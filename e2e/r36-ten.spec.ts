import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { stubLichessGames } from "./helpers";

// The ten medium findings on the way of someone new, a lesson, Today, a review and homework (347-356).
const seed = async (page: Page, rows: Record<string, unknown[]>) => {
  // the app makes its database first: opened before that, an empty one would be made here, and this would wait for ever
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === "blindspot" && d.version! > 1))).toBe(true);
  await page.evaluate((rows) => new Promise<void>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => {
    const tx = open.result.transaction(Object.keys(rows), "readwrite");
    for (const [store, all] of Object.entries(rows)) all.forEach((r) => tx.objectStore(store).put(r));
    tx.oncomplete = () => { open.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}), rows);
};
const setting = (page: Page, key: string) => page.evaluate((key) => new Promise<{ value: unknown } | undefined>((res) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => { const q = open.result.transaction("settings").objectStore("settings").get(key); q.onsuccess = () => { open.result.close(); res(q.result); }; };
}), key);
const day = (ago = 0) => { const d = new Date(Date.now() - ago * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const wholeOnScreen = async (page: Page, name: string) => {
  const b = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
  return b.y >= 0 && b.y + b.height <= page.viewportSize()!.height;
};

for (const where of ["bar", "page"]) test(`the bar's skip and "Everything else" before the first panel: the puzzles begin easy (${where})`, async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await (where === "bar" ? page.locator(".nav-visit a") : page.getByRole("region", { name: "Everything else" }).getByRole("link")).click();
  await expect(page).toHaveURL(/\/more$/);
  await expect.poll(async () => (await setting(page, "level"))?.value).toBe("new");
  await page.goto("/settings");
  await expect(page.getByRole("radio", { name: "New to chess" })).toBeChecked();
});

test("\"Skip to the app\" is remembered, and the puzzles begin easy", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await page.locator(".o-home").getByRole("link", { name: "Skip to the app" }).click();
  await expect(page).toHaveURL(/\/more$/);
  await expect(page.getByTestId("train-puzzles").getByRole("link")).toHaveAttribute("href", "/puzzles/rated");
  await expect(page.getByTestId("train-play").getByRole("link")).toHaveAttribute("href", "/openings/play");
  await expect.poll(() => setting(page, "level")).toMatchObject({ value: "new" });
  await expect(page.getByRole("link", { name: "Start here" })).toHaveAttribute("href", "/puzzles/rated");
  await expect.poll(() => setting(page, "ottoSkipped")).toMatchObject({ value: true });
  for (let i = 0; i < 2; i++) { // Otto stays away, also after a reload
    await page.goto("/");
    await expect(page.locator("#session-h")).toBeVisible();
    await expect(page.locator(".o-home")).toHaveCount(0);
    // nothing done yet, and no wish to be taught: easy puzzles, not the week and its lesson (393)
    await expect(page.locator("#session-h")).toHaveText("Now the puzzles. They start easy.");
    await expect(page.locator("main a.btn-go:visible")).toHaveText(["Go to the puzzles"]);
    await expect(page.getByTestId("first-week")).toHaveCount(0);
  }
  await page.goto("/otto");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
});

for (const [width, height, lang] of [[360, 640, ""], [390, 664, ""], [390, 664, "/ru"], [320, 568, "/de"]] as const) test(`on a phone the skip is on the screen, and remembered (${width} by ${height}${lang}, 394)`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await page.goto(`${lang}/`);
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  const skip = page.locator(".nav-visit a");
  await expect(skip).toBeInViewport({ ratio: 1 });
  if (width >= 360 && !lang) expect((await page.locator(".site-nav").boundingBox())!.height).toBeLessThan(62); // one line: the board keeps its room
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await skip.click();
  await expect(page).toHaveURL(/\/more$/);
  await expect.poll(() => setting(page, "ottoSkipped")).toMatchObject({ value: true });
  await page.goto(`${lang}/`);
  await expect(page.locator("#session-h")).toBeVisible();
});

for (const solved of [true, false]) for (const n of [1, 3]) test(`skipped, then ${n} ${solved ? "solved" : "missed"}: the puzzles stay the main button until a game is brought in (395)`, async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  const at = Date.now() - 36e5, rows = Array.from({ length: n }, (_, i) => ({ puzzleId: `p${i}`, mode: "rated", solved, timeMs: 1000, at: at + i, ratingBefore: 800, ratingAfter: 800 }));
  await seed(page, { settings: [{ key: "ottoSkipped", value: true }], puzzleAttempts: rows });
  await page.reload();
  await expect(page.locator("#session-h")).toHaveText("Nothing is due today.");
  await expect(page.getByText(`Puzzles so far: ${n}, solved: ${solved ? n : 0}.`)).toBeVisible();
  await expect(page.locator("main a.btn-go:visible")).toHaveText(["Go to the puzzles"]);
  await expect(page.getByTestId("first-week")).toHaveCount(0);
  // a game against a bot is not one brought in; a real one is, and the week is back
  const game = { source: "pgn", white: "me", black: "someone", userColor: "white", result: "*", date: 1, pgn: "", importedAt: 0, analysis: "done" };
  await seed(page, { games: [{ ...game, id: "b1", event: "Partie gegen einen Bot" }] });
  await page.reload();
  await expect(page.locator("main a.btn-go:visible")).toHaveText(["Go to the puzzles"]);
  await expect(page.getByTestId("first-week")).toHaveCount(0);
  await seed(page, { games: [{ ...game, id: "g1" }] });
  await page.reload();
  await expect(page.getByTestId("first-week")).toBeVisible();
});

test("without the skip, a puzzle solved leads on to the first week as before (395)", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await seed(page, { puzzleAttempts: [{ puzzleId: "p", mode: "rated", solved: true, timeMs: 1000, at: Date.now() - 36e5, ratingBefore: 800, ratingAfter: 800 }] });
  await page.reload();
  await expect(page.locator("#session-h")).toHaveText("Go on with your first week.");
  await expect(page.getByTestId("first-week")).toBeVisible();
});

test("Otto can be skipped on any panel, and on the page after a day", async ({ page }) => {
  const page1 = { at: "2026-01-01", missed: [] };
  const short = (n: number) => ({ days: [], back: [], now: { q: [[0, 0], [0, 1], [0, 5], [0, 6]], n, missed: [] }, first: { moves: ["e2e4", "e7e5"] } });
  for (const value of [short(1), short(2), short(3), { days: [], back: [], now: { q: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]], n: 2, missed: [] } }, { days: [page1], back: [], at: day() }]) {
    await page.goto("/");
    await expect(page.locator(".o-home[data-ready]")).toBeVisible();
    await seed(page, { settings: [{ key: "ottoBook", value }] });
    await page.reload();
    await expect(page.locator(".o-home").getByRole("link", { name: "Skip to the app" })).toBeVisible();
  }
});

test("with today's page drawn, \"Start here\" leads to the puzzles, and Otto's page does too", async ({ page }) => {
  await page.goto("/more");
  const start = page.getByRole("link", { name: "Never played online? Start here" });
  await expect(start).toHaveAttribute("href", "/otto");
  await seed(page, { settings: [{ key: "ottoBook", value: { days: [{ at: day(), missed: [] }], back: [], at: day() } }] });
  await page.reload();
  await expect(start).toHaveAttribute("href", "/puzzles/rated");
  await page.goto("/otto");
  await expect(page.getByTestId("otto-page").getByRole("link", { name: "Go to the puzzles" })).toHaveClass(/btn-go/);
});

test("a beginner's Index is short, and the rest is one press away", async ({ page }) => {
  await page.goto("/puzzles");
  await expect(page.locator("#nav-btn-menu")).toBeVisible();
  await seed(page, { settings: [{ key: "level", value: "new" }, { key: "levelGuessed", value: true }], puzzleAttempts: [{ puzzleId: "x", at: Date.now(), solved: true, themes: [], rating: 800, mode: "rated" }] });
  await page.reload();
  const index = page.locator("#nav-index");
  await expect(async () => {
    if (!(await index.isVisible())) await page.locator("#nav-btn-menu").click();
    await expect(index.getByRole("link")).toHaveCount(10, { timeout: 500 });
  }).toPass();
  await expect(index.getByRole("link", { name: "Due today" })).toHaveCount(0);
  await index.getByRole("button", { name: "All pages" }).click();
  await expect(index.getByRole("link", { name: "Due today" })).toBeVisible();
  await expect(index.getByRole("link").first()).toBeFocused();
});

for (const [width, height] of [[390, 780], [360, 640]]) test(`Today after a miss: the board and "Take it back" on one screen (${width} by ${height})`, async ({ page }) => {
  test.setTimeout(120_000); // the engine weighs the wrong move
  await page.setViewportSize({ width, height });
  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toBeVisible();
  const fen = "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2";
  await seed(page, { games: [{ id: "day", source: "pgn", white: "marlow12", black: "me", userColor: "black", result: "*", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" }],
    moves: [{ gameId: "day", ply: 3, fen: "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2", uci: "g2g4", san: "g4" }, { gameId: "day", ply: 4, fen, uci: "a7a6", san: "a6" }],
    mistakes: [{ id: "day:4", gameId: "day", ply: 4, fen, playedUci: "a7a6", bestUci: "d8h4", tags: ["missed_mate"], winDrop: 50, phase: "opening", cls: "blunder" }] });
  await page.goto("/");
  await page.getByRole("button", { name: "Draw panel 1" }).click();
  await page.getByLabel("Your move").fill("a6");
  await page.getByLabel("Your move").press("Enter");
  await expect(page.getByRole("button", { name: "Take it back" })).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => wholeOnScreen(page, "Take it back")).toBe(true);
  const board = (await page.locator("cg-board").boundingBox())!, pen = (await page.getByTestId("session-pen").boundingBox())!, back = (await page.getByRole("button", { name: "Take it back" }).boundingBox())!;
  expect(board.y).toBeGreaterThanOrEqual(0);
  expect(pen.y).toBeGreaterThan(back.y); // the times and the pattern follow
});

test("a game still being analysed can be stepped through, with its result", async ({ page }) => {
  await page.route("**/engine/**", (r) => r.abort()); // the analysis never gets there
  await page.goto("/games");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await seed(page, { games: [{ id: "bot1", source: "bot", white: "me", black: "Sprout", userColor: "white", result: "1-0", date: Date.now(), importedAt: 0, analysis: "pending", speed: "rapid", pgn: '[White "me"]\n[Black "Sprout"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0' }] });
  await page.goto("/games/bot1");
  await expect(page.getByText("You can step through the game already.")).toBeVisible();
  await expect(page.locator("cg-board")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("1–0");
  await page.getByRole("button", { name: "Last move" }).click();
  await expect(page.getByTestId("review-position")).toContainText("Checkmate");
  await expect(page.getByTestId("grade")).toHaveCount(0); // nothing is judged before the engine has looked
});

test("homework: solved after taking a miss back stays solved, and the result can be sent", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/puzzles");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const mate = { fen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", solution: ["a1a8"] };
  await seed(page, { settings: [{ key: "homework:one", value: { id: "one", title: "Back ranks", added: 1, positions: [mate, mate], results: { 1: { first: true, solved: true } } } }] });
  await page.goto("/puzzles/homework?set=one");
  const box = page.getByLabel("Your move");
  await box.fill("h3");
  await box.press("Enter");
  await page.getByRole("button", { name: "Take it back" }).click();
  await box.fill("Ra8");
  await box.press("Enter");
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  await expect.poll(async () => ((await setting(page, "homework:one"))!.value as { results: unknown }).results).toEqual({ 0: { first: false, solved: true }, 1: { first: true, solved: true } });
  await page.reload(); // not asked again
  await expect(page.getByTestId("homework-done")).toHaveText("Homework done: 1 of 2 solved first try.");
  await page.getByTestId("homework-send").click();
  await expect(page.getByText("Copied. Paste it into a message to your coach.")).toBeVisible();
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "")).toBe("Takeback: Back ranks\n1 of 2 solved first try, 2 in all\nsolved first try: 2\nsolved later: 1");
});

test("a puzzle played as a beginner by guess does not hold the rating down once games are imported (362)", async ({ page }) => {
  const dir = path.join(__dirname, "fixtures", "puzzles");
  await page.route("**/puzzles/**/*.json", (r) => r.fulfill({ path: path.join(dir, new URL(r.request().url()).pathname.replace(/^\/puzzles\//, "")) }));
  await stubLichessGames(page, { ratings: true });
  await page.goto("/");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await page.locator(".nav-visit a").click();
  await expect.poll(async () => (await setting(page, "level"))?.value).toBe("new");
  await page.goto("/puzzles/rated");
  await page.getByTestId("give-up").click();
  await expect.poll(async () => ((await setting(page, "puzzleRating"))?.value as { n: number } | undefined)?.n).toBe(1);
  await page.goto("/import");
  await page.getByLabel("Lichess username").fill("DrNykterstein");
  await page.getByRole("button", { name: "Import from Lichess" }).click();
  await expect(page.getByTestId("import-calibrated")).toContainText("rating about 3177");
  await page.goto("/puzzles/rated");
  await expect(page.getByTestId("puzzle-rating")).toHaveText(/3177/);
});
