import { test, expect, type Page } from "@playwright/test";

const attempts = (page: Page) => page.evaluate(() => new Promise<{ mode: string; credit?: number; lossCp?: number }[]>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const all = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").getAll();
    all.onsuccess = () => { res(all.result); open.result.close(); };
  };
}));

test("positional exercise: a quiet position from your game, graded by the engine with its top moves", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/puzzles/positional");
  await expect(page.getByText(/No positions yet/)).toBeVisible(); // the app has opened its database
  // Italian game, White's 9th move (ply 17): the engine prefers the quiet Nbd2, the game went 9.b4
  const fen = "r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP1N2/1P3PPP/RNBQR1K1 w - - 0 9";
  await page.evaluate((fen) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      tx.objectStore("games").put({ id: "p1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: 1, pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "p1", ply: 17, fen, san: "b4", uci: "b2b4", score: { cp: -40 }, winBefore: 55, winAfter: 44,
        bestUci: "b1d2", bestLine: ["Nbd2", "Ba7", "h3"], cls: "inaccuracy" });
      tx.objectStore("mistakes").put({ id: "p1:17", gameId: "p1", ply: 17, fen, playedUci: "b2b4", bestUci: "b1d2", tags: [], winDrop: 11, phase: "middlegame", cls: "inaccuracy" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), fen);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Positional exercises" })).toBeVisible();
  await expect(page.getByTestId("positional-status")).toHaveText("No tactic here: find the best plan move.");
  await expect(page.getByTestId("positional-say")).toContainText("White to move.");
  await expect(page.getByText("No attempts yet.", { exact: false })).toBeVisible();

  await page.getByLabel("Your move").fill("h3");
  await page.keyboard.press("Enter");
  const result = page.getByTestId("positional-result");
  await expect(result).toBeVisible({ timeout: 90_000 });
  await expect(result).toContainText(/^(Best|Excellent|Good|Inaccurate|Missed): h3 /);
  await expect(result).toContainText(/Credit: \d+%\. Loss against the best move, in pawns: \d+\.\d\d\./);
  await expect(page.getByTestId("positional-top").getByRole("listitem")).toHaveCount(3);
  // moves sit in direction isolates (invisible marks that keep them in order in Hebrew): .? allows for them
  await expect(result).toContainText(/Your move: .?h3.? [+−0#]/);
  await expect(result).toContainText(/In the game you played .?b4.? \(−0\.4 for you\)\. It cost 11% of your winning chances\./);
  await expect(result.getByTestId("drill-line")).toContainText(/^The engine's line: .?9\. \S+/); // the best move's line, from the game's move number
  await expect(result.getByRole("link", { name: "Open the game" })).toHaveAttribute("href", /\/games\/p1\?ply=17$/);
  await expect(result).toBeFocused(); // not Next: the Enter that typed the move must not also skip the result
  await expect.poll(async () => (await attempts(page)).map((a) => [a.mode, typeof a.credit, typeof a.lossCp])).toEqual([["positional", "number", "number"]]);
  await expect(page.getByTestId("positional-progress").getByRole("row", { name: /Last 7 days/ }).getByRole("cell").first()).toHaveText("1");

  await page.keyboard.press("n");
  await expect(page.getByText(/No more positions for now/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/No more positions for now/)).toBeVisible(); // answered in the last 30 days
});
