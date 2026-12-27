import { Chess } from "chess.js";
import { expect, test, type Page } from "@playwright/test";
import { importFixture } from "./helpers";
import lines from "../content/openings/lines.json";
import text from "../content/openings/en/italian.json";

/** Resigning asks first (294). */
const resign = async (page: Page) => { page.once("dialog", (d) => d.accept()); await page.getByRole("button", { name: "Resign" }).click(); };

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
  await resign(page);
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
    // a game is named by its moves before its label (lib/openings.ts), so each has its own
    ...["1. f4 d5", "1. d4 f5", "1. e4 Nf6", "1. e4 g6", "1. e4 d6", "1. e4 e5 2. Nc3", "1. e4 e5 2. d4", "1. e4 e5 2. d4 exd4 3. c3"].map((moves) => ({ moves, count: 3 })),
    { opening: "Grob Opening", moves: "1. g4 d5 2. Bg2 c6", count: 1 }, // ninth
    { moves: "1. g3 e5 2. Bg2 d6 3. e3", count: 1 }, // no header and no family: named by its first moves
    ...["1. a3 e5", "1. h3 e5", "1. a4 e5"].map((moves) => ({ opening: "Uncommon Opening", moves, count: 1 })), // no common start
  ]);
  const picked = page.getByRole("combobox", { name: "Opening" }).locator("option:checked");
  for (const own of ["Grob Opening", "1. g3 e5 2. Bg2 d6", "Uncommon Opening"]) {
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
  const box = page.getByRole("textbox", { name: "Your move" });
  await box.fill("c3");
  await box.press("Enter");
  await resign(page);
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

// a game is kept as the browser keeps it: finished or not, `moves` from the first
const keepGame = (page: Page, game: object) => page.evaluate((g) => localStorage.setItem("blindspot:opening-game", JSON.stringify(g)), game);
const storedGames = (page: Page) => page.evaluate(() => new Promise<{ date: number; pgn: string }[]>((res) => {
  const o = indexedDB.open("blindspot");
  o.onsuccess = () => { const q = o.result.transaction("games").objectStore("games").getAll(); q.onsuccess = () => { res(q.result); o.result.close(); }; };
}));

test("a finished game goes into Games by itself, once, on the day it was played; one with no move of yours does not", async ({ page }) => {
  await page.goto("/openings/play");
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  const ended = Date.now() - 3 * 864e5, game = { start: 0, moves: ["f3", "e5", "g4", "Qh4#"], you: "w", spec: { kind: "bot", level: 1 }, ended };
  await keepGame(page, game); // finished three days ago, the page closed before anything was pressed
  await page.reload();
  await expect(page.getByTestId("play-result")).toBeVisible();
  await expect.poll(async () => (await storedGames(page)).length).toBe(1);
  const day = new Date(ended), [row] = await storedGames(page);
  expect(new Date(row.date).toISOString().slice(0, 10)).toBe(`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`);

  // resigned after a move or two it was only a look: not kept, and the page says so
  const box = page.getByRole("textbox", { name: "Your move" });
  await page.getByRole("button", { name: "Play it again" }).click();
  await box.fill("e4");
  await box.press("Enter");
  await resign(page);
  await expect(page.getByText("You resigned early, so this game stays out of Games and your profile.")).toBeVisible();
  await page.getByRole("button", { name: "New game" }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();

  // the fifth move makes it a game; "New game" straight after the result loses nothing
  await keepGame(page, { start: 0, moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6"], you: "w", spec: { kind: "bot", level: 1 } });
  await page.reload();
  await box.fill("d3");
  await box.press("Enter");
  await resign(page);
  await page.getByRole("button", { name: "New game" }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await expect.poll(async () => (await storedGames(page)).length).toBe(2);
  await page.reload();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible(); // the finished game does not come back
  expect(await storedGames(page)).toHaveLength(2);

  // resigned before a move: nothing to keep, nothing to review
  await page.getByRole("button", { name: "Start" }).click();
  await resign(page);
  await expect(page.getByTestId("play-result")).toHaveText("You resigned.");
  await expect(page.getByRole("button", { name: "Review this game" })).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: "not saved" })).toHaveCount(0);
  expect(await storedGames(page)).toHaveLength(2);
});

test("the latest move of a long game is in view in its list, and the page stays where it is", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const c = new Chess();
  for (let i = 7; c.history().length < 90; i = (i * 31 + 11) % 997) { // some long legal game
    const m = c.moves().filter((x) => { const n = new Chess(c.fen()); n.move(x); return !n.isGameOver(); });
    c.move(m[i % m.length]);
    if (c.isThreefoldRepetition() || c.isDraw()) c.undo();
  }
  await page.goto("/openings/play");
  await keepGame(page, { start: 0, moves: c.history(), you: "w", spec: { kind: "bot", level: 1 } });
  await page.reload();
  const list = page.getByRole("list", { name: "Moves" }), last = list.getByRole("listitem").last();
  const seen = () => last.evaluate((el) => { const b = el.closest(".overflow-y-auto")!.getBoundingClientRect(), r = el.getBoundingClientRect(); return b.height < 170 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1; });
  await expect(list.getByRole("listitem")).toHaveCount(90);
  await expect.poll(seen).toBe(true);
  const box = page.getByRole("textbox", { name: "Your move" });
  await box.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  await box.fill(c.moves()[0]);
  await box.press("Enter");
  await expect(list.getByRole("listitem")).toHaveCount(92, { timeout: 30_000 });
  expect(await seen()).toBe(true);
  expect(Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(3);
  await page.getByRole("button", { name: "Take back" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(90);
  expect(await seen()).toBe(true);
});
