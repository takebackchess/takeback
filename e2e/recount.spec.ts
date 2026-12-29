import { test, expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";

type Seed = { rated: number; oldGame: boolean };

/** `rated`: finished games against 1500s, won and lost in turn, played at 1400. `oldGame`: one lost with five blunders
 *  and two won positions let go: whole (??, counted too, 419) and in part (?),
 *  its accuracy still the 87 of the old way of counting (416). */
async function seed(page: Page, opts: Seed) {
  await page.goto("/puzzles");
  await page.waitForLoadState("networkidle");
  const game = new Chess(); // a legal game for the review: the knights go out and back
  for (let i = 0; i < 10; i++) for (const san of ["Nf3", "Nf6", "Ng1", "Ng8"]) game.move(san);
  const played = game.history({ verbose: true }).map((m) => ({ fen: m.before, san: m.san, uci: m.from + m.to }));
  await page.evaluate(({ rated, oldGame, played, pgn }) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      const now = Date.now(), day = 864e5;
      const base = { source: "lichess", white: "me", black: "you", userColor: "white", speed: "blitz", timeControl: "180+0", analysis: "done" };
      for (let i = 0; i < rated; i++) {
        const date = now - (i + 2) * day;
        tx.objectStore("games").put({ ...base, id: `lichess:r${i}`, result: i % 2 ? "0-1" : "1-0", rating: 1400, date, importedAt: date,
          pgn: '[WhiteElo "1400"]\n[BlackElo "1500"]\n\n1. e4 *', accuracy: { white: 80, black: 80, v: 2 } });
      }
      if (oldGame) {
        const id = "lichess:old";
        tx.objectStore("games").put({ ...base, id, result: "0-1", date: now - day, importedAt: now - day, pgn, accuracy: { white: 87, black: 95 } });
        for (let ply = 1; ply <= 40; ply++) {
          const mine = ply % 2 === 1, bad = mine && ply % 8 === 1; // plies 1, 9, 17, 25, 33
          tx.objectStore("moves").put({ gameId: id, ply, ...played[ply - 1], winBefore: 50, winAfter: bad ? 10 : 50, cls: bad ? "blunder" : "best",
            ...(ply === 3 && { winBefore: 95, winAfter: 55, cls: "missedWin" }), ...(ply === 11 && { winBefore: 80, winAfter: 55, cls: "missedWin" }) });
        }
      }
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), { ...opts, played, pgn: game.pgn() });
}

test("an old accuracy is counted again, with its blunders beside it, and the page says so once (416)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seed(page, { rated: 0, oldGame: true });
  await page.goto("/games");
  const row = page.locator("tbody tr").filter({ has: page.getByTestId("accuracy") });
  await expect(row.getByTestId("blunders")).toHaveText("6 blunders");
  const shown = Number(await row.getByTestId("accuracy").textContent());
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(75);

  const note = page.getByTestId("accuracy-note");
  await expect(note).toContainText("Accuracy is stricter now.");
  await page.reload();
  await expect(note).toBeVisible(); // until you have seen it
  await note.getByRole("button", { name: "Got it" }).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(row.getByTestId("blunders")).toBeVisible();
  await expect(note).toHaveCount(0);

  await row.getByRole("link").first().click(); // the review says the same number
  await expect(page.getByTestId("review")).toContainText("(6 blunders)");
});

test("your profile says what rating you played like, from ten games on (417)", async ({ page }) => {
  await seed(page, { rated: 9, oldGame: false });
  await page.goto("/profile");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("played-like")).toHaveCount(0);

  await seed(page, { rated: 40, oldGame: false });
  await page.goto("/profile");
  const played = page.getByTestId("played-like");
  await expect(played.getByRole("heading")).toHaveText("You played like 1500"); // half the points against 1500s
  await expect(played).toContainText("Your last 20 games on Lichess (Blitz). Your rating there: 1400.");
  await expect(played).toContainText("Every 20 games before, newest first: 1500.");
});
