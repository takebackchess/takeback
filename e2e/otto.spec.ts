import { expect, test, type Page } from "@playwright/test";

// Otto's comic (components/otto): the first screen for someone new. The first page is two panels, a short game and the player's own mistake; then five panels a day. A missed panel comes back the next day.
const DAY1 = ["e4d5", "d5d6", "d6c7", "c7c8", "d4d8"];
const says = (page: Page) => page.getByTestId("otto-ask");
const square = (page: Page, s: string) => page.locator(`.o-squares [data-s="${s}"]`);
async function play(page: Page, uci: string) {
  await square(page, uci.slice(0, 2)).click();
  await square(page, uci.slice(2)).click();
}
const seed = (page: Page, table: string, row: object) => page.evaluate(([t, r]) => new Promise<void>((done, fail) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => {
    const tx = open.result.transaction(t as string, "readwrite");
    tx.objectStore(t as string).put(r);
    tx.oncomplete = () => { open.result.close(); done(); };
    tx.onerror = () => fail(tx.error);
  };
}), [table, row] as const);

const go = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const ready = (page: Page) => expect(page.locator(".o-home[data-ready]")).toBeVisible();
const book = (page: Page, value: object) => seed(page, "settings", { key: "ottoBook", value });
/** Typed: on a small board that is one of the two ways to move, and it says exactly which move it is. */
async function type(page: Page, san: string) {
  const box = page.locator(".o-type");
  if (!(await box.evaluate((d) => (d as HTMLDetailsElement).open))) await box.locator("summary").click();
  await box.locator("input").first().fill(san);
  await box.locator("input").first().press("Enter");
}
const FIRST = [[0, 0], [0, 1], [0, 5], [0, 6]];
// 3. Qxh7 gives the queen for a pawn
const QUEEN = "e2e4 e7e5 d1h5 b8c6 h5h7 h8h7 g1f3 d7d6 b1c3 g8f6 d2d3 c8e6 f1e2 f8e7".split(" ");

test("someone new plays two panels and a short game, stops, and what was missed comes back the next day", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-03-02T10:00:00") });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Play a game. Take one mistake back.");
  await expect(page.locator("#nav-btn-menu")).toBeHidden();
  await expect(page.getByLabel("Your Lichess or Chess.com name")).toHaveCount(0);
  await ready(page);
  await play(page, "e4d5");
  await expect(says(page)).toContainText("A piece nobody guards is free.");
  await go(page, "Next panel");
  await play(page, "g4f4"); // the knight takes Otto
  await go(page, "Take it back");
  await play(page, "d5d6");
  await go(page, "Next panel");
  await expect(says(page)).toContainText("Move 1 of 8.");
  await type(page, "e4");
  await expect(says(page)).toContainText("Move 2 of 8.");
  await page.reload(); // left in the middle of the game: it goes on there
  await expect(says(page)).toContainText("Move 2 of 8.");
  await go(page, "Stop here");
  await expect(says(page)).toContainText("Here is a mistake from another game.");
  await go(page, "Take it back");
  await type(page, "Bb3");
  await expect(says(page)).toContainText("Bb3 works.");
  await go(page, "See the whole page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("That was your first page.");
  await expect(page.getByTestId("otto-back")).toHaveText("One panel took you more than one try. It comes back first.");
  await expect(page.getByTestId("otto-page").getByRole("link", { name: "Go to the puzzles" })).toHaveClass(/btn-go/);
  await expect(page.getByTestId("otto-page")).toContainText("Tomorrow: Otto meets a bishop.");
  await page.reload();
  await expect(page.getByTestId("otto-page")).toContainText("Back tomorrow");
  await expect(page.getByTestId("otto-page").getByText("Two panels.")).toHaveCount(2); // called what they were called while played (402)
  await expect(page.locator(".o-home").getByRole("link", { name: "Skip to the app" })).toHaveCount(0); // nothing left to skip (401)
  await expect(page.locator(".nav-visit")).toHaveText("To the app", { useInnerText: true }); // nor in the bar (404)
  await expect(page.getByRole("region", { name: "My comics" }).getByRole("button").locator("piece")).toHaveCount(32); // the game that was played
  await expect(page.getByRole("region", { name: "My comics" }).getByRole("button")).toHaveCount(1);

  await page.locator(".nav-visit a").click(); // to the app, which skips nothing (451)
  await expect(page).toHaveURL(/\/more$/);

  await page.clock.setFixedTime(new Date("2026-03-03T09:00:00"));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Otto meets a bishop");
  await expect(page.getByTestId("otto-panel")).toContainText("From last time.");
  await expect(page.getByRole("img", { name: "Panel 1 of 6" })).toBeVisible();
  await play(page, "d5d6");
  await go(page, "Next panel");
  await expect(says(page)).toContainText("This is a bishop.");
  await page.reload(); // left in the middle: it goes on there
  await expect(page.getByRole("img", { name: "Panel 2 of 6" })).toBeVisible();
});

test("the last panel is the player's own mistake; missed, it comes back the next day", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-03-02T10:00:00") });
  await page.goto("/otto");
  await ready(page);
  await book(page, { days: [], back: [], now: { q: FIRST, n: 2, missed: [] }, first: { moves: QUEEN } });
  await page.reload();
  await expect(says(page)).toContainText("Move 8 of 8.");
  await type(page, "O-O");
  await expect(says(page)).toContainText("Your moves are played.");
  await go(page, "Next panel");
  await expect(says(page)).toContainText("This was in your game. You played Qxh7.");
  await expect(says(page)).toContainText("Rxh7");
  await go(page, "Take it back");
  await expect(page.getByRole("button", { name: "Show me" })).toHaveCount(0);
  for (let i = 0; i < 2; i++) {
    await type(page, i ? "Qxh7" : "Qg6"); // the pawn takes her
    await go(page, "Take it back");
  }
  await go(page, "Show me");
  await go(page, "See the whole page");
  await expect(page.getByTestId("otto-back")).toHaveText("One panel took you more than one try. It comes back first.");
  await page.clock.setFixedTime(new Date("2026-03-03T09:00:00"));
  await page.reload();
  await expect(page.getByTestId("otto-panel")).toContainText("The last panel is yours. From last time.");
  await go(page, "Take it back");
  await type(page, "Qf3"); // more than one move is good
  await expect(says(page)).toContainText("Qf3 works.");
  await go(page, "Next panel");
  await expect(says(page)).toContainText("This is a bishop.");
});

test("a game that ends in mate before the eighth move leads on, without a connection too", async ({ page, context }) => {
  await page.goto("/otto");
  await ready(page);
  await book(page, { days: [], back: [], now: { q: FIRST, n: 2, missed: [] }, first: { moves: "e2e4 e7e5 d1h5 b8c6 f1c4 g8f6".split(" ") } });
  await page.reload();
  await expect(says(page)).toContainText("Move 4 of 8.");
  await context.setOffline(true);
  await type(page, "Qxf7");
  await expect(says(page)).toContainText("Checkmate. You won.");
  await go(page, "Next panel");
  await expect(page.getByTestId("otto-panel")).toHaveAttribute("data-state", "wrong");
  await go(page, "Take it back");
  await expect(page.getByTestId("otto-panel")).toHaveAttribute("data-state", "turn");
});

test("the keyboard plays a panel, and after two misses the move can be shown", async ({ page }) => {
  await page.goto("/otto");
  await ready(page);
  await square(page, "e4").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await expect(square(page, "d5")).toBeFocused();
  await expect(square(page, "d5")).toHaveAccessibleName("d5, black knight: one move away");
  await page.keyboard.press("Enter");
  await expect(says(page)).toContainText("A piece nobody guards is free.");
  await expect(page.getByRole("button", { name: "Next panel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(square(page, "d5")).toBeFocused();
  for (let i = 0; i < 2; i++) {
    await expect(page.getByRole("button", { name: "Show me" })).toHaveCount(0);
    await play(page, "g4f4"); // the knight takes Otto
    await expect(says(page)).toContainText("Takes on d5: black knight from c7."); // the answer is only drawn: said in words too (372)
    await go(page, "Take it back");
  }
  await go(page, "Show me");
  await expect(says(page)).toContainText("One piece, two targets. That is a fork.");
  await expect(page.getByRole("button", { name: "Next panel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".o-type summary")).toBeFocused(); // typing is the keyboard's way to move on a whole board
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("e4");
  await page.keyboard.press("Enter");
  await expect(says(page)).toContainText("Move 2 of 8.");
});

test("a page of five panels begun before the short page came is drawn to its end", async ({ page }) => {
  await page.goto("/otto");
  await ready(page);
  await book(page, { days: [], back: [], now: { q: [0, 1, 2, 3, 4].map((i) => [0, i]), n: 2, missed: [] } });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Otto's day");
  for (const uci of DAY1.slice(2)) { await play(page, uci); await page.locator(".o-acts button").click(); }
  await expect(page.getByTestId("otto-page")).toContainText("Tomorrow: Otto meets a bishop.");
});

test("Otto's page stays while his week goes on; a player with games keeps their training, and finds Otto in the menu", async ({ page }) => {
  await page.goto("/");
  await play(page, "e4d5");
  await page.getByRole("button", { name: "Next panel" }).click();
  await seed(page, "puzzleAttempts", { puzzleId: "x", at: Date.now(), solved: true, themes: [], rating: 800, mode: "rated" });
  await page.reload();
  await expect(says(page)).toContainText("Both knights want to take Otto");
  await page.goto("/more");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Redraw the ending.");
  await seed(page, "games", { id: "lichess:a", source: "lichess", date: Date.now(), analysis: "pending", pgn: "1. e4 e5 *", white: "a", black: "b", userColor: "white", result: "*" });
  await page.goto("/");
  await expect(page.locator("#nav-btn-menu")).toBeVisible();
  await expect(page.locator(".o-home")).toHaveCount(0);
  await page.locator("#nav-btn-menu").click();
  await page.locator("#nav-index").getByRole("link", { name: "Otto's week" }).click();
  await expect(says(page)).toContainText("Both knights want to take Otto");
});

test("a tap that moves nothing is answered, and the king may be tried on an attacked square", async ({ page }) => {
  await page.goto("/otto");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await square(page, "d5").click();
  await expect(says(page)).toContainText("You move the white pieces.");
  await square(page, "e4").click();
  await square(page, "e6").click();
  await expect(says(page)).toContainText("Not there. The marked squares show how it moves.");
  await expect(square(page, "e4")).toHaveAttribute("aria-pressed", "true"); // still in the hand
  const days = [1, 2, 3, 4].map((n) => ({ at: `2026-01-0${n}`, missed: [] }));
  await seed(page, "settings", { key: "ottoBook", value: { days, back: [], at: "2026-01-04", now: { q: [[4, 0], [4, 1], [4, 2], [4, 3], [4, 4]], n: 1, missed: [] } } });
  await page.reload();
  await expect(says(page)).toContainText("Only one square is safe.");
  const king = page.locator('.o-squares [tabindex="0"]');
  await king.click();
  const marked = page.locator(".o-squares .o-dot, .o-squares .o-eat");
  expect(await marked.count()).toBeGreaterThan(1); // the picture does not give the answer away
  for (let i = 0; ; i++) { // the first marked square that is not the safe one
    await marked.nth(i).click();
    if ((await page.getByTestId("otto-panel").getAttribute("data-state")) !== "right") break;
  }
  await expect(says(page)).toContainText("That square is attacked.");
});

test("a page finished in another tab stays finished", async ({ page, context }) => {
  await page.goto("/otto");
  const old = await context.newPage();
  await old.goto("/otto");
  await expect(old.locator(".o-home[data-ready]")).toBeVisible();
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await book(page, { days: [], back: [], now: { q: [0, 1, 2, 3, 4].map((i) => [0, i]), n: 0, missed: [] } });
  await page.reload();
  await ready(page);
  for (const uci of DAY1) { await play(page, uci); await page.locator(".o-acts button").click(); }
  await expect(page.getByTestId("otto-page")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused(); // the last button is gone, the keyboard is not lost
  await play(old, DAY1[0]);
  await old.locator(".o-acts button").click();
  await expect(old.getByTestId("otto-page")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("otto-page")).toBeVisible();
});

test("dragging: the piece stays under the pointer, and lands", async ({ page }) => {
  await page.goto("/otto");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await page.getByTestId("otto-panel").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const at = async (s: string) => { const b = (await square(page, s).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
  const [x, y] = await at("e4"), [u, v] = await at("d5"), otto = page.locator('[data-piece][data-sq="e4"]');
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + u) / 2, (y + v) / 2, { steps: 4 });
  const b = (await otto.boundingBox())!;
  expect(Math.abs(b.x + b.width / 2 - (x + u) / 2)).toBeLessThan(4);
  await page.mouse.move(u, v, { steps: 4 }); await page.mouse.up();
  await expect(says(page)).toContainText("A piece nobody guards is free.");
});

test("what is tapped before the page works is not lost", async ({ page }) => {
  let go = () => {};
  const held = new Promise<void>((r) => { go = r; });
  await page.route("**/_next/static/**/*.js", async (r) => { await held; await r.continue().catch(() => {}); });
  await page.goto("/", { waitUntil: "commit" });
  await square(page, "e4").click();
  await expect(page.locator("html")).toHaveAttribute("data-tap", "");
  await square(page, "d5").click();
  go();
  await expect(says(page)).toContainText("A piece nobody guards is free.");
});

test("with games here, Today still offers the page promised for today; after the week the puzzles are the way on", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  const day = { at: "2026-01-01", missed: [] };
  await seed(page, "settings", { key: "ottoBook", value: { days: Array(7).fill(day), back: [], at: "2026-01-01" } });
  await page.reload();
  await expect(page.getByTestId("otto-page").getByRole("link", { name: "Go to the puzzles" })).toHaveClass(/btn-go/);
  await seed(page, "settings", { key: "ottoBook", value: { days: [day], back: [], at: "2026-01-01" } });
  await seed(page, "games", { id: "lichess:a", source: "lichess", date: Date.now(), analysis: "pending", pgn: "1. e4 e5 *", white: "a", black: "b", userColor: "white", result: "*" });
  await page.goto("/");
  const promised = page.getByRole("region", { name: "Otto's page for today" });
  await expect(promised).toContainText("Otto meets a bishop");
  await promised.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Otto meets a bishop");
});

for (const lang of ["", "/de", "/es", "/ru"]) test(`the front page is not wider than a small phone at 200% text ${lang || "/en"}`, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "32px"; }));
  await page.goto(`${lang}/`);
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.addStyleTag({ content: ".o-home > section * { overflow-wrap: normal !important; hyphens: manual !important; }" });
  expect(await page.locator(".o-home > section :is(h2, .btn)").evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth).map((e) => e.textContent)), "every word fits whole").toEqual([]);
});

test("a connection lost once the page works does not take the game's board away (397)", async ({ page, context }) => {
  await page.goto("/");
  await ready(page);
  await context.setOffline(true);
  await play(page, "e4d5");
  await go(page, "Next panel");
  await play(page, "d5d6");
  await go(page, "Next panel");
  await type(page, "e4");
  await expect(says(page)).toContainText("Move 2 of 8.");
  await expect(page.getByTestId("otto-panel").locator("cg-board piece")).toHaveCount(32);
});

for (const [lang, width, height] of [["", 1280, 720], ["", 1366, 768], ["", 390, 664], ["", 740, 360], ["/ru", 360, 640], ["/es", 360, 640]] as const)
  test(`the whole board is in view while moves are typed and after a mistake is taken back (398, 399) ${lang || "/en"} ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const seen = async (below: string) => expect.poll(() => page.evaluate((below) => {
      const now = document.querySelector(".o-frame[data-s=now]")!, board = now.querySelector("cg-board")!.getBoundingClientRect();
      return board.top >= document.querySelector(".site-nav")!.getBoundingClientRect().bottom - 1 && board.bottom <= innerHeight + 1 && now.querySelector(below)!.getBoundingClientRect().bottom <= innerHeight;
    }, below)).toBe(true);
    await page.goto(lang || "/");
    await ready(page);
    await book(page, { days: [], back: [], now: { q: FIRST, n: 2, missed: [] }, first: { moves: [] } });
    await page.reload();
    await ready(page);
    await type(page, "e4");
    await expect(page.locator(".o-frame[data-s=now] .o-panel")).toHaveAttribute("data-state", "turn");
    await seen(".o-type input");
    await book(page, { days: [], back: [], now: { q: FIRST, n: 3, missed: [] }, first: { moves: [] } });
    await page.reload();
    await ready(page);
    await page.locator(".o-acts button").first().click();
    await seen(".o-type summary");
  });
