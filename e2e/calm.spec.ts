import { test, expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";
import { TAGS_VERSION } from "../lib/analysis/tags";
import { readFileSync } from "node:fs";
import path from "node:path";
import { importFixture } from "./helpers";

// a first visit: nothing asked for yet, so the pages clear themselves (the other files keep everything on the page)
test.use({ storageState: { cookies: [], origins: [] } });

const DIR = path.join(__dirname, "fixtures", "puzzles");
const MIX = JSON.parse(readFileSync(path.join(DIR, "mix/1500.json"), "utf8")) as [string, string, string][];

for (const width of [1366, 375]) test(`solving: only the board, what to do and the way out, until everything is asked for (${width} px)`, async ({ page }) => {
  await page.route(/\/puzzles\/.*\.json$/, (route) => route.fulfill({ path: path.join(DIR, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) }));
  await page.setViewportSize({ width, height: 800 });
  await page.goto("/puzzles");
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status"), nav = page.locator(".site-nav"), box = page.getByLabel("Your move");
  await expect(status).toContainText("Your turn");
  await expect(nav).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
  await expect(page.getByTestId("solo-stop")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // the box to type in waits behind its button, takes the cursor, and is there from then on
  await expect(box).toBeHidden();
  await page.getByTestId("type-instead").click();
  await expect(box).toBeFocused();

  // the judged move colours its squares and carries its sign
  const id = await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id");
  await box.fill(MIX.find((t) => t[0] === id)![2].split(" ")[1]);
  await box.press("Enter");
  await expect(page.locator('[data-sign="right"]').first()).toBeVisible();
  await expect(status).toContainText(/Correct\.|Solved\./);

  // everything comes back when asked, and stays back
  await page.getByTestId("solo-all").click();
  await expect(nav).toBeVisible();
  await page.reload();
  await expect(status).toContainText("Your turn");
  await expect(nav).toBeVisible();
  await expect(box).toBeVisible();

  // Escape is the Stop button
  await page.getByTestId("focus-toggle").click();
  await expect(nav).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/puzzles$/);
  await expect(page.getByRole("heading", { level: 1, name: "Puzzles", exact: true })).toBeVisible(); // the page has arrived
  await expect(nav).toBeVisible();
});

test("a game review shows the board and one mistake at a time; the rest waits behind Show all details", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  await page.goto(`/games/${encodeURIComponent("lichess:HqjDTU4A")}`);
  const nav = page.locator(".site-nav"), panel = page.getByTestId("mistake-panel"), moves = page.getByTestId("move");
  await expect(panel).toBeVisible();
  await expect(nav).toBeHidden();
  await expect(moves).toHaveCount(0);
  await panel.getByRole("button", { name: "Show the better move" }).click();
  await expect(panel).toContainText("The better move was");

  await page.getByTestId("review-all").click();
  await expect(moves).toHaveCount(91);
  await expect(nav).toBeVisible();
  await page.reload();
  await expect(moves).toHaveCount(91);
  await page.getByRole("button", { name: "One mistake at a time" }).click();
  await expect(panel).toBeVisible();
  await expect(nav).toBeHidden();
});

test("the simple review says which game it is, why the move was bad, and shows the opponent's answer (449, 455)", async ({ page }) => {
  const c = new Chess(), flaw = { cls: "blunder", winBefore: 52, winAfter: 8 };
  const moves = ["e4", "e5", "Qh5", "Nc6", "Qxe5+", "Nxe5"].map((san, i) => {
    const fen = c.fen(), m = c.move(san);
    return { ply: i + 1, fen, san, uci: m.from + m.to, score: { cp: 0 }, bestUci: i === 4 ? "f1c4" : m.from + m.to, bestLine: [san], ...(i === 4 && flaw) };
  });
  await page.goto("/puzzles/defence");
  await expect(page.getByText(/No positions yet/)).toBeVisible(); // the app has opened its database
  await page.evaluate(({ moves, tagsVersion }) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      const put = (id: string, game: object, tags: string[]) => {
        tx.objectStore("games").put({ id, userColor: "white", speed: "blitz", date: Date.UTC(2026, 11, 21, 12), pgn: "", importedAt: 0, analysis: "done", tagsVersion, ...game });
        for (const m of moves) tx.objectStore("moves").put({ gameId: id, ...m });
        tx.objectStore("mistakes").put({ id: `${id}:5`, gameId: id, ply: 5, fen: moves[4].fen, playedUci: moves[4].uci, bestUci: moves[4].bestUci, tags, winDrop: 44, phase: "opening", cls: "blunder" });
      };
      put("g1", { source: "lichess", white: "mia", black: "quietrook", result: "0-1" }, ["wrong_trade", "hung_piece"]);
      put("g2", { source: "pgn", white: "Ann", black: "Ben", result: "0-1" }, ["wrong_trade"]);
      put("g3", { source: "pgn", white: "?", black: "?", result: "1/2-1/2", undated: true }, []);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), { moves, tagsVersion: TAGS_VERSION });

  const line = page.getByTestId("calm-game"), why = page.getByTestId("why"), panel = page.getByTestId("mistake-panel"), arrow = page.locator(".cg-shapes line[marker-end]");
  await page.goto("/games/g1");
  await expect(line).toHaveText("You lost to quietrook, 21 Dec 2026.");
  await expect(why).toHaveText("You left a piece where your opponent could win material by taking it.");
  await expect(panel).toContainText("The arrow shows your opponent's best answer: Nxe5.");
  await expect(arrow.first()).toBeAttached();
  await panel.getByRole("button", { name: "Show the better move" }).click();
  await expect(panel).toContainText("The better move was Bc4.");
  await expect(panel).not.toContainText("best answer");

  // a pasted game does not know which side was yours; a tag that gives no reason leaves the plain sentence
  await page.goto("/games/g2");
  await expect(line).toHaveText("Black won. Ann vs Ben, 21 Dec 2026.");
  await expect(why).toHaveText("This move gave away a lot, usually a piece or the game.");
  await page.goto("/games/g3");
  await expect(line).toHaveText("Draw.");
});

test("Escape on the promotion choice puts the pawn back; only the next one leaves (456)", async ({ page }) => {
  await page.goto(`/puzzles/playout?fen=${encodeURIComponent("8/P6k/8/8/8/8/6K1/8 w - - 0 1")}`);
  const stop = page.getByTestId("solo-stop"), choice = page.getByRole("group", { name: "Promote to" });
  await expect(stop).toBeVisible();
  const box = (await page.locator("cg-board").boundingBox())!, sq = box.width / 8;
  const promote = async () => {
    await page.mouse.click(box.x + sq / 2, box.y + sq * 1.5); // a7
    await page.mouse.click(box.x + sq / 2, box.y + sq / 2); // a8
    await expect(choice).toBeVisible();
  };
  await promote();
  await page.keyboard.press("Escape");
  await expect(choice).toHaveCount(0);
  await expect(stop).toBeVisible();
  await promote(); // the pawn is back and can be played again
  await page.evaluate(() => (document.activeElement as HTMLElement).blur()); // also with the focus somewhere else
  await page.keyboard.press("Escape");
  await expect(choice).toHaveCount(0);
  await expect(stop).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".site-nav")).toBeVisible();
});

// Two Italian games: a quiet middlegame move that is also a critical moment, and one a knight down.
async function seed(page: Page) {
  await page.goto("/puzzles/defence");
  await expect(page.getByText(/No positions yet/)).toBeVisible(); // the app has opened its database
  await page.evaluate((tagsVersion) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      const put = (id: string, fen: string, cp: number, winBefore: number, winAfter: number, cls: string, critical?: object[]) => {
        tx.objectStore("games").put({ id, source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: 1, pgn: "", importedAt: 0, analysis: "done", tagsVersion, critical }); // current tags, so nothing is re-tagged
        tx.objectStore("moves").put({ gameId: id, ply: 17, fen, san: "b4", uci: "b2b4", score: { cp }, winBefore, winAfter, gap: 20, bestUci: "b1d2", bestLine: ["Nbd2", "Ba7", "h3", "Re8", "Nf1"], cls });
        tx.objectStore("mistakes").put({ id: `${id}:17`, gameId: id, ply: 17, fen, playedUci: "b2b4", bestUci: "b1d2", tags: ["conversion"], winDrop: winBefore - winAfter, phase: "middlegame", cls });
      };
      const quiet = "r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP1N2/1P3PPP/RNBQR1K1 w - - 0 9";
      put("p1", quiet, -40, 55, 44, "inaccuracy", [{ id: "p1:17", gameId: "p1", ply: 17, fen: quiet, bestUci: "b1d2", gap: 20, found: false, date: 1 }]);
      put("d1", "r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP4/1P3PPP/RNBQR1K1 w - - 0 9", -450, 30, 17, "mistake");
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), TAGS_VERSION);
}

/** The menu and the title are gone, the way out is there, and the board and what to do fit the screen.
 *  The full page is one press away, and so is the way back to this one. */
async function clear(page: Page, scrolls = false) {
  await expect(page.getByTestId("solo-stop")).toBeVisible();
  await expect(page.locator(".site-nav")).toBeHidden();
  await expect(page.locator("footer")).toBeHidden();
  const board = (await page.locator("cg-board").first().boundingBox())!, height = page.viewportSize()!.height;
  expect(board.y).toBeGreaterThanOrEqual(0);
  expect(board.y + board.height).toBeLessThanOrEqual(height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (!scrolls) expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  await page.getByTestId("solo-all").click();
  await expect(page.locator(".site-nav")).toBeVisible();
  await page.getByTestId("focus-toggle").click(); // exactly one on the page
  await expect(page.locator(".site-nav")).toBeHidden();
  await page.keyboard.press("z");
  await expect(page.locator(".site-nav")).toBeVisible();
  await page.keyboard.press("z");
  await expect(page.locator(".site-nav")).toBeHidden();
}

for (const [width, height] of [[1366, 768], [375, 667]]) {
  // on a phone the page may scroll below the board: there is no column beside it
  const phone = width < 400;

  test(`every page with a position to solve clears itself (${width} px)`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await seed(page);
    for (const [route, ask] of [
      ["/puzzles/defence", "You are worse: find the most stubborn defence."],
      ["/puzzles/positional", "No tactic here: find the best plan move."],
      ["/puzzles/deep", "Main line"],
      ["/puzzles/judge", "How do you stand here?"],
      ["/puzzles/playout?id=p1%3A17", "Resign"],
    ]) await test.step(route, async () => {
      await page.goto(route);
      await expect(page.getByRole("main").getByText(ask, { exact: true })).toBeVisible();
      await clear(page, phone);
    });

    await page.goto("/openings/basics");
    await expect(page.getByTestId("basics-ask")).toBeVisible();
    await clear(page, phone);
    await page.goto("/puzzles/endgames");
    await expect(page.locator(".site-nav")).toBeVisible(); // the list keeps its menu
    await page.getByTestId("endgame-next-opp-1").getByRole("button", { name: /Start/ }).click();
    await expect(page.getByTestId("endgame-task")).toBeVisible();
    await clear(page, phone);
    await page.keyboard.press("Escape"); // back to the list
    await expect(page.getByTestId("endgame-next-opp-1")).toBeVisible();
    await expect(page.locator(".site-nav")).toBeVisible();
  });

  test(`guess the master's move: the whole board on the screen, and the judged move takes its colour (${width} px)`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await page.goto("/masters/guess");
    await page.getByRole("main").getByRole("button", { name: /^Play / }).first().click();
    await expect(page.getByTestId("type-instead")).toBeVisible();
    await clear(page, phone);
    const box = page.getByLabel("Your move");
    await page.getByTestId("type-instead").click();
    await box.fill("Qxf7+"); // the queen for a pawn
    await box.press("Enter");
    await expect(page.locator('[data-sign="wrong"]').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("[data-sign]")).toHaveCount(0); // and the game goes on with the master's own move
    await page.keyboard.press("Escape");
    await expect(page.locator(".site-nav")).toBeVisible();
  });
}
