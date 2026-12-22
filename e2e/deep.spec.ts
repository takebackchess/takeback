import { test, expect, type Page } from "@playwright/test";

const attempts = (page: Page) => page.evaluate(() => new Promise<{ mode: string; points?: number; maxPoints?: number }[]>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const all = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").getAll();
    all.onsuccess = () => { res(all.result); open.result.close(); };
  };
}));

test("deep exercise: write a main line and side lines for a critical moment, scored against the engine tree", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/puzzles/deep");
  await expect(page.getByText(/No exercises yet/)).toBeVisible(); // the app has opened its database
  // Italian game, White's 9th move (ply 17), seeded as a critical moment with a five-ply best line
  const fen = "r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP1N2/1P3PPP/RNBQR1K1 w - - 0 9";
  await page.evaluate((fen) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      tx.objectStore("games").put({ id: "d1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: 1, pgn: "", importedAt: 0, analysis: "done",
        critical: [{ id: "d1:17", gameId: "d1", ply: 17, fen, bestUci: "b2b4", gap: 20, found: false, date: 1 }] });
      tx.objectStore("moves").put({ gameId: "d1", ply: 17, fen, san: "h3", uci: "h2h3", score: { cp: 0 }, winBefore: 50, winAfter: 40, gap: 20,
        bestUci: "b2b4", bestLine: ["b4", "Ba7", "b5", "axb5", "axb5"], cls: "mistake" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), fen);
  await page.reload();
  await page.waitForLoadState("networkidle"); // hydrated before typing
  await expect(page.getByRole("heading", { level: 1, name: "Deep exercises" })).toBeVisible();
  await expect(page.getByTestId("deep-worth")).toHaveText("Worth 11 points.");
  await expect(page.getByText("No exercises solved yet.", { exact: false })).toBeVisible();

  // moves sit in direction isolates (invisible marks that keep them in order in Hebrew): .? allows for them
  await page.getByLabel("Main line").fill("1. b4 Kh9");
  await page.getByRole("button", { name: "Check my solution" }).click();
  await expect(page.getByTestId("deep-input-error")).toHaveText(/^Main line: .?Kh9.? isn't a legal move there\.$/);
  await page.getByLabel("Main line").fill("1. b4 Ba7 2. b5 axb5 3. axb5");

  await page.getByRole("button", { name: "Add a side line" }).click();
  await page.getByLabel("Side line 1").fill("1... Bb6 2. a5");
  await page.getByRole("button", { name: "Add a side line" }).click();
  await page.getByLabel("Side line 2").fill("2... Nd4");
  await page.getByRole("button", { name: "Check my solution" }).click();
  await expect(page.getByTestId("deep-input-error")).toHaveText("Side line 2: a side line starts with your opponent's reply to your first move.");
  await page.getByRole("button", { name: "Remove side line 2" }).click();
  await expect(page.getByLabel("Side line 2")).toHaveCount(0);

  await page.getByRole("button", { name: "Check my solution" }).click();
  const result = page.getByTestId("deep-result");
  await expect(result).toBeVisible({ timeout: 180_000 });
  await expect(result.getByText(/^You scored \d+ of 11 points\.$/)).toBeVisible(); // announced through the page's one live region
  await expect(result.getByTestId("deep-line")).toHaveCount(2);
  await expect(result.getByTestId("deep-line").first()).toContainText(/Main line: \d of 7/);
  await expect(result.getByTestId("deep-line").nth(1)).toContainText(/Side line 1: [02] of 2/);
  await expect(result.getByTestId("deep-line").nth(1)).toContainText(/.?1\.\.\. Bb6 2\. a5.?/);
  await expect(result.getByTestId("drill-line")).toHaveText(/^The engine's main line: .?1\. b4 Ba7 2\. b5 axb5 3\. axb5.?$/);
  await expect(result.getByTestId("deep-answers").getByRole("listitem")).toHaveCount(3);
  // numbered once: each answer starts "1. b4", with no list number before it
  await expect(result.getByTestId("deep-answers").getByRole("listitem").first()).toHaveText(/^.?1\. b4 /);
  await expect(result.getByTestId("deep-answers")).toHaveCSS("list-style-type", "none");
  await expect(result).toContainText(/In the game you played .?h3.?\. It cost 10% of your winning chances\./);
  await expect(result.getByRole("link", { name: "Open the game" })).toHaveAttribute("href", /\/games\/d1\?ply=17$/);
  await expect(result).toBeFocused(); // the result, not Next: the key that checked the line must not also skip it
  // the engine line steps on the board with the arrow keys
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(result.getByTestId("drill-line").locator('[aria-current="step"]')).toHaveText("Ba7");
  await page.keyboard.press("ArrowLeft");
  await expect(result.getByTestId("drill-line").locator('[aria-current="step"]')).toHaveText("1. b4");
  // wide screens step the page's board; on a phone, where it has scrolled away, a small one sits beside the line
  await expect(result.getByTestId("drill-mini-board")).toBeHidden();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(result.getByTestId("drill-mini-board")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(async () => (await attempts(page)).map((a) => [a.mode, typeof a.points, a.maxPoints])).toEqual([["deep", "number", 11]]);
  await expect(page.getByTestId("deep-log")).toContainText(/\d+ of 11/);
  await expect(page.getByTestId("deep-average").getByRole("row", { name: /Last 30 days/ }).getByRole("cell").first()).toHaveText("1");

  await page.getByRole("button", { name: "Next exercise" }).click();
  await expect(page.getByText(/No more exercises for now/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/No more exercises for now/)).toBeVisible(); // done in the last 30 days
});
