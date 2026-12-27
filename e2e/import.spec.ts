import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { importFixture, stubLichessGames, CHESSCOM_GAMES, LICHESS_GAMES } from "./helpers";

test("the overview before any import is the blank sheet, not an empty page", async ({ page }) => {
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No games imported yet.");
  // the same sheets with nothing written: the week's seven days, today yellow
  await expect(page.getByTestId("overview-week").getByRole("row")).toHaveCount(8);
  await expect(page.getByTestId("overview-week").locator('tr[aria-current="date"]')).toHaveCount(1);
  await expect(page.getByTestId("overview-next").getByRole("link", { name: "Import your games" })).toHaveAttribute("href", "/import");
});

test("import fixture, both games get analysed", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  const rows = page.locator("tbody tr:has(td)");
  for (const i of [0, 1]) await expect(rows.nth(i).getByTestId("accuracy")).toHaveText(/^\d+\.\d$/);
});

test("the first import sets the level from the games' ratings and says so once", async ({ page }) => {
  await stubLichessGames(page, { ratings: true });
  await page.goto("/import");
  await page.getByLabel("Lichess username").fill("DrNykterstein");
  await page.getByRole("button", { name: "Import from Lichess" }).click();
  const line = page.getByTestId("import-calibrated");
  await expect(line).toHaveText("Level set to “Strong player” from your games (rating about 3177). Change in Settings.");
  await line.getByRole("link", { name: "Change in Settings" }).click();
  await expect(page.getByRole("group", { name: "Your level" }).getByRole("radio", { name: "Strong player" })).toBeChecked();
  // at the strong level jokes start off; coach tips stay on
  await expect(page.getByRole("checkbox", { name: "Jokes" })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Coach tips" })).toBeChecked();
});

test("a first fetch from the home page sets the level and says so under Today", async ({ page }) => {
  await stubLichessGames(page, { ratings: true });
  await page.goto("/settings");
  const prefs = page.getByRole("region", { name: "Accounts and analysis" });
  await prefs.getByLabel("Lichess username").fill("DrNykterstein");
  await expect(prefs.getByRole("status")).toHaveText("Settings saved.");
  // Fetch new games shows to returning players only: one unrated PGN game, which leaves the level to this fetch
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("games", "readwrite");
      tx.objectStore("games").put({ id: "p1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: 1, pgn: "", importedAt: 0, analysis: "done" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.goto("/overview");
  await page.getByRole("main").getByRole("button", { name: "Fetch new games" }).click();
  const line = page.getByTestId("fetch-calibrated");
  await expect(line).toHaveText("Level set to “Strong player” from your games (rating about 3177). Change in Settings.", { timeout: 30_000 });
  await expect(line.getByRole("link", { name: "Change in Settings" })).toHaveAttribute("href", "/settings");
});

test("Lichess games stored without ratings (imported before ratings were kept) keep a long-time user's default level", async ({ page }) => {
  await importFixture(page); // site games without a rating: imported before ratings were stored
  // the same two games under new ids, with their ratings: a later import must not switch this user
  const again = readFileSync(path.join(__dirname, "fixtures", "lichess-games.ndjson"), "utf8").trim().split("\n")
    .map((l) => { const g = JSON.parse(l); g.id = `${g.id}x`; return JSON.stringify(g); }).join("\n") + "\n";
  await page.unroute(LICHESS_GAMES);
  await page.route(LICHESS_GAMES, (route) => route.fulfill({ status: 200, contentType: "application/x-ndjson", body: again }));
  await page.goto("/import");
  await page.getByLabel("Lichess username").fill("DrNykterstein");
  await page.getByRole("button", { name: "Import from Lichess" }).click();
  await expect(page.getByTestId("import-status")).toContainText("Imported 2 games");
  await expect(page.getByTestId("import-calibrated")).toHaveCount(0);
  await page.goto("/settings");
  const levels = page.getByRole("group", { name: "Your level" }).getByRole("radio");
  await expect(levels.first()).toBeVisible();
  await expect(levels.and(page.locator(":checked"))).toHaveCount(0); // still the default: none was picked, none was set from the games
});

test("unknown user shows a clear message", async ({ page }) => {
  await page.route(LICHESS_GAMES, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/import");
  await page.getByLabel("Lichess username").fill("nobody");
  await page.getByRole("button", { name: "Import from Lichess" }).click();
  await expect(page.getByTestId("import-status")).toHaveText("No games found for nobody");
});

test("PGN with your names: each game's colour from its players, the rest skipped and counted; names remembered", async ({ page }) => {
  const game = (white: string, black: string, moves: string) =>
    `[Event "Club"]\n[White "${white}"]\n[Black "${black}"]\n[Result "*"]\n[TimeControl "40/5400+30:1800+30"]\n\n${moves} *`;
  const pgn = [game("Doe, Jo", "Rival One", "1. e4 e5 2. Nf3"), game("Rival Two", "Jo Doe", "1. d4 d5 2. c4"), game("A", "B", "1. c4 c5")].join("\n\n");
  await page.goto("/import");
  await page.getByLabel("Your name(s) in PGN files").fill("Jo Doe, jdoe");
  await expect(page.getByLabel("I played")).toHaveCount(0); // names replace the one colour for the file
  await page.getByLabel("PGN text").fill(pgn);
  await page.getByRole("button", { name: "Import PGN" }).click();
  await expect(page.getByTestId("import-status")).toHaveText("Imported 2 games (1 game skipped: neither player matched your names)");

  // classical, from the FIDE time control: the games list's speed column and filter know it
  await page.goto("/games");
  await expect(page.locator("tbody tr:has(td)")).toHaveCount(2);
  await expect(page.locator("tbody tr:has(td)").first()).toContainText("Classical");

  await page.goto("/import");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2 games imported."); // a fact once there are games
  await expect(page.getByLabel("Your name(s) in PGN files")).toHaveValue("Jo Doe, jdoe");
  await page.getByLabel("Your name(s) in PGN files").fill("");
  await expect(page.getByLabel("I played")).toBeVisible();
});

test("PGN without a time control takes the speed you choose", async ({ page }) => {
  await page.goto("/import");
  await page.getByLabel("PGN text").fill(`[Event "Club"]\n[White "a"]\n[Black "b"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 *`);
  await page.getByRole("form", { name: "Paste or upload PGN" }).getByText("More", { exact: true }).click(); // the speed waits under More
  await page.getByLabel("These games are").selectOption("rapid");
  await page.getByRole("button", { name: "Import PGN" }).click();
  await expect(page.getByTestId("import-status")).toHaveText(/^Imported 1 game/);
  await expect(page.getByLabel("PGN text")).toHaveValue(""); // done with: a second click would only skip it
  await page.goto("/games");
  await expect(page.locator("tbody tr:has(td)").first()).toContainText("Rapid");
});

test("Chess.com: a speed filter and a since date; months before it aren't fetched", async ({ page }) => {
  const archives = ["2024/01", "2024/02"].map((m) => `https://api.chess.com/pub/player/myself/games/${m}`);
  const game = (n: number, time_class: string, iso: string) => ({ url: `https://www.chess.com/game/live/${n}`, pgn: '[Result "*"]\n\n1. e4 e5 *',
    end_time: Date.parse(iso) / 1000, rules: "chess", time_class, time_control: "600", white: { username: "myself" }, black: { username: "op" } });
  const asked: string[] = [];
  await page.route(CHESSCOM_GAMES, (route) => {
    const url = route.request().url();
    asked.push(url);
    const body = /[/=]02$/.test(url) ? { games: [game(1, "rapid", "2024-02-03T12:00:00Z"), game(2, "blitz", "2024-02-04T12:00:00Z")] }
      : /[/=]01$/.test(url) ? { games: [game(3, "rapid", "2024-01-03T12:00:00Z")] } : { archives };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto("/import");
  const cc = page.getByRole("form", { name: "Chess.com" });
  await cc.getByLabel("Chess.com username").fill("myself");
  await cc.getByText("More", { exact: true }).click(); // the speed and date filters wait under More
  await cc.getByLabel("Speed").selectOption("rapid");
  await cc.getByLabel("Since").fill("2024-02-03"); // January ends more than the day's slack before it
  await cc.getByRole("button", { name: "Import from Chess.com" }).click();
  await expect(page.getByTestId("import-status")).toContainText("Imported 1 game");
  expect(asked.some((u) => /[/=]01$/.test(u))).toBe(false);
});

test("older games: offered once a player has games here, and fetched from before the oldest one", async ({ page }) => {
  await stubLichessGames(page);
  await page.goto("/import");
  await expect(page.getByRole("button", { name: "Get older games" })).toHaveCount(0);
  await page.getByLabel("Lichess username").fill("DrNykterstein");
  await page.getByLabel("Max games (1–300)").first().fill("2"); // as many as come: there may be older ones
  await page.getByRole("button", { name: "Import from Lichess" }).click();
  await expect(page.getByTestId("import-status")).toContainText("Imported 2 games");
  const oldest = Math.min(...readFileSync(path.join("e2e", "fixtures", "lichess-games.ndjson"), "utf8").trim().split(/\r?\n/).map((l) => JSON.parse(l).createdAt));
  let asked = "";
  await page.route(LICHESS_GAMES, (route) => { asked = route.request().url(); return route.fulfill({ contentType: "application/x-ndjson", body: "" }); });
  await page.getByRole("button", { name: "Get older games" }).click();
  await expect(page.getByTestId("import-status")).toHaveText("No older games found: you have them all.");
  const q = new URL(asked).searchParams;
  expect([q.get("until"), q.get("max"), q.get("since")]).toEqual([String(oldest - 1), "300", null]);
  // the beginning is remembered: nothing more is asked for
  asked = "";
  await page.getByRole("button", { name: "Get older games" }).click();
  await expect(page.getByTestId("import-status")).toHaveText("No older games found: you have them all.");
  expect(asked).toBe("");
});
