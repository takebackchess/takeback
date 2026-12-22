import { test, expect } from "@playwright/test";

test("judge the position: answer, see the engine's verdict and the calibration score", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/puzzles/judge");
  // the app creates its database on load; seeding before that would make an empty one
  await expect(page.getByRole("heading", { level: 1, name: "Judge the position" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      tx.objectStore("games").put({ id: "j1", source: "pgn", white: "me", black: "you", userColor: "white", result: "1-0",
        date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "j1", ply: 12, fen: "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
        san: "d3", uci: "d2d3", winBefore: 85, bestUci: "e1g1" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();

  await expect(page.getByText("How do you stand here?")).toBeVisible();
  await expect(page.getByText("No answers yet.", { exact: false })).toBeVisible();
  await page.keyboard.press("2"); // ± Better, against the engine's +− Winning (85% is +4.7)

  const reveal = page.getByTestId("judge-reveal");
  await expect(reveal).toContainText("One step off.");
  await expect(reveal).toContainText("Engine: +− Winning, +4.7 for you.");
  await expect(reveal).toContainText("O-O");
  await expect(reveal.getByRole("link", { name: "Open the game" })).toHaveAttribute("href", /\/games\/j1\?ply=12$/);

  const score = page.getByTestId("judge-score");
  await expect(score).toContainText("1Answers");
  await expect(score).toContainText("0%Exact");
  await expect(score).toContainText("100%Within one step");
  await expect(page.getByText("You rate your position lower than the engine by 100 points on balance.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.keyboard.press("n");
  await expect(page.getByText("No more positions for now.", { exact: false })).toBeVisible();
});
