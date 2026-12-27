import { expect, test } from "@playwright/test";

// An unfinished game with moves of yours: "New game" takes the focus to the setup, and another game asks first.
test("starting over an unfinished bot game asks first, and the focus follows to the setup", async ({ page }) => {
  await page.goto("/openings/play");
  await page.evaluate(() => localStorage.setItem("blindspot:opening-game", JSON.stringify({
    start: 0, moves: ["e4", "e5", "Nf3", "Nc6"], you: "w", spec: { kind: "bot", level: 1 },
  })));
  await page.reload();
  await page.getByRole("button", { name: "New game" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Play a bot" })).toBeFocused();

  page.once("dialog", (d) => { expect(d.message()).toContain("unfinished game"); void d.dismiss(); });
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("play-kept")).toBeVisible();
  await page.getByRole("button", { name: "Continue the game" }).click();
  await expect(page.getByRole("list", { name: "Moves" }).getByRole("listitem")).toHaveCount(4);

  await page.getByRole("button", { name: "New game" }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("play-kept")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Resign" })).toBeVisible();
});
