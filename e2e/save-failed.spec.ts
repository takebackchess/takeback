import { test, expect, type Page } from "@playwright/test";

// A result the browser refuses to store must say so: practice that looks saved and isn't comes back as if never done.
const SAID = /^Couldn't save this: /;
const alert = (page: Page) => page.getByRole("alert").filter({ hasText: SAID });
const breakWrites = (page: Page) => page.evaluate(() => {
  const full = () => { throw new DOMException("full", "QuotaExceededError"); };
  IDBObjectStore.prototype.put = full;
  IDBObjectStore.prototype.add = full;
});

const FEN = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
async function seed(page: Page) {
  // the app creates its database on load; opening it earlier would make an empty one
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0);
  await page.evaluate((fen) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      tx.objectStore("games").put({ id: "s1", source: "pgn", white: "me", black: "you", userColor: "white", result: "1-0",
        date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "s1", ply: 12, fen, san: "d3", uci: "d2d3", winBefore: 85, bestUci: "e1g1" });
      tx.objectStore("mistakes").put({ id: "s1:12", gameId: "s1", ply: 12, fen, tags: ["conversion"], winDrop: 20, playedUci: "d2d3", bestUci: "e1g1" });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), FEN);
  await page.reload();
}

test("judge the position says when an answer isn't saved", async ({ page }) => {
  await page.goto("/puzzles/judge");
  await seed(page);
  await expect(page.getByText("How do you stand here?")).toBeVisible();
  await breakWrites(page);
  await page.keyboard.press("2");
  await expect(page.getByTestId("judge-reveal")).toBeVisible();
  await expect(alert(page)).toBeVisible();
});

test("a play-out says when its result isn't saved", async ({ page }) => {
  await page.goto("/puzzles/playout");
  await seed(page);
  await page.getByRole("button", { name: /^Start/ }).click();
  await breakWrites(page);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Resign" }).click();
  await expect(page.getByTestId("playout-result")).toBeVisible();
  await expect(alert(page)).toBeVisible();
  await page.getByRole("button", { name: "Play again" }).click();
  await expect(alert(page)).toBeVisible(); // still nothing is stored
});

test("the repertoire says when a drilled line isn't saved, alone and in line mode", async ({ page }) => {
  await page.goto("/puzzles/repertoire");
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. c4 *");
  await form.getByLabel("Name").fill("White: 1.d4");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(page.getByTestId("rep-book-status")).toContainText("Imported");
  await page.getByRole("tab", { name: "Drill" }).click();
  await breakWrites(page);
  const move = async (uci: string) => { await page.getByLabel("Your move").fill(uci); await page.getByLabel("Your move").press("Enter"); };
  await move("d2d4");
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  await expect(alert(page)).toBeVisible();
  await page.getByRole("button", { name: "Next line" }).click();
  await expect(page.getByTestId("puzzle-status")).toContainText("Black played d5.");
  await expect(alert(page)).toBeVisible();
  await alert(page).getByRole("button", { name: "Got it" }).click();
  await expect(alert(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Play through a line" }).click();
  await expect(page.getByText("Line 1 of 1")).toBeVisible();
  await move("g2g4"); // not in the file, and not sound: that card counts as failed
  await expect(page.getByRole("button", { name: "Next line" })).toBeVisible();
  await expect(alert(page)).toHaveCount(0); // "Got it" was pressed: quiet on this page (329)
});
