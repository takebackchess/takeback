import { test, expect, type Page } from "@playwright/test";
import { importFixture } from "./helpers";

const attempts = (page: Page) => page.evaluate(() => new Promise<{ mode: string; solved: boolean }[]>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const all = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").getAll();
    all.onsuccess = () => { res(all.result); open.result.close(); };
  };
}));

test("compare two moves: your move against the engine's, then both evaluations; a compared position waits", async ({ page }) => {
  await page.goto("/puzzles/compare");
  await expect(page.getByText(/No positions yet/)).toBeVisible(); // the app has opened its database
  // 1. e4 e5 2. f3?: the engine prefers Nf3
  const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
  await page.evaluate((fen) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      tx.objectStore("games").put({ id: "c1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: 1, pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "c1", ply: 2, fen: "x", san: "e5", uci: "e7e5", score: { cp: 30 } });
      tx.objectStore("moves").put({ gameId: "c1", ply: 3, fen, san: "f3", uci: "f2f3", score: { cp: -50 }, winBefore: 53, winAfter: 45, bestUci: "g1f3", cls: "mistake" });
      tx.objectStore("mistakes").put({ id: "c1:3", gameId: "c1", ply: 3, fen, playedUci: "f2f3", bestUci: "g1f3", tags: [], winDrop: 8, phase: "opening", cls: "mistake" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), fen);
  await page.reload();
  const moves = page.getByTestId("compare-moves").getByRole("button");
  await expect(moves).toHaveCount(2);
  await expect(page.getByRole("button", { name: /f3/ })).toHaveCount(2); // f3 and Nf3, in either order
  await moves.filter({ hasText: "Nf3" }).click(); // the name reads "N f3": the piece figure is inline-block
  const reveal = page.getByTestId("compare-reveal");
  await expect(reveal).toContainText("Right: Nf3 is the better move.");
  await expect(reveal).toContainText("+0.3");
  await expect(reveal).toContainText("−0.5");
  await expect(page.getByTestId("compare-score")).toContainText("100%");
  await expect.poll(async () => (await attempts(page)).map((a) => [a.mode, a.solved])).toEqual([["compare", true]]);
  // N on a Russian layout: the physical N key types "т"
  await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "т", code: "KeyN", bubbles: true })));
  await expect(page.getByText(/No more positions for now/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/No more positions for now/)).toBeVisible(); // compared in the last 30 days
});

test("compare two moves from imported games", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  await page.goto("/puzzles/compare");
  const moves = page.getByTestId("compare-moves").getByRole("button");
  await expect(moves).toHaveCount(2);
  await moves.first().click(); // the 1/2 keys listen only once the page has hydrated
  await expect(page.getByTestId("compare-reveal")).toContainText(/is the better move\./);
  await expect.poll(async () => (await attempts(page)).filter((a) => a.mode === "compare").length).toBe(1);
});
