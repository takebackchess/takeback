import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

// A page left open, or left waiting in a hidden <Activity>, over midnight.
type Tuple = [string, string, string, number, string, string];
const MIX = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "puzzles", "mix", "1500.json"), "utf8")) as Tuple[];
const EVENING = new Date("2026-12-10T23:50:00"), NEXT_DAY = new Date("2026-12-11T00:10:00");

/** An analysed game, and missed puzzles due at the given times. */
async function seed(page: Page, dues: Date[]) {
  await page.evaluate((rows) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "settings"], "readwrite");
      tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: 0, pgn: "", importedAt: 0, analysis: "done" });
      for (const r of rows) tx.objectStore("settings").put(r);
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), dues.map((due, i) => {
    const [id, fen, moves, rating, themes] = MIX[i];
    return { key: `missed:${id}`, value: { due: due.getTime(), state: 2, reps: 1, puzzle: { id, fen, moves: moves.split(" "), rating, themes: themes.split(" ") } } };
  }));
}

test("a session finished after midnight closes the day it was started on, not the new one", async ({ page }) => {
  await page.clock.install({ time: EVENING });
  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toBeVisible(); // the database exists now
  await seed(page, [new Date("2026-12-10T12:00:00"), new Date("2026-12-11T00:05:00")]);
  await page.goto("/");
  await page.getByRole("button", { name: "Draw panel 1" }).click();
  await expect(page.locator("[data-puzzle-id]")).toHaveAttribute("data-puzzle-id", MIX[0][0]);
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn", { timeout: 30_000 });
  await page.clock.setFixedTime(NEXT_DAY);
  await page.clock.resume(); // the replies are played on a timer
  const line = MIX[0][2].split(" ");
  for (let i = 1; i < line.length; i += 2) {
    await page.getByLabel("Your move").fill(line[i]);
    await page.getByLabel("Your move").press("Enter");
    if (i + 2 < line.length) await expect(page.getByTestId("puzzle-status")).toContainText("Correct.");
  }
  await page.getByRole("button", { name: "Next puzzle" }).click();
  await expect(page.getByTestId("session-total")).toBeVisible();
  // the new day has a session of its own
  await page.reload();
  await page.getByRole("button", { name: "Draw panel 1" }).click();
  await expect(page.locator("[data-puzzle-id]")).toHaveAttribute("data-puzzle-id", MIX[1][0]);
});

test("what was put away on Due today is asked again the next day, on a page that was never closed", async ({ page }) => {
  await page.clock.install({ time: EVENING });
  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toBeVisible();
  await seed(page, [new Date("2026-12-10T12:00:00"), new Date("2026-12-10T13:00:00")]);
  await page.goto("/due");
  await expect(page.getByTestId("due-count")).toHaveText("2 due");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.locator("[data-puzzle-id]")).toHaveCount(0);
  await page.locator("main a[href='/plan']:visible").click();
  await expect(page).toHaveURL(/\/plan$/);
  await page.goBack(); // the same evening they stay away
  await expect(page.getByTestId("due-count")).toHaveText("0 of 2 done"); // skipped is not done
  await expect(page.getByTestId("due-skipped")).toHaveText("Skipped: 2. They stay due.");
  await page.goForward();
  await expect(page.getByTestId("plan-memory")).toBeVisible(); // the address changes first: the due page is left only once this one shows
  await page.clock.setFixedTime(NEXT_DAY);
  await page.goBack();
  await expect(page.locator("[data-puzzle-id]")).toHaveCount(1);
  await expect(page.getByTestId("due-skipped")).toHaveCount(0);
});

test("the home page has one main heading, for a new visitor and for a returning player", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".o-home h1")).toBeVisible();
  await page.waitForTimeout(1000); // what a second heading would take to load
  await expect(page.locator("h1")).toHaveCount(1);
  await seed(page, []);
  await page.reload();
  await expect(page.locator("#session-h")).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
});

test("a session left halfway still counts for its day", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-10T20:00:00") });
  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toBeVisible();
  await seed(page, [new Date("2026-12-10T12:00:00"), new Date("2026-12-10T13:00:00")]);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2 panels to draw.");
  await page.getByRole("button", { name: "Draw panel 1" }).click();
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn", { timeout: 30_000 });
  const line = MIX[0][2].split(" ");
  for (let i = 1; i < line.length; i += 2) {
    await page.getByLabel("Your move").fill(line[i]);
    await page.getByLabel("Your move").press("Enter");
    if (i + 2 < line.length) await expect(page.getByTestId("puzzle-status")).toContainText("Correct.");
  }
  await expect(page.getByRole("button", { name: "Next puzzle" })).toBeVisible();
  // never finished: the next day the week still has it
  await page.clock.setFixedTime(new Date("2026-12-11T09:00:00"));
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^This week: 1 session, 1 of 1/);
});

/** Solves the position on the board, MIX[n]. */
async function solve(page: Page, n: number) {
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn", { timeout: 30_000 });
  const line = MIX[n][2].split(" ");
  for (let i = 1; i < line.length; i += 2) {
    await page.getByLabel("Your move").fill(line[i]);
    await page.getByLabel("Your move").press("Enter");
    if (i + 2 < line.length) await expect(page.getByTestId("puzzle-status")).toContainText("Correct.");
  }
  await expect(page.getByRole("button", { name: "Next puzzle" })).toBeVisible();
}
const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /session|week/.test(k)));
/** Two tabs on the day's page, with three positions due. */
async function twoTabs(a: Page) {
  await a.goto("/plan");
  await expect(a.getByTestId("plan-memory")).toBeVisible();
  const hour = 3_600_000;
  await seed(a, [3, 2, 1].map((h) => new Date(Date.now() - h * hour)));
  const b = await a.context().newPage();
  for (const p of [a, b]) {
    await p.goto("/");
    await expect(p.getByRole("heading", { level: 1 })).toHaveText("3 panels to draw.");
  }
  return b;
}

test("two open tabs play one day: neither forgets what the other finished", async ({ page: a }) => {
  const b = await twoTabs(a);
  await a.getByRole("button", { name: "Draw panel 1" }).click();
  await solve(a, 0);
  await a.getByRole("button", { name: "Next puzzle" }).click();
  await solve(a, 1);
  // the other tab leaves out what is done, and goes on from there
  await b.getByRole("button", { name: "Draw panel 3" }).click();
  await solve(b, 2);
  await expect.poll(() => a.evaluate(() => JSON.parse(localStorage.getItem("blindspot:session")!).done.length)).toBe(3);
  await a.goto("/overview");
  await expect(a.getByRole("heading", { level: 1 })).toHaveText(/^This week: 1 session, 3 of 3/);
});

test("data deleted in one tab does not come back from another", async ({ page: a }) => {
  const b = await twoTabs(a);
  await b.getByRole("button", { name: "Draw panel 1" }).click();
  await solve(b, 0);
  await b.getByRole("button", { name: "Next puzzle" }).click();
  await expect(b.getByTestId("puzzle-status")).toContainText("Your turn");
  expect((await kept(a)).length).toBe(2);
  await a.goto("/settings");
  a.once("dialog", (d) => void d.accept());
  await a.getByRole("button", { name: "Delete all data on this device" }).click();
  await expect(b.getByRole("alert").filter({ hasText: "Your data was deleted in another tab." })).toBeVisible();
  await expect(b.getByText("panels to draw")).toHaveCount(0);
  expect(await kept(b)).toEqual([]);
  await b.reload();
  await expect(b.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(b.getByText("Your data was deleted in another tab.")).toHaveCount(0);
  expect(await kept(b)).toEqual([]);
});
