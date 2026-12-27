import { test, expect } from "@playwright/test";

test("a game from a set-up position with Black to move: a signed move and a name as the PGN writes it import, the moves keep their numbers and sides", async ({ page }) => {
  await page.goto("/import");
  await page.getByLabel("Your name(s) in PGN files").fill("Holm, Ida");
  await page.getByLabel("PGN text").fill(
    `[Event "Club"]\n[Date "1998.??.??"]\n[White "Holm, Ida"]\n[Black "Muster, Pia"]\n[Result "*"]\n[Variant "Normal"]\n[FEN "4k3/7p/8/8/8/8/8/3RK3 b - - 0 40"]\n[SetUp "1"]\n\n40... h6 ± 41. ♖d7 h5 42. Ra7 Kd8 *`);
  await page.getByRole("button", { name: "Import PGN" }).click();
  await expect(page.getByTestId("import-status")).toContainText("Imported 1 game");
  await page.goto("/games");
  await page.locator('a[href*="/games/pgn"]').first().click();
  const moves = page.getByTestId("move");
  await expect(moves).toHaveCount(5, { timeout: 60_000 });
  await expect(moves.nth(0)).toContainText("40... h6");
  await expect(moves.nth(1)).toContainText("41. Rd7");
  await expect(moves.nth(2)).not.toContainText("41");
  // Black's first move stands in the right-hand column, White's reply in the left one
  const [black, white] = await Promise.all([moves.nth(0).boundingBox(), moves.nth(1).boundingBox()]);
  expect(black!.x).toBeGreaterThan(white!.x);
});

test("setting homework: games without a blank line between them, a true reason for a long solution, and no link left after a change", async ({ page }) => {
  await page.route("**/api/auth/session", (route) => route.fulfill({ json: { available: true, user: { id: "ana", name: "Ana" } } }));
  await page.route("**/api/share", (route) => route.fulfill({ status: 201, json: { id: "AbCdEfGhIjKlMnOpQrStUv", at: Date.UTC(2026, 10, 30, 12) } }));
  await page.goto("/homework");
  const mate = '[FEN "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"]\n\n1. Ra8# *';
  const long = mate.replace("1. Ra8#", Array.from({ length: 42 }, (_, i) => ["Kf1", "Kf8", "Kg1", "Kg8"][i % 4]).join(" "));
  await page.getByLabel("Title").fill("Back ranks");
  await page.getByLabel("Positions (PGN)").fill(`${mate}\n${mate}\n${long}`);
  await expect(page.getByTestId("homework-read")).toHaveText("2 positions read. 1 game skipped: its solution is longer than 20 moves.");
  await page.getByRole("button", { name: "Create homework link" }).click();
  await expect(page.getByTestId("homework-url")).toBeVisible();
  await page.getByLabel("Title").fill("Back ranks 2");
  await expect(page.getByTestId("homework-url")).toHaveCount(0);
  await expect(page.getByText("Homework link created")).toHaveCount(0);
});

test("on /ru a move typed on a Russian keyboard is played (224)", async ({ page }) => {
  await page.goto("/ru/puzzles/playout?fen=" + encodeURIComponent("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1") + "&side=w");
  const box = page.locator("main input").first();
  await box.fill("е4"); // Cyrillic е
  await box.press("Enter");
  await expect(box).toHaveValue("");
});
