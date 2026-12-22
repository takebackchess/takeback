import { test, expect } from "@playwright/test";
import { importFixture } from "./helpers";

test("clock trainer: your own long thinks against a clock from the game's time control", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/puzzles/clock");
  await expect(page.getByRole("heading", { level: 1, name: "Beat the clock" })).toBeVisible();
  await expect(page.getByText("No attempts yet.", { exact: false })).toBeVisible();
  // the clock waits for Start; once started, the whole board is on screen without scrolling past the intro
  await expect(page.getByTestId("clock-left")).toHaveCount(0);
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.locator("cg-board")).toBeInViewport({ ratio: 1 });
  // both fixture games are 3+0: 180 s / 40 = 4.5 s, raised to the 5 s floor
  await expect(page.getByTestId("clock-budget")).toHaveText("5 sec for this move");
  await expect(page.getByTestId("clock-left")).toHaveText(/^0:0[1-5]$/);
  await expect(page.getByText(/^Position 1 of \d+$/)).toBeVisible();
  await expect(page.getByTestId("puzzle-status")).toHaveText(/^Your turn: find the best move for (White|Black)\.$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // no move: the clock runs out, the best move is shown and the miss is kept
  const timeout = page.getByTestId("clock-timeout");
  await expect(timeout).toContainText("Time's up. The best move was", { timeout: 10_000 });
  await expect(page.getByTestId("clock-say")).toContainText("Time's up.");
  await expect(timeout.getByRole("link", { name: "Open the game" })).toHaveAttribute("href", /\/games\/lichess%3A\w+\?ply=\d+$/);
  await expect(timeout).toBeFocused(); // the result, read out; Next is the next Tab
  await expect(page.getByTestId("clock-left")).toHaveText("0:00");

  const week = page.getByTestId("clock-progress").getByRole("row", { name: /Last 7 days/ });
  await expect(week.getByRole("cell")).toHaveText(["1", "0%", "100%"]);
  const before = page.getByTestId("clock-progress").getByRole("row", { name: /Before/ });
  await expect(before.getByRole("cell")).toHaveText(["0", "—", "—"]);

  // N moves on; a missed position is asked again next time, and the attempt was saved
  await page.keyboard.press("n");
  await expect(page.getByText(/^Position 2 of \d+$|^No more positions for now/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText(/^Position 1 of \d+$/)).toBeVisible();
  await expect(page.getByTestId("clock-progress").getByRole("row", { name: /Last 7 days/ }).getByRole("cell").first()).toHaveText("1");
});
