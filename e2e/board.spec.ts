import { test, expect, type Page } from "@playwright/test";
import { CHESSCOM_GAMES, LICHESS_GAMES } from "./helpers";

// The home page's first screen: a game plays itself, White grabs a pawn on move 4 and is mated; then the move is the
// visitor's to take back (lib/home/story.ts).
async function dragOnBoard(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.locator(".hero-board cg-board").boundingBox())!;
  const sq = ([file, rank]: [number, number]) => ({
    x: box.x + (file + 0.5) * (box.width / 8),
    y: box.y + (8 - rank - 0.5) * (box.height / 8),
  });
  const a = sq(from), b = sq(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}

const says = (page: Page) => page.getByTestId("hero-says");

test("the first screen plays the lost game, then takes a better move", async ({ page }) => {
  await page.goto("/");
  await expect(says(page)).toHaveText("Three moves later: checkmate.", { timeout: 20_000 });
  await expect(says(page)).toHaveText("Now find the better move.", { timeout: 15_000 });
  await dragOnBoard(page, [2, 3], [5, 6]); // Bxf7+
  await expect(says(page)).toHaveText("Not this one. Try again.");
  await expect(says(page)).toHaveText("Now find the better move."); // the piece is back
  await dragOnBoard(page, [5, 2], [3, 3]); // Nxd4
  await expect(says(page)).toHaveText("Found it.");
  await expect(page.getByTestId("hero-compare")).toContainText("then, 0:04");
  await page.getByRole("button", { name: "Watch it again" }).click();
  await expect(says(page)).toHaveText("You have White. Your turn.");
});

test("the game can be skipped and its answer shown without dragging; nothing moves but the board", async ({ page }) => {
  await page.goto("/");
  const top = () => page.locator(".hero-board cg-board").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await expect(page.locator(".hero-board cg-board piece").first()).toBeVisible();
  const before = await top();
  await page.getByRole("button", { name: "Skip to your move" }).click();
  await page.getByRole("button", { name: "Show the answer" }).click();
  await expect(says(page)).toHaveText("This was the move.");
  expect(await top()).toBe(before);
});

test("reduced motion: no self-playing game, the question at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(says(page)).toHaveText("Now find the better move.");
});

// Black hangs a bishop on move 4 and White castles past it: the one clear mistake of the game.
const MOVES = "e4 e5 Nf3 d6 Bc4 Be7 d3 Bh3 O-O Bg4 Nc3 Nf6";
const GAME = { id: "takeback", rated: true, variant: "standard", speed: "blitz", perf: "blitz", createdAt: 1792001046539, lastMoveAt: 1792001402854, status: "resign",
  players: { white: { user: { name: "Sample_Visitor", id: "sample_visitor" }, rating: 1200 }, black: { user: { name: "Sample_Rival", id: "sample_rival" }, rating: 1210 } }, winner: "black", moves: MOVES,
  pgn: `[Event "Rated blitz game"]\n[Site "https://lichess.org/takeback"]\n[White "Sample_Visitor"]\n[Black "Sample_Rival"]\n[Result "0-1"]\n[TimeControl "300+0"]\n\n1. e4 e5 2. Nf3 d6 3. Bc4 Be7 4. d3 Bh3 5. O-O Bg4 6. Nc3 Nf6 0-1\n` };

test("a name finds one of the visitor's own mistakes, and keeping the games opens Today", async ({ page }) => {
  await page.route(LICHESS_GAMES, (r) => r.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify(GAME) + "\n" }));
  await page.goto("/");
  await page.getByRole("textbox", { name: "Your Lichess or Chess.com name" }).fill("Sample_Visitor");
  await page.getByRole("button", { name: "Find my mistakes" }).click();
  await expect(says(page)).toContainText("Here you played O-O", { timeout: 60_000 });
  await dragOnBoard(page, [6, 1], [7, 2]); // gxh3
  await expect(says(page)).toHaveText("Found it.");
  await page.getByRole("button", { name: /^Train with/ }).click();
  await expect(page.locator("#hero-h")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator("h1")).toHaveCount(1);
});

test("a name nobody has says so and keeps the form", async ({ page }) => {
  for (const site of [LICHESS_GAMES, CHESSCOM_GAMES]) await page.route(site, (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"error":"not found"}' }));
  await page.goto("/");
  const name = page.getByRole("textbox", { name: "Your Lichess or Chess.com name" });
  await name.fill("nobody_at_all");
  await name.press("Enter");
  await expect(page.getByText("No games found for nobody_at_all on Lichess or Chess.com.")).toBeVisible();
  await expect(name).toHaveValue("nobody_at_all");
});
