import { test, expect } from "@playwright/test";
import { importFixture } from "./helpers";

test("self-review: mark your mistakes without the engine, then compare", async ({ page }) => {
  test.setTimeout(420_000);
  // switched on before the import: these games wait for your own review (games imported earlier would not)
  await page.goto("/settings");
  const box = page.getByRole("checkbox", { name: "Review new games yourself before the engine" });
  await expect(box).not.toBeChecked(); // off by default
  await box.check();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  const url = `/games/${encodeURIComponent("lichess:HqjDTU4A")}`;

  // the list keeps every engine verdict back until you've reviewed the game yourself
  await page.goto("/games");
  await expect(page.getByTestId("self-first")).toHaveCount(2);
  await expect(page.getByTestId("accuracy").filter({ hasText: /\d/ })).toHaveCount(0);
  await expect(page.getByTestId("blunders")).toHaveCount(0);

  // a link to a move skips it, and going to the first moment (which drops ?ply) must not swap the review out
  await page.goto(`${url}?ply=10`);
  await expect(page.getByTestId("review")).toBeFocused();
  await page.getByTestId("review-moments").getByRole("button").first().click();
  await expect(page).not.toHaveURL(/ply=/);
  await expect(page.getByTestId("review")).toBeVisible();
  await expect(page.getByTestId("self-review")).toHaveCount(0);

  await page.goto(url);
  const self = page.getByTestId("self-review");
  await expect(self).toBeFocused();
  await expect(page.getByTestId("review")).toHaveCount(0);
  await expect(page.getByTestId("graph-dot")).toHaveCount(0);
  const moves = page.getByTestId("move");
  await expect(moves).toHaveCount(91);
  await expect(moves.filter({ hasText: /\?/ })).toHaveCount(0); // no engine marks

  // step to the first of your own moves and mark it
  const mark = page.getByTestId("self-mark");
  await page.keyboard.press("ArrowRight");
  if ((await mark.getAttribute("aria-disabled")) === "true") await page.keyboard.press("ArrowRight");
  await expect(mark).toHaveAttribute("aria-disabled", "false");
  await page.keyboard.press("m");
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("self-count")).toHaveText("Marked: 1");
  await expect(moves.filter({ hasText: /\?/ })).toHaveCount(1);

  // a note on the marked move: typing in it must not step or mark moves
  const note = page.getByTestId("self-note");
  await note.fill("Feared the knight ju");
  await note.press("ArrowLeft");
  await note.press("End");
  await note.press("m"); // types the letter instead of toggling the mark
  await note.press("p");
  await expect(note).toHaveValue("Feared the knight jump");
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("self-count")).toHaveText("Marked: 1");

  await page.getByRole("button", { name: "Compare with the engine" }).click();
  await expect(page.getByTestId("review")).toBeVisible();
  await expect(page.getByTestId("self-result").locator("summary")).toBeFocused(); // the pressed button is gone: on to its answer, in sight (375)
  await expect(page.getByTestId("self-summary")).toBeInViewport();
  await page.getByTestId("self-summary").click(); // the result in one line; the moves are one press in
  await page.getByTestId("self-notes").getByRole("button").first().click();
  await expect(page.getByTestId("your-note")).toContainText("Feared the knight jump");
  const summary = page.getByTestId("self-summary");
  await expect(summary).toHaveText(/^(Mistakes found: \d+ of \d+\.|The engine found no mistakes of yours\.) False alarms: \d\.$/);

  // saved: the game now opens on the engine review with the result
  await page.reload();
  await expect(page.getByTestId("self-result")).toBeVisible();
  await expect(page.getByRole("button", { name: "Review it yourself again" })).toBeVisible();

  await page.goto("/games");
  await expect(page.getByTestId("self-first")).toHaveCount(1);
  await expect(page.getByTestId("accuracy").filter({ hasText: /\d/ })).toHaveCount(1);

  await page.goto("/profile/thinking");
  const stats = page.getByTestId("self-stats");
  await stats.getByText("Show all the numbers").click();
  await expect(stats).toContainText("Games reviewed yourself");
  await expect(stats.getByRole("row", { name: /^Games reviewed yourself/ }).getByRole("cell")).toHaveText("1");
});
