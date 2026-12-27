import { test, expect, type Page } from "@playwright/test";

// The day's page around one position of your own: 1.f3 e5 2.g4, where Black missed the mate.
const FEN = "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2";

// one mistake of your own, due today: 2...a6 with a mate in one on the board
async function seed(page: Page) {
  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toBeVisible(); // the database exists now
  await page.evaluate((fen) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      tx.objectStore("games").put({ id: "day", source: "pgn", white: "marlow12", black: "me", userColor: "black", result: "*", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "day", ply: 3, fen: "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2", uci: "g2g4", san: "g4" });
      tx.objectStore("moves").put({ gameId: "day", ply: 4, fen, uci: "a7a6", san: "a6" });
      tx.objectStore("mistakes").put({ id: "day:4", gameId: "day", ply: 4, fen, playedUci: "a7a6", bestUci: "d8h4", tags: [], winDrop: 50, phase: "opening", cls: "blunder" });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), FEN);
}

test("the next position is drawn large, a miss keeps its answer back, and the finished page is inked in once", async ({ page }) => {
  test.setTimeout(120_000); // the engine weighs the wrong move
  await seed(page);
  await page.goto("/");
  const next = page.getByTestId("day-next");
  await expect(next).toContainText("Against marlow12, move 2");
  await expect(next).toContainText("I came from g2.");
  await page.setViewportSize({ width: 390, height: 780 });
  await expect(next).toBeHidden(); // a phone has the panel itself right under the button
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole("button", { name: "Draw panel 1" }).click();
  await page.getByLabel("Your move").fill("a6");
  await page.getByLabel("Your move").press("Enter");
  const pen = page.getByTestId("session-pen");
  await expect(pen).toContainText("a6", { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Take it back" })).toBeVisible();
  await expect(pen).not.toContainText("h4"); // it can still be found
  await page.getByRole("button", { name: "Show solution" }).click();
  await expect(pen).toContainText("Qh4#");
  await page.getByRole("button", { name: "Next puzzle" }).click();
  await page.getByLabel("Your move").fill("Qh4");
  await page.getByLabel("Your move").press("Enter");
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000); // the drawing waits for the key
  await page.getByRole("button", { name: "Next puzzle" }).click();
  const sheet = page.getByTestId("day-sheet");
  await expect(sheet).toHaveAttribute("data-inking", "true");
  await expect(page.getByTestId("session-total")).toHaveText("½ out of 1."); // there from the first moment
  await page.keyboard.press("Shift");
  await expect(sheet).not.toHaveAttribute("data-inking");
  await page.clock.resume();
  await page.reload();
  await expect(page.getByTestId("session-total")).toBeVisible();
  await expect(sheet).not.toHaveAttribute("data-inking");
});

test("a move the engine cannot check is not a miss: nothing is recorded and the position stays yours", async ({ page }) => {
  await page.route("**/engine/**", (route) => route.abort()); // offline, and the engine was never saved
  await seed(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Draw panel 1" }).click();
  const move = page.getByLabel("Your move");
  await move.fill("a5");
  await move.press("Enter");
  await expect(page.getByText("The engine couldn't check a5, so it doesn't count. Try another move.")).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => new Promise<number>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const n = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").count();
      n.onsuccess = () => { res(n.result); open.result.close(); };
    };
  }))).toBe(0);
  await move.fill("Qh4");
  await move.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Solved." })).toBeVisible(); // found, at the first try that counted
});
