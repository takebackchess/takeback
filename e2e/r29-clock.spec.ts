import { expect, test, type Page } from "@playwright/test";

const DAY = 864e5;

// one mistake whose card was reviewed at `last` and is due in 29 days
async function seed(page: Page, last: number) {
  await page.goto("/puzzles");
  await expect(page.getByTestId("first-drill")).toBeVisible(); // the app has opened its database
  await page.evaluate(([last, due]) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "mistakes", "cards"], "readwrite");
      tx.objectStore("games").put({ id: "g1", source: "pgn", white: "me", black: "foe", userColor: "white", result: "1-0", date: 1, pgn: "", importedAt: 1, analysis: "done" });
      tx.objectStore("mistakes").put({ id: "g1:1", gameId: "g1", ply: 1, fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", playedUci: "e1e2", bestUci: "e1e8", tags: [], winDrop: 50, phase: "endgame", cls: "blunder" });
      tx.objectStore("cards").put({ id: "g1:1", mistakeId: "g1:1", due, introducedAt: 1,
        fsrs: { due, stability: 29, difficulty: 5, elapsed_days: 9, scheduled_days: 29, learning_steps: 0, reps: 3, lapses: 0, state: 2, last_review: last } });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), [last, last + 29 * DAY]);
}

for (const behind of [2, 5]) {
  test(`a device ${behind} days behind asks no card reviewed an hour ago (241)`, async ({ page }) => {
    await seed(page, Date.now() - 3_600_000);
    await page.clock.setSystemTime(Date.now() - behind * DAY);
    await page.goto("/puzzles/mistakes");
    await expect(page.getByText(/No cards due\. Next review/)).toBeVisible();
  });
}

test("a card dated by a clock that ran a year ahead still comes back now (108)", async ({ page }) => {
  await seed(page, Date.now() + 365 * DAY);
  await page.goto("/puzzles/mistakes");
  await expect(page.locator("cg-board").first()).toBeVisible();
  await expect(page.getByText(/No cards due/)).toHaveCount(0);
});

test("the gaps page says why it is empty with a repertoire file and no games (240)", async ({ page }) => {
  await page.goto("/puzzles/repertoire");
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.locator('textarea[name="pgn"]').fill("1. e4 e5 2. Nf3 Nc6 3. Bb5 *");
  await form.locator('input[name="name"]').fill("Main");
  await form.locator('select[name="color"]').selectOption("white");
  await form.locator('button[type="submit"]').click();
  await expect(page.getByTestId("rep-book")).toHaveCount(1);
  await page.goto("/puzzles/repertoire/gaps");
  await expect(page.getByText(/None of your games has reached these lines yet/)).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: /import/i })).toBeVisible();
});
