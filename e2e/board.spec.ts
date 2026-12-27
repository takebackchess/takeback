import { test, expect, type Page } from "@playwright/test";
import { CHESSCOM_GAMES, LICHESS_GAMES } from "./helpers";

// The home page's first screen: a lost game as a comic strip, whose last panel is the visitor's to play
// (components/home/Hero.tsx, lib/home/story.ts). `black`: the board is seen from Black's side.
async function dragOnBoard(page: Page, from: string, to: string, black = false) {
  const box = (await page.locator(".c-board cg-board").boundingBox())!;
  const sq = (s: string) => {
    const file = "abcdefgh".indexOf(s[0]), rank = Number(s[1]) - 1;
    return { x: box.x + ((black ? 7 - file : file) + 0.5) * (box.width / 8), y: box.y + ((black ? rank : 7 - rank) + 0.5) * (box.height / 8) };
  };
  const a = sq(from), b = sq(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}

const says = (page: Page) => page.getByTestId("comic-says");
const strip = (page: Page) => page.getByTestId("comic-strip").locator("> li");

test("the strip tells the lost game, a wrong move ends as badly, the better one redraws the ending", async ({ page }) => {
  await page.goto("/more");
  await expect(strip(page)).toHaveCount(3);
  await expect(strip(page).nth(0)).toContainText("Black plays Nf6.");
  await expect(strip(page).nth(1)).toContainText("Only the king is guarding me!");
  await expect(strip(page).nth(2)).toContainText("A bishop guards that square.");
  await expect(says(page)).toContainText("You are Black.");
  await dragOnBoard(page, "g8", "f6", true);
  await expect(page.getByRole("heading", { name: "Same trouble." })).toBeVisible();
  await expect(says(page)).toContainText("f7 is guarded only by your king");
  await expect(strip(page).nth(2)).toContainText("Same ending.");
  await page.getByRole("button", { name: "Take it back" }).click();
  await expect(says(page)).toContainText("You are Black."); // the piece is back
  await expect(strip(page).nth(2)).not.toContainText("Same ending.");
  await dragOnBoard(page, "a7", "a6", true); // another wrong move, the same mate
  await expect(strip(page).nth(2)).toContainText("Same ending.");
  await page.getByRole("button", { name: "Take it back" }).click();
  await dragOnBoard(page, "d8", "e7", true);
  await expect(page.getByRole("heading", { name: "The ending is redrawn." })).toBeVisible();
  await expect(says(page)).toContainText("Your queen now guards f7.");
  await expect(strip(page).nth(2)).toContainText("I've got f7.");
  await page.getByRole("button", { name: "Next comic" }).click();
  await expect(says(page)).toContainText("You are White.");
});

test("the answer can be shown without dragging; nothing moves but the board", async ({ page }) => {
  await page.goto("/more");
  const top = () => page.locator(".c-board cg-board").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await expect(page.locator(".c-board cg-board piece").first()).toBeVisible();
  const before = await top();
  await page.getByRole("button", { name: "Show the answer" }).click();
  await expect(says(page)).toContainText("was the move.");
  expect(await top()).toBe(before);
});

test("reduced motion: the whole strip at once, and nothing is torn", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/more");
  await expect(strip(page).nth(2)).toContainText("A bishop guards that square.");
  await page.getByRole("button", { name: "Show the answer" }).click();
  await expect(strip(page).nth(2)).toContainText("The new ending.");
  await expect(page.locator(".c-half")).toHaveCount(0);
});

test("a built-in story says who played the move: it is not the visitor's game", async ({ page }) => {
  await page.goto("/more");
  await expect(says(page)).toContainText("In this game Black played Nf6. Find something better.");
  await page.goto("/de/more");
  await expect(says(page)).toContainText("In dieser Partie hat Schwarz");
});

test("a comic is sent as a link: the friend gets the strip and the empty last panel, never the answer", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/more");
  await page.getByRole("button", { name: "Show the answer" }).click();
  await page.getByTestId("comic-send").click();
  await expect(page.getByTestId("comic-send")).toHaveText("Link copied");
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(/\/comic\/[\w-]+$/);
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1, name: "What would you play?" })).toBeVisible();
  await expect(strip(page)).toHaveCount(3);
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
  const picture = await page.request.get(new URL((await page.locator("meta[property='og:image']").first().getAttribute("content"))!).pathname);
  expect(picture.headers()["content-type"]).toBe("image/png");
  await dragOnBoard(page, "d8", "e7", true);
  await expect(says(page)).toContainText("works.", { timeout: 30_000 }); // the engine starts here
  await expect(page.getByRole("link", { name: "Draw my own games" })).toBeVisible();
  await page.goto("/comic/not-a-comic-at-all-000");
  await expect(page.getByTestId("comic-strip")).toHaveCount(0);
});

// Black hangs a bishop on move 4 and White castles past it: the one clear mistake of the game.
const MOVES = "e4 e5 Nf3 d6 Bc4 Be7 d3 Bh3 O-O Bg4 Nc3 Nf6";
const GAME = { id: "takeback", rated: true, variant: "standard", speed: "blitz", perf: "blitz", createdAt: 1792001046539, lastMoveAt: 1792001402854, status: "resign",
  players: { white: { user: { name: "Sample_Visitor", id: "sample_visitor" }, rating: 1200 }, black: { user: { name: "Sample_Rival", id: "sample_rival" }, rating: 1210 } }, winner: "black", moves: MOVES,
  pgn: `[Event "Rated blitz game"]\n[Site "https://lichess.org/takeback"]\n[White "Sample_Visitor"]\n[Black "Sample_Rival"]\n[Result "0-1"]\n[TimeControl "300+0"]\n\n1. e4 e5 2. Nf3 d6 3. Bc4 Be7 4. d3 Bh3 5. O-O Bg4 6. Nc3 Nf6 0-1\n` };

test("a name finds one of the visitor's own mistakes, and keeping the games opens Today", async ({ page }) => {
  await page.route(LICHESS_GAMES, (r) => r.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify(GAME) + "\n" }));
  await page.goto("/more");
  await page.getByRole("textbox", { name: "Your Lichess or Chess.com name" }).fill("Sample_Visitor");
  await page.getByRole("button", { name: "Draw my game" }).click();
  await expect(page.getByTestId("hero-says")).toContainText("Here you played O-O", { timeout: 60_000 });
  await expect(says(page)).toContainText("In the game you played O-O.");
  await dragOnBoard(page, "g2", "h3");
  await expect(says(page)).toContainText("gxh3 works.");
  await page.getByRole("button", { name: /^Train with/ }).click();
  await expect(page.locator("#hero-h")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator("h1")).toHaveCount(1);
});

test("a name nobody has says so and keeps the form", async ({ page }) => {
  for (const site of [LICHESS_GAMES, CHESSCOM_GAMES]) await page.route(site, (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"error":"not found"}' }));
  await page.goto("/more");
  const name = page.getByRole("textbox", { name: "Your Lichess or Chess.com name" });
  await name.fill("nobody_at_all");
  await name.press("Enter");
  await expect(page.getByText("No games found for nobody_at_all on Lichess or Chess.com.")).toBeVisible();
  await expect(name).toHaveValue("nobody_at_all");
});
