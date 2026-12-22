import { test, expect } from "@playwright/test";
import { Chess } from "chess.js";

// The e2e suite never calls the real explorer: /api/explorer is stubbed by position.
const key = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
const after = (...sans: string[]) => { const c = new Chess(); sans.forEach((s) => c.move(s)); return c.fen(); };
const mv = (san: string, games: number) => ({ uci: "", san, games, white: games / 2, draws: 0, black: games / 2 });
const DATA: Record<string, { total: number; moves: ReturnType<typeof mv>[] }> = {
  [key(after("e4"))]: { total: 1000, moves: [mv("e5", 700), mv("c5", 300)] },
  [key(after("e4", "e5", "Nf3"))]: { total: 1000, moves: [mv("Nc6", 600), mv("Nf6", 300), mv("d6", 100)] },
};

test("repertoire gaps: unprepared replies by how often you meet them, and play-outs from there", async ({ page }) => {
  const asked: URL[] = [];
  await page.route("**/api/explorer**", (route) => {
    const url = new URL(route.request().url());
    asked.push(url);
    const fen = url.searchParams.get("fen")!;
    const d = DATA[key(fen)] ?? { total: 100, moves: [mv("Bb5", 100)] };
    return route.fulfill({ json: { fen, topGames: [], ...d } });
  });
  // two blitz games as White, rated 2000: 1. e4 e5 2. Nf3 Nf6
  const rows = (gameId: string) => {
    const c = new Chess();
    return ["e4", "e5", "Nf3", "Nf6"].map((san, i) => {
      const fen = c.fen();
      const m = c.move(san);
      return { gameId, ply: i + 1, fen, san: m.san, uci: m.from + m.to, winBefore: 50, winAfter: 50, bestUci: m.from + m.to, cls: "good" };
    });
  };
  await page.goto("/puzzles/repertoire/gaps");
  await expect(page.getByText(/No repertoire yet/)).toBeVisible(); // the app has opened its database
  await page.evaluate((moves) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "settings"], "readwrite");
      for (const id of ["g1", "g2"]) tx.objectStore("games").put({ id, source: "pgn", white: "me", black: "b", userColor: "white", result: "*", speed: "blitz", date: id === "g1" ? 1 : 2, pgn: '[WhiteElo "2000"]', importedAt: 0, analysis: "done" });
      for (const m of moves) tx.objectStore("moves").put(m);
      tx.objectStore("settings").put({ key: "lichessToken", value: "tok" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), [...rows("g1"), ...rows("g2")]);
  await page.reload();

  await expect(page.getByRole("heading", { level: 1, name: "Repertoire gaps" })).toBeVisible();
  const gaps = page.getByTestId("gap");
  await expect(gaps).toHaveCount(3);
  // Nf6 was met; Nc6 is 60% of a position you always reach, c5 30%, d6 10%
  await expect(gaps.nth(0)).toContainText("1. e4 e5 2. Nf3");
  await expect(gaps.nth(0)).toContainText("2... Nc6");
  await expect(gaps.nth(0)).toContainText("About 1 game in 2 as White");
  await expect(gaps.nth(0)).toContainText(/Most played and best score: .?Bb5.?/); // moves sit in direction isolates (Hebrew)
  await expect(gaps.nth(1)).toContainText("1... c5");
  await expect(gaps.nth(2)).toContainText("About 1 game in 10 as White");
  await expect(page.getByTestId("gaps-status")).toContainText("Positions checked: 2 of 2.");
  await expect(page.getByText("Rated 1800–2200, Blitz")).toBeVisible();
  const lichess = asked.filter((u) => u.searchParams.get("db") === "lichess");
  expect(lichess.length).toBe(asked.length);
  expect(lichess[0].searchParams.get("ratings")).toBe("1800,2000");
  expect(lichess[0].searchParams.get("speeds")).toBe("blitz");

  // where the prep ends: after 2. Nf3, no line of yours follows
  await expect(page.getByTestId("prep-end")).toHaveCount(1);
  await expect(page.getByTestId("prep-end")).toContainText("1. e4 e5 2. Nf3");

  await gaps.nth(0).getByRole("link", { name: /Play it out/ }).click();
  await expect(page).toHaveURL(/\/puzzles\/playout\?/);
  const url = new URL(page.url());
  expect(url.searchParams.get("fen")).toBe(after("e4", "e5", "Nf3", "Nc6"));
  expect(url.searchParams.get("side")).toBe("w");
  await expect(page.getByText("Play on from here", { exact: true })).toBeVisible();
  await expect(page.getByText("Move 0 of 15")).toBeVisible();
  await expect(page.getByText("Play on from here", { exact: true }).locator("..")).toBeFocused(); // focus is not lost to the page
  await expect(page.getByTestId("playout-position")).toContainText("White:"); // the position in words
  await expect(page.getByLabel("Your move")).toBeEnabled(); // your move: the engine has not been asked

  // a second visit asks the explorer nothing: the answers are cached for a week
  const before = asked.length;
  await page.goto("/puzzles/repertoire/gaps");
  await expect(page.getByTestId("gap")).toHaveCount(3);
  expect(asked.length).toBe(before);
});
