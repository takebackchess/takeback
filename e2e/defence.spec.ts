import { test, expect, type Page } from "@playwright/test";

const attempts = (page: Page) => page.evaluate(() => new Promise<{ mode: string; credit?: number; lossCp?: number }[]>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const all = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").getAll();
    all.onsuccess = () => { res(all.result); open.result.close(); };
  };
}));

test("defence puzzle: a worse position from your game, graded by the band around the engine's best defence", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/puzzles/defence");
  await expect(page.getByText(/No positions yet/)).toBeVisible(); // the app has opened its database
  // Italian game, White's 9th move (ply 17) a knight down; the game went 9.b4
  const fen = "r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP4/1P3PPP/RNBQR1K1 w - - 0 9";
  await page.evaluate((fen) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      tx.objectStore("games").put({ id: "d1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: 1, pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "d1", ply: 17, fen, san: "b4", uci: "b2b4", score: { cp: -450 }, winBefore: 30, winAfter: 17,
        bestUci: "b1d2", bestLine: ["Nbd2", "Ba7"], cls: "mistake" });
      tx.objectStore("mistakes").put({ id: "d1:17", gameId: "d1", ply: 17, fen, playedUci: "b2b4", bestUci: "b1d2", tags: [], winDrop: 13, phase: "middlegame", cls: "mistake" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), fen);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Defence puzzles" })).toBeVisible();
  await expect(page.getByTestId("defence-status")).toHaveText("You are worse: find the most stubborn defence.");
  await expect(page.getByTestId("defence-say")).toContainText("White to move.");
  await expect(page.getByText("No attempts yet.", { exact: false })).toBeVisible();

  await page.getByLabel("Your move").fill("h3");
  await page.keyboard.press("Enter");
  const result = page.getByTestId("defence-result");
  await expect(result).toBeVisible({ timeout: 90_000 });
  // moves sit in direction isolates (invisible marks that keep them in order in Hebrew): .? allows for them
  await expect(result).toContainText(/^(Held|Nearly|Collapsed): .?h3.? /);
  await expect(result).toContainText(/Winning chances: \d+% after your move, \d+% after the best defence\./);
  await expect(page.getByTestId("defence-top").getByRole("listitem")).toHaveCount(3);
  await expect(page.getByTestId("defence-top").getByRole("listitem").first()).toContainText("holds"); // the best defence holds itself
  // your move is said once: marked in the engine's list when it is there, else on its own line
  await expect(result).toContainText(/· your move|Your move: .?h3.? [+−0#]/);
  await expect(result.getByText(/· your move$|^Your move:/)).toHaveCount(1);
  await expect(result).toContainText(/In the game you played .?b4.? \(−4\.5 for you\)\. It cost 13% of your winning chances\./);
  await expect(result.getByRole("link", { name: "Open the game" })).toHaveAttribute("href", /\/games\/d1\?ply=17$/);
  await expect(result.getByRole("link", { name: "Keep defending against the engine" })).toHaveAttribute("href", /\/puzzles\/playout\?fen=.+&side=w$/);
  // focus is on the result, not on Next: the Enter that typed the move must not also skip the result
  await expect(result).toBeFocused();
  await expect(page.getByRole("button", { name: "Next position" })).toBeVisible();
  await expect(page.getByText(/No more positions for now/)).toHaveCount(0);
  await expect.poll(async () => (await attempts(page)).map((a) => [a.mode, typeof a.credit, typeof a.lossCp])).toEqual([["defence", "number", "number"]]);
  await expect(page.getByTestId("defence-progress").getByRole("row", { name: /Last 7 days/ }).getByRole("cell").first()).toHaveText("1");

  await page.waitForLoadState("networkidle"); // the N key only works once the page has hydrated
  // the best defence's line steps on the board: ‹ › or the arrow keys
  await expect(result.getByTestId("drill-line")).toContainText(/^The engine's line: .?9\. \S+/);
  await page.keyboard.press("ArrowRight");
  await expect(result.getByTestId("drill-line").locator('[aria-current="step"]')).toHaveText(/^9\. \S+$/);
  await result.getByRole("button", { name: "Previous move" }).click();
  await expect(result.getByTestId("drill-line").locator('[aria-current="step"]')).toHaveCount(0);
  await result.focus();
  await page.keyboard.press("Enter"); // Enter on the result moves on
  await expect(page.getByText(/No more positions for now/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/No more positions for now/)).toBeVisible(); // answered in the last 30 days
});
