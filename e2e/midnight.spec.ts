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
  await expect(page).toHaveURL(/\/plan$/);
  await page.clock.setFixedTime(NEXT_DAY);
  await page.goBack();
  await expect(page.locator("[data-puzzle-id]")).toHaveCount(1);
  await expect(page.getByTestId("due-skipped")).toHaveCount(0);
});

test("the home page has one main heading, for a new visitor and for a returning player", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#hero-h")).toBeVisible();
  await page.waitForTimeout(1000); // what a second heading would take to load
  await expect(page.locator("h1")).toHaveCount(1);
  await seed(page, []);
  await page.reload();
  await expect(page.locator("#session-h")).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
});
