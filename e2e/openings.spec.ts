import { expect, test, type Page } from "@playwright/test";
import { importFixture } from "./helpers";
import lines from "../content/openings/lines.json";
import text from "../content/openings/en/italian.json";

const LINE = lines.italian.line.split(" ").map((m) => m.split(":")[0]);

test("a guide from start to end: the line, the plans, the mistakes, the line from memory, then the bot", async ({ page }) => {
  await page.goto("/openings");
  await page.getByRole("link", { name: "Italian Game" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Italian Game");
  const next = page.getByTestId("guide-next");
  for (const [idea] of text.moves) {
    await next.click();
    await expect(page.getByTestId("guide-move")).toContainText(idea);
  }
  await next.click();
  await expect(page.getByRole("heading", { name: "White's plan" })).toBeVisible();
  await page.getByRole("button", { name: "On to the mistakes" }).click();
  await expect(page.getByText("1 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Next move" }).click();
  await expect(page.getByText("This is the mistake.")).toBeVisible();

  await page.getByRole("tab", { name: "Try it" }).click();
  const box = page.getByRole("textbox", { name: "Your move" });
  await box.fill("a3"); // legal, but not the line: said so, and taken back
  await box.press("Enter");
  await expect(page.getByText("a3 is possible, but the main line goes another way.")).toBeVisible();
  for (let i = 0; i < LINE.length; i += 2) {
    await expect(page.getByTestId("try-idea")).toHaveText(text.moves[i][0]);
    await expect(box).toBeEnabled();
    await box.fill(LINE[i]);
    await box.press("Enter");
  }
  const result = page.getByTestId("try-result");
  const total = Math.ceil(LINE.length / 2);
  await expect(result).toContainText(`${total - 1} of ${total}`);
  await page.getByRole("link", { name: "Play it against a bot" }).first().click();
  await expect(page).toHaveURL(/\/openings\/play\?opening=italian/);
});

test("a game from an opening: the main line, leaving it, taking back, coming back to it, and the review", async ({ page }) => {
  await page.goto("/openings/play?opening=italian");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/openings\/play$/); // a reload shows the game, not the setup again
  const note = page.getByTestId("play-note"), moves = page.getByRole("list", { name: "Moves" });
  const box = page.getByRole("textbox", { name: "Your move" });
  await expect(note).toContainText(text.moves[5][0]); // the bot follows the line
  await box.fill("a3");
  await box.press("Enter");
  await expect(note).toContainText("You left the main line");
  await expect(note).toContainText(text.moves[6][0]);
  await expect(moves.getByRole("listitem")).toHaveCount(8, { timeout: 30_000 }); // now the bot thinks for itself
  await page.getByRole("button", { name: "Take back" }).click();
  await expect(moves.getByRole("listitem")).toHaveCount(6);
  await expect(box).toBeEnabled();
  await box.fill("c3");
  await box.press("Enter");
  await expect(note).toContainText(text.moves[7][0]);

  await page.goto("/openings");
  await page.getByTestId("openings-kept").getByRole("link").click();
  await expect(moves.getByRole("listitem")).toHaveCount(8);
  await page.getByRole("button", { name: "Resign" }).click();
  await expect(page.getByTestId("play-result")).toHaveText("You resigned.");
  await page.reload();
  await expect(page.getByTestId("play-result")).toHaveText("You resigned."); // the result waits too
  await page.getByRole("button", { name: "Review this game" }).click();
  await expect(page).toHaveURL(/\/games\/.+/, { timeout: 30_000 });
  await page.goto("/games?opening=Italian%20Game");
  await expect(page.locator("tbody tr:has(td)")).toHaveCount(1);
  await expect(page.getByTestId("games-group")).toContainText("Games against the bot");
  await expect(page.getByTestId("games-group").getByRole("link")).toHaveText("Bot (just starting)");
  // the same stored game in another language, its opening in the filter too
  await page.goto("/ru/games");
  await expect(page.getByTestId("games-group").getByRole("link")).toHaveText("Бот (новичок)");
  await expect(page.getByRole("option", { name: "Итальянская партия" })).toHaveCount(1);
  // one game against a bot is no repertoire
  await page.goto("/puzzles/repertoire");
  await expect(page.getByText(/No repertoire yet/)).toBeVisible();
});

test("the opening statistics lead to playing them", async ({ page }) => {
  test.setTimeout(180_000); // one game has to be analysed first
  await importFixture(page);
  await page.goto("/profile/openings");
  await page.getByTestId("opening-work").getByRole("link", { name: /^Play it/ }).first().click();
  await expect(page).toHaveURL(/\/openings\/play\?/);
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
});

// games as an import stores them; `moves` too, as the analysis does (the profile names a game with no header by them)
type Seed = { opening?: string; eco?: string; moves: string; count: number };
const seedGames = (page: Page, seeds: Seed[]) => page.evaluate((all) => new Promise<void>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction(["games", "moves"], "readwrite");
    let n = 0;
    for (const x of all) for (let i = 0; i < x.count; i++) {
      const id = `g${n++}`;
      const head = `${x.opening ? `[Opening "${x.opening}"]\n` : ""}${x.eco ? `[ECO "${x.eco}"]\n` : ""}`;
      tx.objectStore("games").put({ id, source: "pgn", white: "me", black: "you", userColor: "white", result: "1-0", date: n, importedAt: 0, analysis: "done", pgn: `${head}\n${x.moves} 1-0` });
      x.moves.replace(/\d+\. /g, "").split(" ").forEach((san, k) => tx.objectStore("moves").put({ gameId: id, ply: k + 1, fen: "", san, uci: "" }));
    }
    tx.oncomplete = () => { open.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}), seeds);
const opened = (page: Page) => expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0);

test("an opening asked for by name is the one set up, however rare or unnamed; one that isn't there is said to be missing", async ({ page }) => {
  await page.goto("/openings/play");
  await opened(page);
  await seedGames(page, [
    ...["Bird Opening", "Dutch Defense", "Alekhine Defense", "Modern Defense", "Pirc Defense", "Vienna Game", "Center Game", "Danish Gambit"].map((opening) => ({ opening, moves: "1. e4 e5 2. d4", count: 3 })),
    { opening: "Grob Opening", moves: "1. g4 d5 2. Bg2 c6", count: 1 }, // ninth
    { moves: "1. b4 e5 2. Bb2 d6 3. e3", count: 1 }, // no header: named by its first moves
    ...["1. a3 e5", "1. h3 e5", "1. a4 e5"].map((moves) => ({ opening: "Uncommon Opening", moves, count: 1 })), // no common start
  ]);
  const picked = page.getByRole("combobox", { name: "Opening" }).locator("option:checked");
  for (const own of ["Grob Opening", "1. b4 e5 2. Bb2 d6", "Uncommon Opening"]) {
    await page.goto(`/openings/play?own=${encodeURIComponent(own)}&side=w`);
    await expect(picked).toHaveText(`${own} · White`);
  }
  await page.goto("/openings/play?own=Nowhere%20Gambit&side=w");
  await expect(page.getByText("“Nowhere Gambit” is not among your games.", { exact: false })).toBeVisible();
  await expect(picked).not.toHaveText("Italian Game");
});

test("a finished game that was deleted from Games is saved again for its review", async ({ page }) => {
  await page.goto("/openings/play?opening=italian");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("button", { name: "Resign" }).click();
  const review = page.getByRole("button", { name: "Review this game" });
  await review.click();
  await expect(page).toHaveURL(/\/games\/.+/, { timeout: 30_000 });
  const stored = () => page.evaluate(() => new Promise<number>((res) => { const o = indexedDB.open("blindspot"); o.onsuccess = () => { const q = o.result.transaction("games").objectStore("games").count(); q.onsuccess = () => { res(q.result); o.result.close(); }; }; }));
  expect(await stored()).toBe(1);
  await page.goto("/openings/play"); // away from the review and its analysis
  await expect(review).toBeVisible();
  await page.evaluate(() => new Promise<void>((res) => { const o = indexedDB.open("blindspot"); o.onsuccess = () => { const tx = o.result.transaction("games", "readwrite"); tx.objectStore("games").clear(); tx.oncomplete = () => { o.result.close(); res(); }; }; }));
  await review.click();
  await expect(page).toHaveURL(/\/games\/.+/, { timeout: 30_000 });
  expect(await stored()).toBe(1);
});
