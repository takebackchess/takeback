import { test, expect, type Page } from "@playwright/test";

// Two games: White to move with a rook to win (Rxa8), and Black to move with a queen to win. Hand-made positions.
const WHITE = "r5k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", BLACK = "3q2k1/5ppp/8/8/8/8/3Q1PPP/6K1 b - - 0 1";

async function seed(page: Page) {
  await page.goto("/wall");
  await expect(page.getByRole("heading", { level: 1, name: "Your games, on the wall." })).toBeVisible();
  await page.evaluate(([w, b]) => new Promise<void>((done, fail) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "mistakes", "cards"], "readwrite");
      const game = (id: string, userColor: string, date: number) => tx.objectStore("games").put({ id, source: "pgn", white: "Ann", black: "Bob", userColor, result: "0-1", date, pgn: "", importedAt: 0, analysis: "done" });
      const slip = (gameId: string, fen: string, playedUci: string, bestUci: string) => {
        const id = `${gameId}:21`;
        tx.objectStore("mistakes").put({ id, gameId, ply: 21, fen, playedUci, bestUci, tags: [], winDrop: 40, phase: "endgame", cls: "blunder" });
        tx.objectStore("cards").put({ id, mistakeId: id, due: 0, fsrs: { due: 0, stability: 0, difficulty: 0, elapsed_days: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0 } });
      };
      game("w", "white", Date.UTC(2026, 10, 2)); slip("w", w, "g1f1", "a1a8");
      game("b", "black", Date.UTC(2026, 10, 1)); slip("b", b, "g8f8", "d8d2");
      tx.oncomplete = () => { open.result.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }), [WHITE, BLACK]);
  await page.reload();
}

test("the wall is empty until there are games", async ({ page }) => {
  await page.goto("/wall");
  await expect(page.getByText("Nothing hangs here yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Import your games" })).toHaveAttribute("href", "/import");
});

test("a board comes down, is solved, and goes back up with its result", async ({ page }) => {
  await seed(page);
  const boards = page.getByRole("link", { name: /^Game against/ });
  await expect(boards).toHaveCount(2);
  await expect(boards.first()).toHaveAccessibleName(/Bob.*You have White\. The next one to solve\.$/i);
  await expect(page.getByTestId("wall-count")).toHaveText("Found: 0 of 2");
  await page.getByRole("link", { name: "Find this move" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your game against Bob" })).toBeVisible();
  await page.getByLabel("Your move").fill("Rxa8");
  await page.getByLabel("Your move").press("Enter");
  await page.getByRole("button", { name: "Back to the wall" }).click();
  await expect(boards.first()).toHaveAccessibleName(/You found the move\.$/);
  await expect(boards.last()).toHaveAccessibleName(/The next one to solve\.$/);
  await expect(page.getByTestId("wall-count")).toHaveText("Found: 1 of 2");
});

test("the wall saves as a picture", async ({ page }) => {
  await seed(page);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save as a picture" }).click()]);
  expect(file.suggestedFilename()).toBe("takeback-wall.png");
  await expect(page.getByRole("alert").filter({ hasText: "Could not" })).toHaveCount(0);
});
