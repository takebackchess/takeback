import { test, expect } from "@playwright/test";
import { LICHESS_GAMES } from "./helpers";
import { readFileSync } from "node:fs";
import path from "node:path";

const FIXTURE = readFileSync(path.join(__dirname, "fixtures", "lichess-games.ndjson"), "utf8");
// every fixture game four times, under its own id
const FOUR = FIXTURE.split(/\r?\n/).filter(Boolean)
  .flatMap((l) => [0, 1, 2, 3].map((k) => { const g = JSON.parse(l); g.id = `${g.id}${k}`; return JSON.stringify(g); })).join("\n") + "\n";

test("opponent prep: their branches against your colour, as a sheet and a PGN, never stored", async ({ page }) => {
  const asked: string[] = [];
  await page.route(LICHESS_GAMES, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "application/x-ndjson", body: FOUR });
  });
  await page.goto("/prep");
  await expect(page.getByRole("heading", { level: 1, name: "Opponent prep" })).toBeVisible();
  await page.getByLabel("Opponent's username").fill("DrNykterstein");
  await page.getByRole("radio", { name: "White" }).click();
  await page.getByRole("button", { name: "Build the sheet" }).click();

  // you play White: only their Black games count (1. d4 Nf6 2. Nc3 d5 ...)
  const first = page.getByTestId("prep-branch").first();
  await expect(first).toContainText("1. d4 Nf6");
  // one line to ply 14, no split: a single row
  await expect(page.getByTestId("prep-branch")).toHaveCount(1);
  await expect(first).toContainText("7. Ne5 e6");
  await expect(first).toContainText("4 games, played here: 100%, their score: 100%");
  await page.getByRole("tab", { name: "Your answers" }).click(); // the sheet's second tab
  await expect(page.getByText("No line yet").first()).toBeVisible();
  await page.getByRole("tab", { name: "Their openings" }).click();
  expect(new URL(asked[0]).searchParams.get("color")).toBe("black");
  expect(new URL(asked[0]).searchParams.get("max")).toBe("100");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PGN" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("takeback-prep-DrNykterstein.pgn");
  expect(readFileSync((await file.path())!, "utf8")).toContain("1. d4 Nf6 2. Nc3 d5");
  await expect(page.getByRole("link", { name: "Drill these lines" })).toHaveAttribute("href", "/puzzles/repertoire");

  // the opponent's games were never written to your games
  const stored = await page.evaluate(() => new Promise<number>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const req = open.result.transaction("games").objectStore("games").count();
      req.onsuccess = () => res(req.result);
    };
  }));
  expect(stored).toBe(0);
});

test("opponent prep: an unknown user gets a plain message and a retry", async ({ page }) => {
  let calls = 0;
  await page.route(LICHESS_GAMES, (route) => {
    calls++;
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("/prep");
  await page.getByLabel("Opponent's username").fill("nobody");
  await page.getByRole("button", { name: "Build the sheet" }).click();
  await expect(page.getByTestId("prep-status").getByRole("alert")).toContainText("No games found for nobody");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => calls).toBe(4); // the site, then our proxy, twice
});

test("opponent prep from their PGN, 14 plies deep, saved under an event, opened and deleted", async ({ page }) => {
  // four games of theirs as Black, written "Surname, First" in the file, one with 1.d4, and one they didn't play
  const game = (white: string, black: string, result: string, moves = "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5", round = "1") =>
    `[Event "Club"]\n[Round "${round}"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n\n${moves} ${result}`;
  const pgn = [...["1-0", "0-1", "1/2-1/2", "0-1"].map((r, i) => game("Someone", "Rival, Sam", r, undefined, `${i + 1}`)),
    game("Other", "Rival, Sam", "1-0", "1. d4 Nf6 2. c4 e6"), game("A", "B", "*")].join("\n\n");
  await page.goto("/prep");
  await page.getByRole("radio", { name: "PGN" }).click();
  await page.getByRole("radio", { name: "White" }).click();
  await page.getByLabel("Their name in the PGN").fill("Sam Rival");
  await page.getByLabel("Their games (PGN)").fill(pgn);
  await page.getByLabel("Event (to save the sheet)").fill("Club championship R3");
  await page.getByRole("button", { name: "Build the sheet" }).click();

  // the line to ply 12 as one row, past the old 8, with an exact score (2.5 of 4); 1.d4, played once, a thin row
  const rows = page.getByTestId("prep-branch");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5");
  await expect(rows.first()).toContainText("4 games, played here: 100%, their score: 63%");
  await expect(rows.last()).toContainText("1. d4 Nf6 2. c4 e6");
  await expect(rows.last()).toContainText("Played once,");
  await expect(rows.last()).toHaveAttribute("data-thin", "true");
  await expect(page.getByTestId("prep-event")).toHaveText("Saved as “Club championship R3”.");
  await expect(page.getByTestId("prep-saved")).toHaveCount(1);
  await expect(page.getByTestId("prep-saved")).toContainText("Club championship R3");
  await expect(page.getByTestId("prep-saved")).toContainText(/Sam Rival, \d{1,2} [A-Z][a-z]{2} \d{4}/); // "30 Nov 2026", as elsewhere

  // a link opens the sheet directly (the plan's prep row); an unknown id just shows the page
  const key = await page.evaluate(() => new Promise<string>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const req = open.result.transaction("settings").objectStore("settings").getAllKeys();
      req.onsuccess = () => res(String(req.result.find((k) => String(k).startsWith("prep:"))));
    };
  }));
  await page.goto(`/prep?sheet=${key.slice("prep:".length)}`);
  await expect(page.getByTestId("prep-event")).toHaveText("Saved as “Club championship R3”.");
  await expect(page.getByTestId("prep-branch").first()).toContainText("1. e4 c5");
  await page.goto("/prep?sheet=unknown");
  await expect(page.getByTestId("prep-saved")).toHaveCount(1);
  await expect(page.getByTestId("prep-branch")).toHaveCount(0);

  // opening a saved sheet puts it in the URL, to bookmark; other parameters stay
  await page.goto("/prep?event=x");
  await expect(page.getByLabel("Event (to save the sheet)")).toHaveValue("x"); // a plan link names the event
  await page.getByRole("button", { name: "Open Club championship R3" }).click();
  await expect(page.getByTestId("prep-branch").first()).toContainText("1. e4 c5");
  await expect(page).toHaveURL(new RegExp(`/prep\\?event=x&sheet=${key.slice("prep:".length)}$`));
  await page.getByRole("button", { name: "Delete Club championship R3" }).click();
  await expect(page.getByTestId("prep-saved")).toHaveCount(0);
  await expect(page.getByTestId("prep-branch")).toHaveCount(0);
  await expect(page).toHaveURL(/\/prep\?event=x$/);

  // a quick-prep link, in the fragment so the name never reaches the server: the form filled in, an over-the-board
  // name read from a PGN
  await page.goto(`/prep#${new URLSearchParams({ opponent: "Rival, Sam", event: "Club championship R4" })}`);
  await expect(page.getByLabel("Their name in the PGN")).toHaveValue("Rival, Sam");
  await expect(page.getByLabel("Event (to save the sheet)")).toHaveValue("Club championship R4");
});

test("opponent prep: a PGN over 2 MB is refused with a plain message", async ({ page }) => {
  await page.goto("/prep");
  await page.getByRole("radio", { name: "PGN" }).click();
  await expect(page.getByText("Up to 2 MB; their newest 500 games are read.")).toBeVisible();
  await page.getByLabel("Their name in the PGN").fill("Sam Rival");
  await page.getByLabel("Their games (PGN)").fill("1. e4 e5 ".repeat(230_000));
  await page.getByRole("button", { name: "Build the sheet" }).click();
  await expect(page.getByTestId("prep-status").getByRole("alert")).toContainText("The PGN is over 2 MB.");
  await expect(page.getByTestId("prep-branch")).toHaveCount(0);
});
