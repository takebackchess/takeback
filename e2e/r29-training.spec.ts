import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const add = async (page: Page, name: string, color: "white" | "black", pgn: string) => {
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.locator('textarea[name="pgn"]').fill(pgn);
  await form.locator('input[name="name"]').fill(name);
  await form.locator('select[name="color"]').selectOption(color);
  await form.locator('button[type="submit"]').click();
  await expect(page.getByTestId("rep-book").filter({ hasText: name })).toHaveCount(1);
};

test("a repertoire's download holds its set-up positions, notes and second answers, and names each side (150)", async ({ page }) => {
  await page.goto("/puzzles/repertoire");
  await add(page, "Main", "white", "1. e4 {Mine} e5 2. Nf3 Nc6 3. Bc4 (3. Bb5) *");
  // a line as the app adds one: a game from the position before the reply
  await page.getByRole("tab", { name: "Files" }).click();
  await add(page, "Added", "white", '[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"]\n\n1... e6 2. d4 *');
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download as PGN" }).first().click()]);
  const pgn = readFileSync((await file.path())!, "utf8");
  expect(pgn).toContain("1... e6 2. d4 *");
  expect(pgn).toContain("1. e4 {Mine}");
  expect(pgn).toContain("(3. Bb5)");
  expect(pgn).toContain('[Orientation "white"]');

  // 157: both answers of the file are the repertoire's on the board
  await page.getByRole("tab", { name: "Board" }).click();
  const box = page.getByRole("textbox", { name: "Type a move" });
  for (const m of ["e4", "e5", "Nf3", "Nc6"]) { await box.fill(m); await box.press("Enter"); }
  await expect(page.getByTestId("rep-board-line-move")).toContainText("Bc4");
  await expect(page.getByTestId("rep-board-line-move")).toContainText("Bb5");
});
