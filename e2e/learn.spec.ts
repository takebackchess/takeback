import { test, expect } from "@playwright/test";
import { TAGS } from "../lib/analysis/tags";

test("/learn explains every mistake tag, with stable ids, and the footer links to it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Chess words" }).click();
  await expect(page).toHaveURL(/\/learn#glossary$/);
  await expect(page.getByRole("heading", { level: 1, name: "Lessons and chess words" })).toBeVisible();
  for (const tag of TAGS) await expect(page.locator(`[id="${tag}"] dt`)).toHaveCount(1);
  await expect(page.locator("#hung_piece dt")).toHaveText("Hung piece");
  await expect(page.locator("#centipawn dt")).toHaveText("Centipawn");

  await page.goto("/de/learn#missed_fork");
  await expect(page.locator("#missed_fork dt")).toHaveText("Verpasste Gabel");
});

test("/learn gives a strong player the strong texts", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("group", { name: "Your level" }).getByRole("radio", { name: "Strong player" }).check();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  await page.goto("/learn");
  await expect(page.locator("#opening_error dd").first()).toContainText("move order");
  await expect(page.locator("#endgame_technique dd").first()).toContainText("rook ending");
  await expect(page.locator("#allowed_counterplay dd").first()).toContainText("prophylaxis");
  await expect(page.locator("#defence dd").last()).toContainText("most stubborn defence");
  await expect(page.locator("#hung_piece dd").first()).not.toContainText("for free");
});

test("/learn lists sixteen lessons in five groups", async ({ page }) => {
  await page.goto("/learn");
  const lessons = page.getByTestId("lessons");
  await expect(lessons.getByRole("heading", { level: 3 })).toHaveText(["Tactics", "Mate", "Your opponent's ideas", "Technique", "Positional play"]);
  await expect(lessons.getByRole("listitem")).toHaveCount(16);
  await expect(lessons.getByRole("link", { name: "Start the lesson: Pawn breaks" })).toHaveAttribute("href", "/learn/pawn_break");
});

// no engine and no puzzle file: with no games the lesson has nothing of the player's to build from
test("a lesson built from your own games alone says what it needs when there are too few", async ({ page }) => {
  await page.goto("/learn/pawn_break");
  const few = page.getByTestId("lesson-few");
  await expect(few.getByRole("heading", { level: 1, name: "Pawn breaks" })).toBeVisible();
  await expect(few.getByTestId("lesson-questions").getByRole("listitem")).toHaveCount(3);
  await expect(few.getByTestId("lesson-rule")).toContainText("look for the pawn break first");
  await expect(few.getByRole("status")).toHaveText("This lesson takes the positions on its pattern from your own games alone. It needs 3, and 0 can be used so far: a repeated position counts once, and moves made in time trouble are left out.");
  await expect(few.getByRole("link", { name: "All lessons" })).toHaveAttribute("href", "/learn");
  await expect(few.getByRole("link", { name: "Positional exercises" })).toHaveAttribute("href", "/puzzles/positional");
  await expect(few.getByRole("link", { name: "Import your games" })).toHaveAttribute("href", "/import");
});
