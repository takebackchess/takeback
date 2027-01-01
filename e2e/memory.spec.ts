import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

const REAL = path.join(__dirname, "fixtures", "memory", "real.json");

// Board field → typed tokens: Nf3 (white), nf6 (black), e4 (white pawn), pe5 (black pawn).
function tokens(board: string): string[] {
  const out: string[] = [];
  board.split("/").forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const sq = "abcdefgh"[f++] + (8 - i);
      out.push(ch === "P" ? sq : ch + sq);
    }
  });
  return out;
}

async function setUp(page: Page, source: string, pieces: number, fail = false) {
  await page.route("**/memory/real.json", (route) => (fail ? route.abort() : route.fulfill({ path: REAL })));
  await page.goto("/memory");
  await page.getByRole("radio", { name: source }).check();
  await page.getByLabel("Pieces", { exact: true }).fill(String(pieces));
  await page.getByRole("radio", { name: "Unlimited" }).check();
  await page.getByRole("button", { name: "Start" }).click();
}

async function rebuild(page: Page, typed: string[]) {
  await page.getByRole("button", { name: "I'm ready" }).click();
  const input = page.getByLabel("Type pieces, e.g. Nf3, nf6, e4, pe5, -f3");
  await expect(input).toBeFocused();
  await input.fill(typed.join(" "));
  await input.press("Enter");
  await page.getByRole("button", { name: "Submit" }).click();
}

test("random: perfect first run, then a wrong answer lists what is missing; fits 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await setUp(page, "Random positions", 4);
  const board = page.getByTestId("study-board");
  await expect(board).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Study the position.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const fen = (await board.getAttribute("data-fen"))!;
  await rebuild(page, tokens(fen.split(" ")[0]));

  await expect(page.getByRole("group", { name: "Accuracy: 100%" })).toBeFocused();
  await expect(page.getByTestId("memory-accuracy")).toBeInViewport();
  await expect(page.getByTestId("memory-accuracy")).toHaveText("Accuracy: 100%");
  await expect(page.getByText("First run at this setting: 100%.", { exact: true })).toBeVisible();
  await expect(page.getByText("New personal best", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Accuracy 100%. First run at this setting.");
  await expect(page.getByText("Next: 6 pieces, unlimited time.", { exact: true })).toBeVisible();
  await expect(page.locator(".cg-shapes circle").first()).toBeAttached();
  await expect(page.locator(".cg-shapes circle").first()).toHaveCSS("stroke", "rgb(21, 120, 27)"); // "Green circle: right" is green by day too (382)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "Try again" }).click();
  const fen2 = (await board.getAttribute("data-fen"))!;
  await rebuild(page, tokens(fen2.split(" ")[0]).slice(0, 1));
  await expect(page.getByTestId("memory-accuracy")).not.toHaveText("Accuracy: 100%");
  await expect(page.getByText(/Missing:/)).toBeVisible();
  // adaptive moved to 6 pieces: a fresh setting, so a first run, not a personal best
  await expect(page.getByText(/^First run at this setting: \d+%\.$/)).toBeVisible();
  await expect(page.getByText("New personal best", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Change settings" }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeFocused();
});

test("real: no 3-piece positions falls back to 4", async ({ page }) => {
  await setUp(page, "Real positions", 3);
  await expect(page.getByTestId("study-board")).toBeVisible();
  await expect(page.getByText("Closest available: 4 pieces.")).toBeVisible();
});

test("real: a failed load offers to try again", async ({ page }) => {
  await setUp(page, "Real positions", 8, true);
  const alert = page.getByRole("alert").filter({ hasText: "Couldn't load positions." });
  await expect(alert).toContainText("Couldn't load positions.");
  await expect(alert.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("own games: with nothing imported, points to import", async ({ page }) => {
  await setUp(page, "Your own games", 8);
  await expect(page.getByRole("link", { name: "Import and analyse games first" })).toHaveAttribute("href", "/import");
});

test("timed: time up moves to rebuild; stopping records nothing", async ({ page }) => {
  await page.goto("/memory");
  await page.getByRole("radio", { name: "Random positions" }).check();
  await page.getByRole("radio", { name: "3 s" }).check();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("status")).toHaveText("Study the position: 3 seconds.");
  await expect(page.getByText("3 s left")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Time is up. Rebuild the position.", { timeout: 6000 });
  await expect(page.getByLabel("Type pieces, e.g. Nf3, nf6, e4, pe5, -f3")).toBeFocused();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeFocused();
  await expect(page.getByText("No runs yet with this setting.")).toBeVisible();
});

async function toRebuild(page: Page) {
  await setUp(page, "Random positions", 4);
  const fen = (await page.getByTestId("study-board").getAttribute("data-fen"))!;
  await page.getByRole("button", { name: "I'm ready" }).click();
  const input = page.getByLabel("Type pieces, e.g. Nf3, nf6, e4, pe5, -f3");
  await expect(input).toBeFocused();
  return { input, typed: tokens(fen.split(" ")[0]) };
}

test("submit applies typed pieces that were not entered with Enter", async ({ page }) => {
  const { input, typed } = await toRebuild(page);
  await input.fill(typed.join(" "));
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByTestId("memory-accuracy")).toHaveText("Accuracy: 100%");
});

test("submit with a bad pending token is blocked and says why", async ({ page }) => {
  const { input } = await toRebuild(page);
  await input.fill("Ke1 zz9");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByText("Didn't understand: zz9")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rebuild the position" })).toBeVisible();
});

test("applying typed pieces is confirmed and the board is listed for screen readers", async ({ page }) => {
  const { input } = await toRebuild(page);
  await expect(page.getByText("Board is empty.")).toBeAttached();
  await input.fill("Ke1 ke8 Nf3");
  await input.press("Enter");
  await expect(page.getByText("Placed. 3 pieces on the board.")).toBeVisible();
  await expect(page.getByText("Board: white king e1, black king e8, white knight f3.")).toBeAttached();
});

test("chessground loads only once a board is shown", async ({ page }) => {
  const seen: Promise<boolean>[] = [];
  page.on("response", (r) => { if (/\/_next\/static\/chunks\/.+\.js$/.test(r.url())) seen.push(r.text().then((s) => s.includes("cg-container"), () => false)); });
  const loaded = async () => (await Promise.all(seen)).some(Boolean);
  // the nav's prefetches of other routes (/play has a board) preload their chunks; only /memory's own count here
  await page.route(/[?&]_rsc=/, (r) => r.abort());
  await page.goto("/memory");
  await expect(page.getByRole("button", { name: "Start" })).toBeEnabled();
  await page.waitForLoadState("networkidle");
  // a local webpack build (next.config.ts) lists the home page's board chunk for the links both pages share; the real
  // build, Turbopack, doesn't
  if (!(await page.locator('script[src*="/chunks/webpack-"]').count())) expect(await loaded()).toBe(false);
  await page.getByRole("radio", { name: "Random positions" }).check();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("study-board").locator("cg-board")).toBeVisible();
  expect(await loaded()).toBe(true);
});

for (const [width, height] of [[1366, 650], [375, 812]] as const) {
  test(`a linked piece count, and the whole board in view from look to rebuild ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/memory?pieces=4");
    await expect(page.getByLabel("Pieces", { exact: true })).toHaveValue("4");
    await page.getByRole("radio", { name: "Random positions" }).check();
    await page.getByRole("radio", { name: "3 s" }).check();
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByTestId("study-board").locator("cg-board")).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel("Type pieces, e.g. Nf3, nf6, e4, pe5, -f3")).toBeFocused({ timeout: 6000 }); // time is up
    await expect(page.getByTestId("editor-board").locator("cg-board")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Black pawn" })).toBeInViewport({ ratio: 1 });
  });
}

test("code that did not arrive: \"Try again\" works once the connection is back (397)", async ({ page, context }) => {
  await page.goto("/memory");
  const start = page.getByRole("button", { name: "Start", exact: true });
  await expect(start).toBeEnabled();
  await page.waitForLoadState("networkidle");
  await context.route("**/_next/static/**", (r) => r.abort());
  await start.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Something went wrong.");
  await context.unroute("**/_next/static/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await start.click();
  await expect(page.locator("cg-board").first()).toBeVisible();
});
