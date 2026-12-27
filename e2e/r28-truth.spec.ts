import { test, expect, type Page } from "@playwright/test";

// games already read by the engine, imported after self-review was switched on: they wait for the player's own review
const held = (page: Page) => page.evaluate(() => new Promise<void>((done, fail) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => {
    const tx = open.result.transaction(["games", "mistakes", "settings"], "readwrite");
    tx.objectStore("settings").put({ key: "selfReview", value: true });
    tx.objectStore("settings").put({ key: "selfReviewSince", value: 1 });
    for (const id of ["a", "b"]) {
      tx.objectStore("games").put({ id, source: "pgn", white: "Ann", black: "Bob", userColor: "white", result: "0-1", date: Date.UTC(2026, 10, 2), pgn: "", importedAt: Date.now(), analysis: "done" });
      tx.objectStore("mistakes").put({ id: `${id}:21`, gameId: id, ply: 21, fen: "r5k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", playedUci: "g1f1", bestUci: "a1a8", tags: [], winDrop: 40, phase: "endgame", cls: "blunder" });
    }
    tx.oncomplete = () => { open.result.close(); done(); };
    tx.onerror = () => fail(tx.error);
  };
}));

test("games waiting for your own review are counted, with a link, on the wall and in Your mistakes (158)", async ({ page }) => {
  await page.goto("/wall");
  await expect(page.getByText("Nothing hangs here yet.")).toBeVisible();
  await held(page);
  for (const url of ["/wall", "/puzzles/mistakes"]) {
    await page.goto(url);
    await expect(page.getByText("Games waiting for your own review: 2.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Review them" })).toHaveAttribute("href", "/games");
  }
  await expect(page.getByText("No mistakes yet")).toHaveCount(0);
});

test("the five ideas take every knight or bishop that comes out safely, and say why Ba6 is not one (156, 199)", async ({ page }) => {
  await page.goto("/openings/basics");
  const next = page.getByRole("button", { name: "Next idea" }), box = page.getByLabel("Your move");
  const play = async (san: string) => { await box.fill(san); await box.press("Enter"); };
  await play("e4");
  await next.click();
  await play("Ba6");
  await expect(page.getByText("Black can take that piece there, and you lose it.")).toBeVisible();
  await play("Nc3");
  await expect(page.getByText("from f3, a knight looks at the e5 pawn")).toBeVisible();
  await next.click();
  await play("Be2");
  await expect(page.getByText("A second piece is out")).toBeVisible();
});
