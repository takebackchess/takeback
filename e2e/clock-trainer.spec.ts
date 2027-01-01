import { test, expect, type Page } from "@playwright/test";
import { importFixture } from "./helpers";

const budget = (page: Page) => page.getByTestId("clock-budget");

/** Presses Start and hands the page's own clock to the test, so 30 seconds need no waiting. */
async function begin(page: Page) {
  await page.clock.install();
  await page.goto("/puzzles/clock");
  await page.getByRole("button", { name: "Start" }).click();
}

// 418: ten positions with a clear answer, a clock of 30 seconds that follows you, and a board that stays open at 0:00
test("clock trainer without games: ten easy puzzles; time up keeps the board open and adds 5 seconds", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await begin(page);
  await expect(page.locator("cg-board")).toBeInViewport({ ratio: 1 });
  await expect(budget(page)).toHaveText("30 sec for this move");
  await expect(page.getByText("Position 1 of 10", { exact: true })).toBeVisible();
  await expect(page.getByTestId("clock-from")).toHaveText("Puzzle");
  await expect(page.getByRole("button", { name: "Show the move" })).toBeVisible(); // a way past from the start (450)
  await expect(page.getByTestId("clock-pace")).toHaveText("30 sec for each move.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.clock.runFor(31_000);
  await expect(page.getByTestId("clock-left")).toHaveText("0:00");
  await expect(page.getByTestId("clock-up")).toHaveText("Time's up. Take as long as you need.");
  await expect(page.getByTestId("clock-say")).toHaveText("Time's up. Take as long as you need.");
  await expect(page.getByText("The best move was")).toHaveCount(0); // the answer stays hidden
  await expect(page.getByTestId("puzzle-status")).toHaveText(/^Your turn/);
  await expect(page.getByTestId("clock-pace")).toHaveText("You began with 30 sec. Now you get 35 sec.");

  await page.getByRole("button", { name: "Show the move" }).click();
  const shown = page.getByTestId("clock-shown");
  await expect(shown).toContainText("The best move was");
  await expect(shown).toBeFocused();
  await expect(shown.getByRole("link", { name: "Open the game" })).toHaveCount(0); // a puzzle has none
  await expect(page.getByTestId("look-engine")).toBeVisible(); // the answer is out (392)

  await page.keyboard.press("n");
  await expect(page.getByText("Position 2 of 10", { exact: true })).toBeVisible();
  await expect(budget(page)).toHaveText("35 sec for this move");

  // "No clock": the same position goes on without one, and the next visit remembers both
  await page.getByRole("checkbox", { name: "No clock" }).check();
  await expect(page.getByTestId("clock-left")).toHaveCount(0);
  await expect(page.getByText("Position 2 of 10", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show the move" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "No clock" })).toBeChecked();
  await page.getByRole("checkbox", { name: "No clock" }).uncheck();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(budget(page)).toHaveText("35 sec for this move");
});

// 420, 421: the round ends with what you found and a way on
test("clock trainer: a round ends with its score, ten more, and a way back", async ({ page }) => {
  await begin(page);
  await page.getByRole("checkbox", { name: "No clock" }).check();
  for (let n = 1; n <= 10; n++) {
    await expect(page.getByText(`Position ${n} of 10`, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Show the move" }).click();
    await page.keyboard.press("n");
  }
  const end = page.getByTestId("clock-end");
  await expect(end).toContainText("0 of 10 found.");
  await expect(end).toBeFocused();
  await expect(page.getByRole("link", { name: "Back to puzzles" })).toHaveAttribute("href", "/puzzles");
  await page.keyboard.press("n"); // nothing left for the key to do
  await expect(end).toBeVisible();
  await page.getByRole("button", { name: "Ten more" }).click();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("Position 1 of 10", { exact: true })).toBeVisible();
  await expect(end).toHaveCount(0);
});

test("clock trainer: your own positions first, from a 3+0 game, on 30 seconds too", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  await begin(page);
  await expect(budget(page)).toHaveText("30 sec for this move");
  await expect(page.getByText("Position 1 of 10", { exact: true })).toBeVisible();
  await expect(page.getByTestId("clock-from")).toHaveText("From your game");
  await page.clock.runFor(31_000);
  await page.getByRole("button", { name: "Show the move" }).click();
  await expect(page.getByTestId("clock-shown").getByRole("link", { name: "Open the game" })).toHaveAttribute("href", /\/games\/lichess%3A\w+\?ply=\d+$/);
});
