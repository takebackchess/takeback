import { expect, test, type Page } from "@playwright/test";

// Otto's comic (components/otto): the first screen for someone new. A page of five panels a day; a missed panel comes back the next day.
const DAY1 = ["e4d5", "d5d6", "d6c7", "c7c8", "d4d8"];
const says = (page: Page) => page.locator(".o-words");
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

test("someone new plays a page on the front page, and the missed panel comes back the next day", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-03-02T10:00:00") });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Otto's day");
  await expect(page.locator("#nav-btn-menu")).toBeHidden();
  await expect(page.getByLabel("Your Lichess or Chess.com name")).toHaveCount(0);
  for (const [i, uci] of DAY1.entries()) {
    if (i === 2) {
      await play(page, "d6e7"); // the guarded knight: the king takes Otto
      await expect(says(page)).toHaveText("Otto is gone. Take it back.");
      await page.getByRole("button", { name: "Take it back" }).click();
      await expect(says(page)).toContainText("Otto can eat either knight");
    }
    await play(page, uci);
    await page.getByRole("button", { name: i === 4 ? "See the whole page" : "Next panel" }).click();
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You drew Otto's day.");
  await expect(page.getByTestId("otto-back")).toHaveText("One panel took you more than one try. It comes back first.");
  await expect(page.getByTestId("otto-page")).toContainText("Tomorrow: Otto meets a bishop.");
  await page.reload();
  await expect(page.getByTestId("otto-page")).toContainText("Back tomorrow");
  await expect(page.getByRole("region", { name: "My comics" }).getByRole("button")).toHaveCount(1);

  await page.clock.setFixedTime(new Date("2026-03-03T09:00:00"));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Otto meets a bishop");
  await expect(page.getByTestId("otto-panel")).toContainText("From last time.");
  await expect(page.getByRole("img", { name: "Panel 1 of 6" })).toBeVisible();
  await play(page, "d6c7");
  await page.getByRole("button", { name: "Next panel" }).click();
  await expect(says(page)).toContainText("This is a bishop.");
  await page.reload(); // left in the middle: it goes on there
  await expect(page.getByRole("img", { name: "Panel 2 of 6" })).toBeVisible();
});

test("the keyboard plays a panel, and after two misses the move can be shown", async ({ page }) => {
  await page.goto("/otto");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await square(page, "e4").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await expect(square(page, "d5")).toBeFocused();
  await expect(square(page, "d5")).toHaveAccessibleName("d5, black knight: one move away");
  await page.keyboard.press("Enter");
  await expect(says(page)).toHaveText("Pawns eat diagonally.");
  await expect(page.getByRole("button", { name: "Next panel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(square(page, "d5")).toBeFocused();
  for (let i = 0; i < 2; i++) {
    await expect(page.getByRole("button", { name: "Show me" })).toHaveCount(0);
    await play(page, "g4f4"); // the knight takes Otto
    await page.getByRole("button", { name: "Take it back" }).click();
  }
  await page.getByRole("button", { name: "Show me" }).click();
  await expect(says(page)).toHaveText("One piece attacks two. That is a fork.");
});

test("Otto's page stays while his week goes on; a player with games keeps their training, and finds Otto in the menu", async ({ page }) => {
  await page.goto("/");
  await play(page, "e4d5");
  await page.getByRole("button", { name: "Next panel" }).click();
  await seed(page, "puzzleAttempts", { puzzleId: "x", at: Date.now(), solved: true, themes: [], rating: 800, mode: "rated" });
  await page.reload();
  await expect(says(page)).toContainText("Two brothers are angry");
  await page.goto("/more");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Redraw the ending.");
  await seed(page, "games", { id: "lichess:a", source: "lichess", date: Date.now(), analysis: "pending", pgn: "1. e4 e5 *", white: "a", black: "b", userColor: "white", result: "*" });
  await page.goto("/");
  await expect(page.locator("#nav-btn-menu")).toBeVisible();
  await expect(page.locator(".o-home")).toHaveCount(0);
  await page.locator("#nav-btn-menu").click();
  await page.locator("#nav-index").getByRole("link", { name: "Otto's week" }).click();
  await expect(says(page)).toContainText("Two brothers are angry");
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
  await page.locator(".o-panel").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const at = async (s: string) => { const b = (await square(page, s).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
  const [x, y] = await at("e4"), [u, v] = await at("d5"), otto = page.locator('[data-piece][data-sq="e4"]');
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + u) / 2, (y + v) / 2, { steps: 4 });
  const b = (await otto.boundingBox())!;
  expect(Math.abs(b.x + b.width / 2 - (x + u) / 2)).toBeLessThan(4);
  await page.mouse.move(u, v, { steps: 4 }); await page.mouse.up();
  await expect(says(page)).toHaveText("Pawns eat diagonally.");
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
  await expect(says(page)).toHaveText("Pawns eat diagonally.");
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
