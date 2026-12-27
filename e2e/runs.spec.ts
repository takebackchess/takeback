import { test, expect, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";
import { navLink } from "./helpers";

const DIR = path.join(__dirname, "fixtures", "puzzles");
type Tuple = [string, string, string, number, string, string];
const MIX = JSON.parse(readFileSync(path.join(DIR, "mix/1500.json"), "utf8")) as Tuple[];

async function servePuzzles(page: Page) {
  const serve = (route: Route) =>
    route.fulfill({ path: path.join(DIR, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
  await page.route("**/puzzles/**/*.json", serve);
  await page.route("**/puzzles/index.json", serve);
}

async function typeMove(page: Page, move: string) {
  const input = page.getByLabel("Your move");
  await input.fill(move);
  await input.press("Enter");
}

const board = (page: Page) => page.locator("[data-puzzle-id]");

// Waits for a puzzle other than `prev`, then returns its id and its line.
async function nextPuzzle(page: Page, prev?: string) {
  if (prev) await expect(board(page)).not.toHaveAttribute("data-puzzle-id", prev);
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
  const id = (await board(page).getAttribute("data-puzzle-id"))!;
  return { id, row: MIX.find((t) => t[0] === id)! };
}

async function solve(page: Page, prev?: string) {
  const { id, row } = await nextPuzzle(page, prev);
  const moves = row[2].split(" ");
  for (let i = 1; i < moves.length; i += 2) await typeMove(page, moves[i]);
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  return id;
}

async function miss(page: Page, prev?: string) {
  const { row } = await nextPuzzle(page, prev);
  const [, fen, line] = row;
  const [opening, best] = line.split(" ");
  const c = new Chess(fen);
  c.move({ from: opening.slice(0, 2), to: opening.slice(2, 4) });
  const wrong = c.moves({ verbose: true }).find((m) => m.from + m.to !== best.slice(0, 4))!;
  await typeMove(page, wrong.from + wrong.to + (wrong.promotion ?? ""));
}

test("streak: a solve advances, a miss shows the move and ends the run; best on the picker", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles/streak");
  await expect(page.getByText("No runs yet")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  const first = await solve(page);
  await miss(page, first);
  await expect(page.getByTestId("puzzle-status")).toContainText(/Not the move\. The move was \S+\./);
  await expect(page.getByTestId("run-verdict")).toHaveText(/^[^:]+: 1 solved in \d+:\d\d\.$/);
  await expect(page.getByText("New best: 1.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run again" })).toBeVisible();

  await page.getByRole("link", { name: "Back to puzzles" }).click();
  await expect(page.getByTestId("last-streak")).toHaveText("1");
  await expect(page.getByTestId("last-storm")).toHaveText("");
});

test("streak: the 3-puzzle fixture runs out and the run is saved", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles/streak");
  await page.getByRole("button", { name: "Start" }).click();
  let id: string | undefined;
  for (let i = 0; i < 3; i++) id = await solve(page, id);
  await expect(page.getByText("No more puzzles at this level.")).toBeVisible();
  await expect(page.getByTestId("run-verdict")).toHaveText(/^[^:]+: 3 solved in \d+:\d\d\.$/);
  await page.goto("/puzzles");
  await expect(page.getByTestId("last-streak")).toHaveText("3");
});

test("storm: time runs out once; race then has a ghost", async ({ page }) => {
  await servePuzzles(page);
  await page.clock.install();
  await page.goto("/puzzles/storm");
  await expect(page).toHaveTitle("Puzzle storm — Takeback");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("run-clock")).toHaveText(/^(3:00|2:5\d)$/);
  await solve(page);
  await expect(page.getByTestId("run-score")).toHaveText("1");
  await page.clock.fastForward(35_000); // crosses a 30 s mark with no move
  await expect(page.locator("p[aria-live=polite]").filter({ hasText: / left\.$/ })).toHaveText(/^\d:\d0 left\.$/);
  await page.clock.fastForward(200_000);
  await expect(page.getByTestId("run-verdict")).toHaveText(/^[^:]+: 1 solved in \d+:\d\d\.$/);
  await expect(page.locator("[data-puzzle-id]")).toHaveCount(0);
  // the puzzle on the board when time ran out was never finished: not a miss, not listed; the run's puzzles are listed to replay
  await expect(page.getByTestId("run-tally")).toHaveText("0 misses, longest combo 1. New best: 1.");
  const rows = page.getByTestId("run-puzzles").locator("tbody > tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText("Solved");
  await expect(page.locator("p[aria-live=polite]")).toHaveText(""); // no "0:30 left." under the result
  await page.getByRole("button", { name: "Replay puzzle 1" }).click();
  await expect(page.locator('[data-puzzle-id^="replay-"]')).toBeVisible();
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");

  await page.goto("/puzzles/race");
  await expect(page.getByText("Your ghost solved 1.")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("race-score")).toHaveText("You 0, ghost 0");
  await page.goto("/puzzles");
  await expect(page.getByTestId("last-storm")).toHaveText("1");
  await expect(page.getByTestId("last-race")).toHaveText("");
});

test("a run's rules are drawn, Start is on the first screen, and a screen reader gets the sentence", async ({ page }) => {
  await servePuzzles(page);
  for (const [width, height] of [[1366, 650], [390, 740], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/puzzles/storm");
    await expect(page.locator(".c-rules > .c-panel")).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Start" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await expect(page.locator(".c-rules")).toHaveText(/3:00.*\+3 s.*−10 s/);
  await expect(page.getByRole("paragraph").filter({ hasText: "Three minutes on the clock. Each solve adds 3 seconds, each miss costs 10." })).toHaveCount(1);
  await page.goto("/puzzles/streak");
  await expect(page.locator(".c-rules > .c-panel")).toHaveCount(2);
});

test("race with no ghost says so", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles/race");
  await expect(page.getByText("No ghost yet. This run becomes your ghost.")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("race-score")).toHaveText("You 0");
});

test("leaving a storm mid-run discards it", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await servePuzzles(page);
  await page.goto("/puzzles/storm");
  await page.getByRole("button", { name: "Start" }).click();
  await nextPuzzle(page);
  await (await navLink(page, "Main", "Memory")).click();
  await expect(page).toHaveURL(/\/memory$/);
  await (await navLink(page, "Main", "Puzzles")).click();
  // the row's name is its link, under its goal
  await page.getByRole("main").getByText("Be quick", { exact: true }).first().click();
  await page.getByRole("main").getByRole("link", { name: "Storm", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await expect(page.getByRole("main").getByText("No runs yet")).toBeVisible();
  expect(errors).toEqual([]);
});

test("puzzles hub: the sheet of all drills has each run with its last score; the profile charts them", async ({ page }) => {
  await page.goto("/puzzles");
  await expect(page.getByTestId("first-drill")).toBeVisible();
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["puzzleRuns", "games"], "readwrite");
      const day = 864e5, now = Date.now();
      const run = (mode: string, score: number, ago: number) => tx.objectStore("puzzleRuns").add({ mode, score, misses: 0, combo: 0, solves: [], at: now - ago * day, durationMs: 1 });
      // storm: 10 three weeks ago, then 14 and 16 this week (average 15, 5 up); streak: one old run only
      run("storm", 10, 21); run("storm", 14, 2); run("storm", 16, 1); run("streak", 7, 30);
      // a done game so the profile opens
      tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: 0, pgn: "", importedAt: 0, analysis: "done" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  await expect(page.getByTestId("last-storm")).toHaveText("16"); // rendered with the seeded runs: the newest storm
  await page.getByTestId("all-drills").locator("summary").click();
  await expect(page.getByTestId("last-storm")).toBeVisible();
  await expect(page.getByTestId("last-streak")).toHaveText("7");
  await expect(page.getByTestId("last-race")).toHaveText("");

  await page.goto("/profile/thinking");
  const chart = page.getByTestId("run-chart");
  await expect(chart.getByRole("heading", { name: "How fast do you see tactics?" })).toBeVisible();
  await expect(chart.getByTestId("run-chart-answer")).toHaveText("Your best score in Storm is 16, from the last day you played it.");
  await chart.getByText("Show all the numbers").click();
  await expect(chart.getByRole("img", { name: /^Best Storm score per day/ })).toBeVisible();
  await expect(chart.getByRole("table", { name: "Storm scores per day" }).getByRole("row")).toHaveCount(4); // header and 3 days
  await chart.getByLabel("Mode").selectOption("streak");
  await expect(chart.getByText("The chart appears once you have runs on two different days.")).toBeVisible();
});

test("Start can be pressed while the drawn figures still pop in over it", async ({ page }) => {
  await page.goto("/puzzles/storm");
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await page.addStyleTag({ content: ".c-rules .c-bang { animation: none !important; transform: rotate(-24deg) scale(2.2) !important; }" }); // their first frame
  await page.getByRole("button", { name: "Start" }).click({ timeout: 3000 });
  await expect(page.locator("[data-puzzle-id]")).toBeVisible();
});
