import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/** Resigning asks first (294). */
const resign = async (page: Page) => { page.once("dialog", (d) => d.accept()); await page.getByRole("button", { name: "Resign" }).click(); };

const GAME = JSON.parse(readFileSync(path.join(__dirname, "..", "public", "masters", "classics.json"), "utf8")).games[0];

// Round 29: a full disk or a refused database is said so (179, 181, 182), the focus stays after the last position (165), one bot game in two tabs (213).
const breakWrites = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { put?: IDBObjectStore["put"]; add?: IDBObjectStore["add"] };
  w.put ??= IDBObjectStore.prototype.put; w.add ??= IDBObjectStore.prototype.add;
  const full = () => { throw new DOMException("full", "QuotaExceededError"); };
  IDBObjectStore.prototype.put = full;
  IDBObjectStore.prototype.add = full;
});
const mendWrites = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { put: IDBObjectStore["put"]; add: IDBObjectStore["add"] };
  IDBObjectStore.prototype.put = w.put; IDBObjectStore.prototype.add = w.add;
});
const refuse = (page: Page) => page.addInitScript(() => {
  IDBFactory.prototype.open = () => { throw new DOMException("refused", "InvalidStateError"); };
});
const count = (page: Page, table: string) => page.evaluate((t) => new Promise<number>((res) => {
  const o = indexedDB.open("blindspot");
  o.onsuccess = () => { const q = o.result.transaction(t).objectStore(t).count(); q.onsuccess = () => { res(q.result); o.result.close(); }; };
}), table);

test("guess the move: a score that could not be saved is said so, and saved at the second try", async ({ page }) => {
  await page.goto("/masters/guess");
  await page.getByRole("button", { name: `Play ${GAME.white} – ${GAME.black}` }).click();
  const box = page.getByLabel("Your move");
  await box.fill(GAME.moves[10]); // the first guess is at move 6; the opening is played for you
  await box.press("Enter");
  await expect(page.getByTestId("guess-score")).toContainText("10 / 10");
  await breakWrites(page);
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByTestId("guess-result")).toContainText("10 / 10");
  const alert = page.getByRole("alert").filter({ hasText: "Your score wasn't saved" });
  await expect(alert).toBeVisible();
  await mendWrites(page);
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(alert).toHaveCount(0);
  await expect.poll(() => count(page, "masterGuesses")).toBe(1);
});

test("the wall and homework say when the browser refuses the database", async ({ page }) => {
  await refuse(page);
  await page.goto("/wall");
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't read your games in this browser" })).toBeVisible();
  await page.goto("/puzzles/homework?set=abc");
  await expect(page.getByText("Your browser couldn't read this homework.")).toBeVisible();
  await expect(page.getByText("This homework isn't in this browser")).toHaveCount(0);
});

for (const [path, answer] of [["judge", "2"], ["compare", "1"]]) test(`${path}: the focus stays on the page after the last position`, async ({ page }) => {
  await page.goto(`/puzzles/${path}`);
  await expect(page.getByText(/^No positions /)).toBeVisible(); // the app has opened its database
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      tx.objectStore("games").put({ id: "c1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "c1", ply: 11, fen: "x", san: "e5", uci: "e7e5", score: { cp: 30 } });
      tx.objectStore("moves").put({ gameId: "c1", ply: 12, fen, san: "f3", uci: "f2f3", score: { cp: -50 }, winBefore: 53, winAfter: 45, bestUci: "g1f3", cls: "mistake" });
      tx.objectStore("mistakes").put({ id: "c1:12", gameId: "c1", ply: 12, fen, playedUci: "f2f3", bestUci: "g1f3", tags: [], winDrop: 8, phase: "opening", cls: "mistake" });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  await expect(page.getByTestId(`${path}-position`)).toBeAttached();
  await page.keyboard.press(answer);
  const next = page.getByRole("button", { name: "Next position" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId(`${path}-position`)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body && !!document.activeElement?.closest("main"))).toBe(true);
});

test("a bot game open in two tabs is one game: both follow it, and it is kept once", async ({ page, context }) => {
  await page.goto("/openings/play");
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await page.evaluate(() => localStorage.setItem("blindspot:opening-game", JSON.stringify({ start: 0,
    moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6"], you: "w", spec: { kind: "bot", level: 1 } })));
  await page.reload();
  const other = await context.newPage();
  await other.goto("/openings/play");
  const moves = (p: Page) => p.getByRole("list", { name: "Moves" }).getByRole("listitem");
  await expect(moves(other)).toHaveCount(8);
  await page.getByLabel("Your move").fill("d3");
  await page.getByLabel("Your move").press("Enter");
  await expect(moves(page)).toHaveCount(10, { timeout: 60_000 });
  await expect(moves(other)).toHaveCount(10);
  expect(await moves(other).allTextContents()).toEqual(await moves(page).allTextContents());
  await resign(page);
  await expect(other.getByTestId("play-result")).toHaveText("You resigned.");
  await expect.poll(() => count(page, "games")).toBe(1);
  await expect(other.getByRole("button", { name: "Resign" })).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(await count(page, "games")).toBe(1);
});
