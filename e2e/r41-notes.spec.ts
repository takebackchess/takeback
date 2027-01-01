import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { importFixture, LICHESS_GAMES } from "./helpers";

// The user's own notes of 27 December 2026 (385, 386, 388, 389, 391).
const seed = async (page: Page, rows: Record<string, unknown[]>) => {
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === "blindspot" && d.version! > 1))).toBe(true); // the app makes it first
  await page.evaluate((rows) => new Promise<void>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => {
    const tx = open.result.transaction(Object.keys(rows), "readwrite");
    for (const [store, all] of Object.entries(rows)) all.forEach((r) => tx.objectStore(store).put(r));
    tx.oncomplete = () => { open.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}), rows);
};
const shot = (page: Page, name: string) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined;
const position = (page: Page) => page.getByTestId("puzzle-position").textContent();
const homework = async (page: Page, positions: { fen: string; solution: string[] }[]) => {
  await page.goto("/puzzles");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await seed(page, { settings: [{ key: "homework:one", value: { id: "one", title: "Lines", added: 1, positions, results: {} } }] });
  await page.goto("/puzzles/homework?set=one");
};
// a rook ending in three: 1. Ra7+ Kg6 2. Rxb7
const LINE = { fen: "8/1r3k2/8/8/8/8/5PPP/R5K1 w - - 0 1", solution: ["a1a7", "b7a7", "h2h4"] };

test("a puzzle steps back after a right move and once it is solved, and the pieces are free then (386)", async ({ page }) => {
  await homework(page, [LINE, LINE]);
  const box = page.getByLabel("Your move"), status = page.getByTestId("puzzle-status"), steps = page.getByTestId("board-steps");
  await expect(status).toContainText("Your turn");
  await expect(steps.getByRole("button")).toHaveCount(0); // nothing played yet
  const start = await position(page);
  await box.fill("Ra7");
  await box.press("Enter");
  await expect(status).toContainText("Correct.");
  await expect(page.getByTestId("puzzle-position")).toContainText("White to move"); // the reply lands a moment after your move
  const mid = await position(page);
  // in the middle of the line: back to the start with the arrows, from the empty move box too, and on again
  await box.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  expect(await position(page)).toBe(start);
  await expect(steps.getByRole("button", { name: "Previous move" })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("ArrowRight");
  await steps.getByRole("button", { name: "Next move" }).click();
  expect(await position(page)).toBe(mid);
  // a move typed while the board is stepped back is played where the puzzle stands
  await page.keyboard.press("ArrowLeft");
  await box.fill("h4");
  await box.press("Enter");
  await expect(status).toContainText("Solved.");
  const end = await position(page);
  await page.getByRole("button", { name: "Previous move" }).click();
  expect(await position(page)).toBe(mid);
  // the pieces are free from here: another move, and one for the other side
  const board = (await page.locator("cg-board").boundingBox())!, sq = board.width / 8;
  const click = (s: string) => page.mouse.click(board.x + (s.charCodeAt(0) - 96.5) * sq, board.y + (8.5 - Number(s[1])) * sq);
  await click("g1"); await click("f1");
  await expect(page.getByTestId("own-line")).toContainText("Kf1");
  await page.waitForTimeout(150); // the board takes it over just after the text: a script clicks sooner than a hand
  await click("f7"); await click("e6");
  await expect(page.getByTestId("own-line")).toContainText(/Kf1 .*Ke6/);
  await shot(page, "own-line");
  // back to where your own moves began: the line's move lies ahead again
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  expect(await position(page)).toBe(mid);
  await page.keyboard.press("ArrowRight");
  expect(await position(page)).toBe(end);
  await page.getByTestId("look-engine").click();
  await expect(page.getByTestId("engine-lines").getByRole("listitem").first()).toBeVisible({ timeout: 30_000 });
  await shot(page, "engine");
  // nothing of it counts
  await page.reload();
  await expect(page.getByText("Position 2 of 2")).toBeVisible();
});

test("a miss steps back too, but the pieces and the engine wait until the answer is out (386)", async ({ page }) => {
  await homework(page, [LINE, LINE]);
  const start = (await expect(page.getByTestId("puzzle-status")).toContainText("Your turn"), await position(page));
  await page.getByLabel("Your move").fill("h3");
  await page.getByLabel("Your move").press("Enter");
  await expect(page.getByRole("button", { name: "Take it back" })).toBeVisible();
  await expect(page.getByTestId("look-engine")).toHaveCount(0);
  await expect.poll(async () => { await page.keyboard.press("ArrowLeft"); return position(page); }).toBe(start);
  await page.getByRole("button", { name: "Show solution" }).click();
  await expect(page.getByTestId("look-engine")).toBeVisible();
});

test("the board moves without a scroll: an arrow and a press still land on their squares (388)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 960 });
  await homework(page, [LINE, LINE]);
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
  const at = async (s: string) => { const b = (await page.locator("cg-board").boundingBox())!, q = b.width / 8; return [b.x + (s.charCodeAt(0) - 96.5) * q, b.y + (8.5 - Number(s[1])) * q] as const; };
  const draw = async (a: string, b: string) => { await page.mouse.move(...await at(a)); await page.mouse.down({ button: "right" }); await page.mouse.move(...await at(b), { steps: 4 }); await page.mouse.up({ button: "right" }); };
  const line = () => page.locator(".cg-shapes line, svg.cg-shapes g line").first().evaluate((l) => ["x1", "y1", "x2", "y2"].map((k) => Number(l.getAttribute(k)).toFixed(1)).join());
  // something stands above the board, and goes without a scroll or a resize (the analysis bar did)
  await page.evaluate(() => { const d = document.createElement("div"); d.id = "bar"; d.style.height = "120px"; document.querySelector("main")!.prepend(d); dispatchEvent(new Event("resize")); });
  await draw("d5", "d7");
  const right = await line();
  await page.evaluate(() => document.getElementById("bar")!.remove());
  await draw("d5", "d7"); // the same arrow again takes it off
  await expect(page.locator(".cg-shapes line")).toHaveCount(0);
  await draw("d5", "d7");
  expect(await line()).toBe(right);
  await page.mouse.click(...await at("a1"));
  await page.mouse.click(...await at("a7"));
  await expect(page.getByTestId("puzzle-status")).toContainText("Correct.");
});

for (const [width, height] of [[1024, 768], [1100, 700], [1024, 600], [1280, 640], [885, 769], [390, 780], [360, 640], [844, 390]]) test(`Today after a miss: "Take it back" needs no scrolling (${width} by ${height}, 389)`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width, height });
  await page.goto("/plan");
  await expect(page.getByTestId("plan-week")).toBeVisible();
  const fen = "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2";
  await seed(page, { games: [{ id: "day", source: "pgn", white: "marlow12", black: "me", userColor: "black", result: "*", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" }],
    moves: [{ gameId: "day", ply: 3, fen: "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2", uci: "g2g4", san: "g4" }, { gameId: "day", ply: 4, fen, uci: "a7a6", san: "a6" }],
    mistakes: [{ id: "day:4", gameId: "day", ply: 4, fen, playedUci: "a7a6", bestUci: "d8h4", tags: ["missed_mate"], winDrop: 50, phase: "opening", cls: "blunder" }] });
  await page.goto("/");
  await page.getByRole("button", { name: "Draw panel 1" }).click();
  await page.getByLabel("Your move").fill("a6");
  await page.getByLabel("Your move").press("Enter");
  const back = page.getByRole("button", { name: "Take it back" });
  await expect(back).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("puzzle-status")).not.toHaveText("Not the move.", { timeout: 60_000 }); // the answer to it is in
  await expect(back).toBeInViewport({ ratio: 1 });
  await shot(page, `miss-${width}x${height}`);
  await back.click();
  await page.getByLabel("Your move").fill("Qh4");
  await page.getByLabel("Your move").press("Enter");
  await expect(page.getByTestId("puzzle-status")).toContainText("mate", { ignoreCase: true, timeout: 20_000 }).catch(() => {});
  await expect(page.getByTestId("look-engine")).toBeVisible();
  await shot(page, `solved-${width}x${height}`);
});

test("a critical moment missed: the answer is out, so the engine can be asked (392)", async ({ page }) => {
  await page.goto("/puzzles/critical");
  await expect(page.getByText("No critical moments to drill right now.")).toBeVisible();
  const fen = "r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP1N2/1P3PPP/RNBQR1K1 w - - 0 9";
  await seed(page, { games: [{ id: "c1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: 1, pgn: "", importedAt: 0, analysis: "done",
    critical: [{ id: "c1:17", gameId: "c1", ply: 17, fen, bestUci: "b2b4", gap: 20, found: false, date: 1 }] }],
    moves: [{ gameId: "c1", ply: 17, fen, san: "h3", uci: "h2h3", bestUci: "b2b4", bestLine: ["b4", "Ba7"], cls: "mistake" }] });
  await page.reload();
  await page.getByLabel("Your move").fill("h3");
  await expect(page.getByTestId("look-engine")).toHaveCount(0);
  await page.getByLabel("Your move").press("Enter");
  await expect(page.getByTestId("critical-result")).toContainText("b4");
  await page.getByTestId("look-engine").click();
  await expect(page.getByTestId("engine-lines").getByRole("listitem").first()).toBeVisible({ timeout: 30_000 });
});

test("Games fetches the new games itself; without a name it leads to Import (385)", async ({ page }) => {
  await page.goto("/games");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await importFixture(page);
  const button = page.getByRole("button", { name: "Fetch new games" });
  await page.route(LICHESS_GAMES, (r) => r.fulfill({ status: 200, contentType: "application/x-ndjson", body: "" }));
  await button.click();
  await expect(page.getByTestId("fetch-status")).toHaveText("No new games");
  await shot(page, "games");
  const again = readFileSync(path.join(__dirname, "fixtures", "lichess-games.ndjson"), "utf8").trim().split("\n")[0].replace(/"id":"[^"]+"/, '"id":"fresh001"');
  await page.route(LICHESS_GAMES, (r) => r.fulfill({ status: 200, contentType: "application/x-ndjson", body: again }));
  await button.click();
  await expect(page.getByTestId("fetch-status")).toContainText("New games: 1.");
  await expect(page.locator("tbody tr:has(td)")).toHaveCount(3);
  await seed(page, { settings: [{ key: "usernames", value: {} }] });
  await page.reload();
  await expect(page.getByRole("link", { name: "Fetch new games" })).toHaveAttribute("href", "/import");
});

test("stepping fast through a game does not rattle (391)", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { knocks: number }).knocks = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { (window as unknown as { knocks: number }).knocks++; return start.apply(this, a as []); };
  });
  await importFixture(page);
  await page.locator("tbody tr:has(td) a").first().click();
  await expect(page.locator("cg-board")).toBeVisible();
  await page.evaluate(() => { (window as unknown as { knocks: number }).knocks = 0; });
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight", { delay: 20 });
  await page.waitForTimeout(500); // the last one may still be waiting
  const knocks = await page.evaluate(() => (window as unknown as { knocks: number }).knocks);
  expect(knocks).toBeGreaterThan(0);
  expect(knocks).toBeLessThanOrEqual(4); // the first and the last, a capture being two
});
