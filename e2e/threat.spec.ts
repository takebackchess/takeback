import { test, expect } from "@playwright/test";
import { importFixture } from "./helpers";

test("threat drill: name the opponent's threat in your own games", async ({ page }) => {
  test.setTimeout(480_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/puzzles/threat");
  await expect(page.getByRole("heading", { level: 1, name: "What's the threat?" })).toBeVisible();
  await expect(page.getByText("No attempts yet.", { exact: false })).toBeVisible();
  // the null-move searches run one by one until a position with a real threat turns up
  const prompt = page.getByTestId("threat-prompt");
  await expect(prompt).toHaveText(/^(White|Black) just played \S+\. What does (White|Black) threaten\?$/, { timeout: 120_000 });
  await expect(page.getByText(/^Position 1$/)).toBeVisible();
  await expect(page.getByTestId("threat-say")).toContainText("just played");
  await expect(page.getByLabel("Their threat")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // a move that isn't legal for them is refused without grading
  await page.getByLabel("Their threat").fill("Ke9");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Ke9" })).toBeVisible();
  await expect(page.getByTestId("threat-result")).toHaveCount(0);

  // giving up shows the threat, its line and the game; the miss is kept
  await page.getByRole("button", { name: "Show the threat" }).click();
  const result = page.getByTestId("threat-result");
  await expect(result).toContainText(/The threat was \S+\./);
  await expect(result).toContainText(/Their line: \S+/);
  await expect(page.getByTestId("threat-say")).toContainText("The threat was");
  await expect(result.getByRole("link", { name: "Open the game" })).toHaveAttribute("href", /\/games\/lichess%3A\w+\?ply=\d+$/);
  await expect(result).toBeFocused(); // the result, not Next
  await expect(page.getByRole("button", { name: "Next position" })).toBeVisible();
  await page.keyboard.press("ArrowRight"); // their line steps on the board
  await expect(result.getByTestId("drill-line").locator('[aria-current="step"]')).toHaveText(/^\d+\.(\.\.)? \S+$/);
  await expect(result.getByTestId("drill-mini-board")).toBeVisible(); // on a phone, a small board beside the line
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const week = page.getByTestId("threat-progress").getByRole("row", { name: /Last 7 days/ });
  await expect(week.getByRole("cell")).toHaveText(["1", "0%"]);
  const before = page.getByTestId("threat-progress").getByRole("row", { name: /Before/ });
  await expect(before.getByRole("cell")).toHaveText(["0", "—"]);

  // N moves on; a missed position is asked again next time (the search is cached), and the attempt was saved
  await page.keyboard.press("n");
  await expect(page.getByText(/^Position 2$|^No more positions for now/)).toBeVisible({ timeout: 120_000 });
  await page.reload();
  await expect(page.getByText(/^Position 1$/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("threat-progress").getByRole("row", { name: /Last 7 days/ }).getByRole("cell").first()).toHaveText("1");

  // on a cleared page only the board, the question and the small bar are left
  await page.evaluate(() => { localStorage.removeItem("blindspot:show-all"); localStorage.removeItem("blindspot:type-moves"); });
  await page.reload();
  await expect(prompt).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("solo-stop")).toBeVisible();
  await expect(page.locator(".site-nav")).toBeHidden();
  await expect(page.getByTestId("threat-progress")).toBeHidden();
  await expect(page.getByTestId("type-instead")).toBeVisible();
});
