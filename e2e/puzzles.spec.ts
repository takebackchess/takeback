import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";
import { importFixture } from "./helpers";
import { mistakeLine } from "../lib/puzzles/mistakeLine";

const DIR = path.join(__dirname, "fixtures", "puzzles");
type Tuple = [string, string, string, number, string, string];
const shard = (rel: string) => JSON.parse(readFileSync(path.join(DIR, rel), "utf8")) as Tuple[];
const MIX = shard("mix/1500.json");

// Serves the fixture shards; the /puzzles/* page routes are not matched (they don't end in .json).
async function servePuzzles(page: Page) {
  const serve = (route: import("@playwright/test").Route) =>
    route.fulfill({ path: path.join(DIR, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
  await page.route("**/puzzles/**/*.json", serve);
  await page.route("**/puzzles/index.json", serve);
}

async function typeMove(page: Page, move: string) {
  const input = page.getByLabel("Your move");
  await input.fill(move);
  await input.press("Enter");
}

test("hub: one drill to do now, then goals with their drills, then the whole sheet; a strong player gets the sheet open", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles");
  const main = page.getByRole("main");
  // a fresh profile is offered a rated puzzle, and the board shows the very position the button opens
  const first = page.getByTestId("first-drill");
  await expect(first.getByRole("heading", { name: "Find the best move" })).toBeVisible();
  await expect(first.locator("cg-board piece").first()).toBeVisible();
  const men = await first.locator("cg-board piece").count();
  await expect(main.getByTestId("drill-group").first()).toBeHidden(); // the sheet waits behind its fold

  // a goal opens to its few drills; with no games the ones made from them wait, unlinked
  const goal = (name: string) => main.locator("details[name=puzzle-goal]").filter({ has: page.getByText(name, { exact: true }) });
  await goal("Think before I move").locator("summary").click();
  await expect(goal("Think before I move").getByText("Name what your opponent wants to play next.")).toBeVisible();
  await expect(goal("Think before I move").getByText("Needs games").first()).toBeVisible();
  await expect(goal("Think before I move").getByRole("listitem").getByRole("link", { name: "What's the threat?" })).toHaveCount(0);
  await goal("Be quick").locator("summary").click();
  await expect(goal("Think before I move").getByText("Name what your opponent wants to play next.")).toBeHidden(); // one goal at a time
  for (const [name, href] of [["Streak", "/puzzles/streak"], ["Storm", "/puzzles/storm"], ["Race your ghost", "/puzzles/race"]])
    await expect(goal("Be quick").getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  await expect(page.getByTestId("drills-waiting")).toHaveText("11 drills wait for your games. Import them.");
  await expect(page.getByTestId("drills-waiting").getByRole("link", { name: "Import them" })).toHaveAttribute("href", "/import");

  // the sheet has every drill, what is ready and why not
  await page.getByTestId("all-drills").locator("summary").click();
  for (const m of ["critical", "playout", "threat", "defence", "deep", "positional", "compare", "judge", "repertoire", "gaps"])
    await expect(page.getByTestId(`ready-${m}`)).toHaveText("Needs games");
  await expect(page.getByTestId("ready-endgames")).toHaveText("5");
  await expect(page.getByTestId("ready-clock")).toHaveText("10"); // easy puzzles fill it: it needs no games (418)
  const sheet = main.getByRole("table");
  for (const [name, href] of [["Rated", "/puzzles/rated"], ["Repeat a set", "/puzzles/cycle"], ["Endgame syllabus", "/puzzles/endgames"], ["One pattern", "/puzzles#theme"], ["Storm", "/puzzles/storm"]])
    await expect(sheet.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  await expect(sheet.getByRole("link", { name: "Critical moments" })).toHaveCount(0);

  await first.getByRole("link", { name: "Solve this position" }).click();
  await expect(page).toHaveURL(/\/puzzles\/rated$/);
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
  await expect(page.locator("[data-puzzle-id] cg-board piece:not(.ghost)")).toHaveCount(men);

  await page.goto("/settings");
  await page.getByRole("group", { name: "Your level" }).getByRole("radio", { name: "Strong player" }).check();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/puzzles");
  await expect(page.getByTestId("ready-clock")).toBeVisible();
  const groups = await main.getByTestId("drill-group").allTextContents();
  expect(groups[0]).toBe("Fix my own mistakes");
  expect(groups.at(-1)).toBe("Find the winning move");
  // phones: a row is its name and one line over its figure
  await expect(main.getByText("Name what your opponent wants to play next.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("hub doors: five side by side on a wide screen, the open list under them all; rows on a phone; a link opens its door", async ({ page }) => {
  await servePuzzles(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/puzzles#think");
  const doors = page.locator("details[name=puzzle-goal] > summary");
  const box = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!;
  await expect(page.locator("#think")).toHaveAttribute("open", "");
  await expect(doors.nth(2)).toBeInViewport({ ratio: 1 });
  const tops = await doors.evaluateAll((all) => all.map((x) => Math.round(x.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const [first, last, list] = [await box(doors.first()), await box(doors.last()), await box(page.locator("#think ul"))];
  expect(list.y).toBeGreaterThanOrEqual(last.y + last.height - 1);
  expect([Math.round(list.x), Math.round(list.x + list.width)]).toEqual([Math.round(first.x), Math.round(last.x + last.width)]);
  // the keyboard opens a door, and its drills are the next stops
  await doors.last().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#quick ul")).toBeVisible();
  await expect(page.locator("#think ul")).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(page.locator("#quick").getByRole("link", { name: "Streak", exact: true })).toBeFocused();

  await page.setViewportSize({ width: 320, height: 640 });
  expect((await box(doors.nth(1))).y).toBeGreaterThan((await box(doors.first())).y + 60);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the whole board and the move box are in the window without scrolling", async ({ page }) => {
  await servePuzzles(page);
  for (const [width, height] of [[1366, 700], [1366, 650], [1920, 950]]) {
    await page.setViewportSize({ width, height });
    for (const url of ["/puzzles/rated", "/puzzles/theme?theme=fork"]) {
      await page.goto(url);
      await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
      const bottom = async (l: ReturnType<Page["locator"]>) => { const b = (await l.boundingBox())!; return b.y + b.height; };
      expect(await page.evaluate(() => scrollY)).toBe(0);
      expect(await bottom(page.locator("cg-board"))).toBeLessThanOrEqual(height);
      expect(await bottom(page.locator(".board-caption"))).toBeLessThanOrEqual(height);
      expect(await bottom(page.getByLabel("Your move"))).toBeLessThanOrEqual(height);
    }
  }
});

test("focus: only the board and the move box, through the next puzzle, until everything is asked back or another page", async ({ page }) => {
  await servePuzzles(page);
  await page.setViewportSize({ width: 1366, height: 700 });
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status"), root = page.locator("[data-puzzle-id]"), nav = page.locator(".site-nav");
  const toggle = page.getByTestId("focus-toggle"), title = page.getByRole("heading", { level: 1 });
  await expect(status).toContainText("Your turn");
  const small = (await page.locator("cg-board").boundingBox())!.height;
  await toggle.click();
  await expect(nav).toBeHidden();
  await expect(title).toBeHidden();
  await expect(page.getByLabel("Your move")).toBeVisible();
  const big = (await page.locator("cg-board").boundingBox())!;
  expect(big.height).toBeGreaterThan(small);
  expect(big.y + big.height).toBeLessThanOrEqual(700);

  // the result's own actions stay, and the next puzzle is still in focus
  const id = (await root.getAttribute("data-puzzle-id"))!;
  const moves = MIX.find((t) => t[0] === id)![2].split(" ");
  for (let i = 1; i < moves.length; i += 2) {
    await typeMove(page, moves[i]);
    await expect(status).toContainText(i + 2 < moves.length ? "Correct." : "Solved.");
  }
  await page.getByRole("button", { name: "Next puzzle" }).click();
  await expect(root).not.toHaveAttribute("data-puzzle-id", id);
  await expect(status).toContainText("Your turn");
  await expect(nav).toBeHidden();

  await page.getByTestId("solo-all").click();
  await expect(nav).toBeVisible();
  await page.keyboard.press("z");
  await expect(nav).toBeHidden();
  await page.keyboard.press("z");
  await expect(nav).toBeVisible();

  await toggle.click();
  await expect(nav).toBeHidden();
  await page.goBack().catch(() => {}); // away and back: no page is left without its bar
  await page.goto("/puzzles");
  await expect(nav).toBeVisible();
  // a page change inside the app ends it too
  await page.getByTestId("first-drill").getByRole("link", { name: "Solve this position" }).click();
  await expect(status).toContainText("Your turn");
  await expect(nav).toBeHidden(); // the choice is remembered
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Puzzles", exact: true })).toBeVisible();
  await expect(nav).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
});

/** A club player: rated puzzles start at 1500, the fixtures' level, and a miss costs points. */
async function atClub(page: Page) {
  await page.goto("/more");
  await page.getByRole("radio", { name: "Club or online" }).click();
  await expect.poll(() => page.evaluate(() => new Promise((res) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => { const get = open.result.transaction("settings").objectStore("settings").get("level"); get.onsuccess = () => { open.result.close(); res(get.result?.value); }; };
  }))).toBe("club");
}

test("rated: solve raises the rating, next puzzle, wrong move fails; fits 375 px", async ({ page }) => {
  await servePuzzles(page);
  await atClub(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status");
  await expect(status).toContainText("Your turn");
  await expect(page.getByTestId("puzzle-rating")).toContainText("1500");

  const root = page.locator("[data-puzzle-id]");
  const id = (await root.getAttribute("data-puzzle-id"))!;
  const moves = MIX.find((t) => t[0] === id)![2].split(" ");
  for (let i = 1; i < moves.length; i += 2) {
    await typeMove(page, moves[i]);
    await expect(status).toContainText(i + 2 < moves.length ? "Correct." : "Solved.");
  }
  await expect(page.getByRole("status").filter({ hasText: "Puzzle rating" })).toContainText(/\(\+\d+\)/);
  await expect(page.getByTestId("puzzle-position")).toContainText(/^White: K[a-h][1-8].* (White|Black) to move\.$/);
  await expect(page.getByTestId("puzzle-why")).toBeVisible();
  // once solved, the motif only: no phase, length or eval labels
  await expect(page.getByTestId("puzzle-motifs")).toHaveText("Fork. One piece attacks two at once.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "Next puzzle" }).click();
  await expect(root).not.toHaveAttribute("data-puzzle-id", id);
  await expect(status).toContainText("Your turn");
  const id2 = (await root.getAttribute("data-puzzle-id"))!;
  const [, fen, line] = MIX.find((t) => t[0] === id2)!;
  const [opening, best] = line.split(" ");
  const c = new Chess(fen);
  c.move({ from: opening.slice(0, 2), to: opening.slice(2, 4) });
  const wrong = c.moves({ verbose: true }).find((m) => m.from + m.to !== best.slice(0, 4))!;
  await typeMove(page, wrong.from + wrong.to + (wrong.promotion ?? ""));
  await expect(status).toContainText("Not the move.");
  // then the engine's reply; the status never says "Failed": Today's own "Missed" label says it once
  await expect(status).toContainText("Not the move: after ", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Show solution" })).toBeVisible();
  await expect(page.getByTestId("puzzle-motifs")).toContainText("Fork. One piece attacks two at once."); // after a miss too
  // phones: the result and its actions in one band under the board, before the move box (T14)
  const board = (await page.locator("cg-board").boundingBox())!;
  const statusBox = (await status.boundingBox())!;
  const solutionBtn = (await page.getByRole("button", { name: "Show solution" }).boundingBox())!;
  expect(statusBox.y).toBeGreaterThan(board.y + board.height);
  expect(solutionBtn.y).toBeGreaterThan(statusBox.y);
  expect(solutionBtn.y).toBeLessThan((await page.getByLabel("Your move").boundingBox())!.y);

  // Taking the move back goes on with the same puzzle, which is not rated again; the whole line again is offered only later in a line.
  await expect(page.locator("[data-state]")).toHaveAttribute("data-state", "missed");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  const rating = page.getByTestId("puzzle-rating");
  const rated = await rating.textContent();
  await page.getByRole("button", { name: "Take it back" }).click();
  await expect(root).toHaveAttribute("data-puzzle-id", id2);
  await expect(status).toContainText("Your turn");
  await expect(page.locator("[data-state]")).toHaveAttribute("data-state", "turn");
  await typeMove(page, "Zz9");
  await expect(status).toHaveText("Not a legal move: 'Zz9'");
  await typeMove(page, wrong.from + wrong.to + (wrong.promotion ?? ""));
  await expect(status).toContainText(/Not the move[.:]/); // the refutation is cached now
  await expect(rating).toHaveText(rated!);
  // n moves on once a result is shown
  await page.keyboard.press("n");
  await expect(root).not.toHaveAttribute("data-puzzle-id", id2);
});

test("a missed puzzle is back in Due today the next day, unrated; solved, its next visit is a new position on the same idea", async ({ page }) => {
  await servePuzzles(page);
  const at = new Date("2026-11-10T20:00:00");
  await page.clock.install({ time: at });
  await page.goto("/puzzles/theme?theme=fork");
  const status = page.getByTestId("puzzle-status"), root = page.locator("[data-puzzle-id]");
  const id = (await root.getAttribute("data-puzzle-id"))!;
  const of = (x: string) => shard("fork/1500.json").find((t) => t[0] === x)!;
  const [opening, best] = of(id)[2].split(" ");
  const c = new Chess(of(id)[1]);
  c.move({ from: opening.slice(0, 2), to: opening.slice(2, 4) });
  const wrong = c.moves({ verbose: true }).find((m) => m.from + m.to !== best.slice(0, 4) && !m.promotion)!;
  await typeMove(page, wrong.from + wrong.to);
  await expect(status).toContainText("Not the move: after ", { timeout: 30_000 });
  const kept = () => page.evaluate((id) => new Promise<{ due: number; fresh?: boolean; puzzle: { id: string } } | undefined>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => { const get = open.result.transaction("settings").objectStore("settings").get(`missed:${id}`); get.onsuccess = () => res(get.result?.value); get.onerror = () => rej(get.error); };
  }), id);
  await expect.poll(async () => (await kept())?.puzzle.id).toBe(id);

  await page.goto("/due"); // not again the same evening
  await expect(page.getByText("Nothing is due now.")).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-11-11T08:00:00"));
  await page.reload();
  await expect(page.getByTestId("due-kinds")).toHaveText(/^Missed puzzles.*1$/);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText("A puzzle you missed is back.")).toBeVisible();
  await expect(root).toHaveAttribute("data-puzzle-id", id);
  const moves = of(id)[2].split(" ");
  await page.clock.resume();
  for (let i = 1; i < moves.length; i += 2) {
    await typeMove(page, moves[i]);
    await expect(status).toContainText(i + 2 < moves.length ? "Correct." : "Solved.");
  }
  await expect.poll(async () => (await kept())?.fresh).toBe(true);
  expect((await kept())!.puzzle.id).not.toBe(id);
  await page.goto("/due");
  await expect(page.getByText("Nothing is due now.")).toBeVisible();
});

test("due: an answer that couldn't be saved says so, without a date for its next visit", async ({ page }) => {
  await page.goto("/puzzles");
  await expect(page.getByTestId("first-drill")).toBeVisible(); // the app has opened its database
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "mistakes", "cards"], "readwrite");
      const past = Date.now() - 864e5;
      tx.objectStore("games").put({ id: "g1", source: "pgn", white: "me", black: "foe", userColor: "white", result: "1-0", date: past, pgn: "", importedAt: past, analysis: "done" });
      tx.objectStore("mistakes").put({ id: "g1:1", gameId: "g1", ply: 1, fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", playedUci: "e1e2", bestUci: "e1e8", tags: [], winDrop: 50, phase: "endgame", cls: "blunder" });
      tx.objectStore("cards").put({ id: "g1:1", mistakeId: "g1:1", due: past, introducedAt: past,
        fsrs: { due: past, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 1, lapses: 0, state: 2, last_review: past - 864e5 } });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) {
      if (this.name === "cards") throw new DOMException("full", "QuotaExceededError");
      return put.apply(this, a);
    };
  });
  await page.goto("/due");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
  await typeMove(page, "e1e8");
  await expect(page.getByText(/Couldn't save this/)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("due-next")).toHaveCount(0);
});

// Next keeps a left page mounted, hidden: its board must not hold the page in focus mode once the last one here is gone
for (const width of [1366, 375]) test(`focus ends with the last board, though a page left before still has one (${width} px)`, async ({ page }) => {
  await servePuzzles(page);
  await page.setViewportSize({ width, height: 800 });
  await page.goto("/puzzles");
  await expect(page.getByTestId("first-drill")).toBeVisible(); // the app has opened its database
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "mistakes", "cards"], "readwrite");
      const past = Date.now() - 864e5;
      tx.objectStore("games").put({ id: "g1", source: "pgn", white: "me", black: "foe", userColor: "white", result: "1-0", date: past, pgn: "", importedAt: past, analysis: "done" });
      tx.objectStore("mistakes").put({ id: "g1:1", gameId: "g1", ply: 1, fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", playedUci: "e1e2", bestUci: "e1e8", tags: [], winDrop: 50, phase: "endgame", cls: "blunder" });
      tx.objectStore("cards").put({ id: "g1:1", mistakeId: "g1:1", due: past, introducedAt: past,
        fsrs: { due: past, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 1, lapses: 0, state: 2, last_review: past - 864e5 } });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  const seen = (testid: string) => page.getByTestId(testid).filter({ visible: true });
  await page.locator("#general > summary").click();
  await page.locator("#general").getByRole("link", { name: "Rated", exact: true }).click();
  await expect(seen("puzzle-status")).toContainText("Your turn");
  await page.goBack();
  await seen("first-drill").getByRole("link", { name: "Solve this position" }).click();
  await expect(page).toHaveURL(/\/puzzles\/mistakes$/);
  await expect(seen("puzzle-status")).toContainText("Your turn");
  await expect.poll(() => page.locator(".board-roomy").count()).toBeGreaterThan(1); // the rated page's board is still there

  await seen("focus-toggle").click();
  await expect(page.locator(".site-nav")).toBeHidden();
  const input = page.getByLabel("Your move").filter({ visible: true });
  await input.fill("Re8#");
  await input.press("Enter");
  await expect(seen("puzzle-status")).toContainText("Solved.");
  await expect(page.locator(".site-nav")).toBeHidden();
  await page.getByRole("button", { name: "Next puzzle" }).filter({ visible: true }).click();
  await expect(page.getByText(/^No cards due/)).toBeVisible();
  await expect(page.locator(".site-nav")).toBeVisible();
  await expect.poll(() => page.evaluate(() => "solo" in document.documentElement.dataset || document.fullscreenElement !== null)).toBe(false);
});

// 415: what was answered today is done for today; the ones missed can be tried again at once, as practice
test("your mistakes end with the ones missed: again now as practice, and back tomorrow, not before", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles");
  await expect(page.getByTestId("first-drill")).toBeVisible();
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "mistakes"], "readwrite");
      const past = Date.now() - 864e5;
      tx.objectStore("games").put({ id: "g1", source: "pgn", white: "me", black: "foe", userColor: "white", result: "1-0", date: past, pgn: "", importedAt: past, analysis: "done" });
      for (const [ply, fen] of [[1, "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1"], [3, "6k1/5ppp/8/8/8/8/5PPP/4R2K w - - 0 1"], [5, "6k1/5ppp/8/8/8/7P/5PP1/4R1K1 w - - 0 1"]] as const)
        tx.objectStore("mistakes").put({ id: `g1:${ply}`, gameId: "g1", ply, fen, playedUci: "e1e2", bestUci: "e1e8", tags: [], winDrop: 50, phase: "endgame", cls: "blunder" });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  const cards = () => page.evaluate(() => new Promise<string>((res) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const q = open.result.transaction("cards").objectStore("cards").getAll();
      q.onsuccess = () => { open.result.close(); res(JSON.stringify(q.result)); };
    };
  }));
  const status = page.getByTestId("puzzle-status"), next = page.getByRole("button", { name: "Next puzzle" }), end = page.getByTestId("puzzle-end");
  const answer = async (move: string) => {
    await expect(status).toContainText("Your turn");
    await typeMove(page, move);
    if (move !== "e1e8") await page.getByRole("button", { name: "Show solution" }).click();
    await next.click();
  };
  await page.goto("/puzzles/mistakes");
  await answer("e1e8");
  await answer("e1e2");
  await answer("e1e2");
  await expect(end).toContainText("1 of 3 solved.");
  await expect(end).toContainText("The 2 you missed come back tomorrow.");
  await expect(end).toBeFocused();
  await expect(page.getByTestId('nav-due-link')).toHaveCount(0); // the bar agrees: nothing is due
  const stored = await cards();

  await page.getByRole("button", { name: "Try the 2 you missed again" }).click();
  await expect(page.getByText("Second try, for practice. Your first answer still counts.")).toBeVisible();
  await answer("e1e8");
  await answer("e1e2");
  await expect(end).toContainText("1 of 3 solved.");
  await page.getByRole("button", { name: "Try the one you missed again" }).click();
  await answer("e1e8");
  await expect(end).toContainText("On the second try you found every one.");
  await expect(page.getByRole("button", { name: /you missed again/ })).toHaveCount(0);
  expect(await cards()).toBe(stored); // practice: no date moved

  // the way back shows none of them today
  await page.goto("/puzzles/mistakes");
  await expect(page.getByText(/^No cards due\. Next review tomorrow/)).toBeVisible();
  await page.goto("/due");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toHaveCount(0);
  // and the next day they are there
  await page.clock.setSystemTime(Date.now() + 864e5);
  await page.goto("/puzzles/mistakes");
  await expect(status).toContainText("Your turn");
});

test("one pattern: each has a line on what it is, the start button names the chosen one, all of them are one step in", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles");
  const patterns = page.getByRole("region", { name: "Practise one pattern" });
  await expect(patterns.getByRole("radio", { name: /^Fork/ })).toBeChecked();
  await expect(patterns.getByText("One piece attacks two at once.")).toBeVisible();
  await patterns.getByRole("button", { name: /^Show all \d+ patterns$/ }).click();
  await expect(patterns.getByRole("button", { name: /^Show all/ })).toHaveCount(0);
  await patterns.getByRole("radio", { name: /^Mate in 1/ }).check();
  await expect(patterns.getByRole("link", { name: "Practise: Mate in 1" })).toHaveAttribute("href", "/puzzles/theme?theme=mateIn1");
  await patterns.getByRole("radio", { name: /^Fork/ }).check();
  await patterns.getByRole("link", { name: "Practise: Fork" }).click();
  await expect(page).toHaveURL(/\/puzzles\/theme\?theme=fork$/);
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
  const fork = [...shard("fork/1500.json"), ...shard("fork/1800.json")].map((t) => t[0]);
  expect(fork).toContain(await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"));
});

test("theme mode without a valid theme asks you to choose one", async ({ page }) => {
  await servePuzzles(page);
  for (const url of ["/puzzles/theme", "/puzzles/theme?theme=nope", "/puzzles/theme?theme=mix"]) {
    await page.goto(url);
    await expect(page.getByRole("link", { name: "Choose a theme" })).toHaveAttribute("href", "/puzzles#theme");
  }
  await page.getByRole("link", { name: "Choose a theme" }).click();
  await expect(page.getByRole("heading", { name: "Practise one pattern" })).toBeInViewport();
  await expect(page.getByRole("radio", { name: /^Fork/ })).toBeInViewport();
});

test("load error shows Try again, which recovers", async ({ page }) => {
  await page.route("**/puzzles/index.json", (r) => r.fulfill({ status: 404 }));
  await page.goto("/puzzles/rated");
  await expect(page.getByText("Couldn't load puzzles.")).toBeVisible();
  await page.unroute("**/puzzles/index.json");
  await servePuzzles(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
});

test("unknown mode is the not-found page, kept out of search", async ({ page }) => {
  await page.goto("/puzzles/nope"); // the first request may answer 200 (see the layout's comment); the page is right
  await expect(page.getByRole("heading", { name: "Page not found." })).toBeVisible();
  // Next adds its own noindex tag to a not-found page, next to the layout's "noindex, nofollow"
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
});

test("mistakes: due card solved, due count drops", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });

  await page.goto("/puzzles");
  const due = page.getByTestId("mistakes-due");
  await expect(due).toContainText(/\d+ due/);
  const n = Number((await due.textContent())!.match(/(\d+) due/)![1]);
  expect(n).toBeGreaterThan(0);

  await page.goto("/puzzles/mistakes");
  // the opponent's move that led there is named, as in a rated puzzle; the kind of mistake waits for the result
  await expect(page.getByTestId("puzzle-status")).toContainText(/(White|Black) played .+ Your turn/);
  await expect(page.getByText(/From your game\./)).toBeVisible();
  const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
  // the card is the line from the stored bestLine: type the player's moves, the replies play themselves
  const card = await page.evaluate((id) => new Promise<{ fen: string; bestUci: string; bestLine?: string[] }>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["mistakes", "moves"]);
      const get = tx.objectStore("mistakes").get(id);
      get.onsuccess = () => {
        const m = get.result;
        const mv = tx.objectStore("moves").get([m.gameId, m.ply]);
        mv.onsuccess = () => { res({ fen: m.fen, bestUci: m.bestUci, bestLine: mv.result?.bestLine }); open.result.close(); };
        mv.onerror = () => rej(mv.error);
      };
      get.onerror = () => rej(get.error);
    };
  }), id);
  const line = mistakeLine(card.fen, card.bestUci, card.bestLine);
  for (let i = 0; i < line.length; i += 2) {
    await typeMove(page, line[i]);
    if (i + 2 < line.length) await expect(page.getByTestId("puzzle-status")).toContainText("Correct");
  }
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  // then the line and why the game move was wrong (T8)
  await expect(page.getByTestId("mistake-why")).toContainText("Engine line: ");
  await expect(page.getByTestId("mistake-why")).toContainText(/In the game: \S+, −\d+% win\./);
  // the review is written asynchronously: wait for its attempt row before leaving the page
  await expect.poll(() => page.evaluate(() => new Promise<number>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const count = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").count();
      count.onsuccess = () => { res(count.result); open.result.close(); };
    };
  }))).toBe(1);

  await page.goto("/puzzles");
  await expect(due).toContainText(`${n - 1} due`);

  // the same analysis stored the gap to the second-best move, which feeds critical moments
  const gaps = await page.evaluate(() => new Promise<number>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction("moves").objectStore("moves").getAll();
      all.onsuccess = () => { res(all.result.filter((m: { gap?: number }) => typeof m.gap === "number").length); open.result.close(); };
    };
  }));
  expect(gaps).toBeGreaterThan(20);
  await page.goto("/puzzles/critical");
  await expect(page.getByTestId("puzzle-status").or(page.getByText("No critical moments to drill right now."))).toBeVisible();
});

test("critical moment: solved, then the shared result with the engine line, the gap and the game move", async ({ page }) => {
  await page.goto("/puzzles/critical");
  await expect(page.getByText("No critical moments to drill right now.")).toBeVisible(); // the app has opened its database
  // Italian game, White's 9th move (ply 17): b4 was 20% ahead of the second-best move; h3 was played
  const fen = "r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP1N2/1P3PPP/RNBQR1K1 w - - 0 9";
  await page.evaluate((fen) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      tx.objectStore("games").put({ id: "c1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: 1, pgn: "", importedAt: 0, analysis: "done",
        critical: [{ id: "c1:17", gameId: "c1", ply: 17, fen, bestUci: "b2b4", gap: 20, found: false, date: 1 }] });
      tx.objectStore("moves").put({ gameId: "c1", ply: 17, fen, san: "h3", uci: "h2h3", score: { cp: 0 }, winBefore: 50, winAfter: 40, gap: 20,
        bestUci: "b2b4", bestLine: ["b4", "Ba7", "b5", "axb5", "axb5"], cls: "mistake" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), fen);
  await page.reload();
  const input = page.getByLabel("Your move");
  await input.fill("b4");
  await input.press("Enter");
  const result = page.getByTestId("critical-result");
  await expect(result).toBeVisible();
  await expect(result).toBeFocused();
  await expect(result.getByText("Found: b4 was the move.")).toBeVisible();
  await expect(result.getByTestId("critical-gap")).toHaveText("The second-best move would have cost 20% of your winning chances.");
  await expect(result.getByTestId("drill-line")).toHaveText(/^The engine's line: 9\. b4 Ba7 10\. b5 axb5 11\. axb5$/);
  await expect(result).toContainText(/In the game you played .?h3.? \(0\.0 for you\)\. It cost 10% of your winning chances\./);
  await expect(page.getByRole("button", { name: "Next puzzle" })).toHaveCount(1); // the result's own, not a second one
  await page.keyboard.press("ArrowRight");
  await expect(result.getByTestId("drill-line").locator('[aria-current="step"]')).toHaveText("9. b4");
  await page.keyboard.press("n");
  await expect(page.getByText("No critical moments to drill right now.")).toBeVisible(); // solved: not asked again
});

test("repertoire: built from your games, a hole asks for the engine move, and a drilled line leaves the due list", async ({ page }) => {
  // two games as White: 1. e4 e5 2. f3 both times, with 2. f3 losing 12% (a hole: 10% or more) and the engine preferring Nf3
  const rows = (gameId: string) => {
    const c = new Chess();
    return ["e4", "e5", "f3"].map((san, i) => {
      const fen = c.fen();
      const m = c.move(san);
      return { gameId, ply: i + 1, fen, san: m.san, uci: m.from + m.to, winBefore: 50, winAfter: i === 2 ? 38 : 50, bestUci: i === 2 ? "g1f3" : m.from + m.to, cls: "good" };
    });
  };
  await page.goto("/puzzles/repertoire");
  await expect(page.getByText(/No repertoire yet/)).toBeVisible(); // the app has opened its database
  await page.evaluate((moves) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      for (const id of ["r1", "r2"]) tx.objectStore("games").put({ id, source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: id === "r1" ? 1 : 2, pgn: "", importedAt: 0, analysis: "done" });
      for (const m of moves) tx.objectStore("moves").put(m);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), [...rows("r1"), ...rows("r2")]);
  await page.reload();
  await page.getByRole("tab", { name: "Lines" }).click(); // the lines have a tab of their own
  await expect(page.getByTestId("rep-line").first()).toContainText("Hole: the engine prefers Nf3");
  await expect(page.getByTestId("rep-line").nth(1)).toContainText("Sound");
  await expect(page.getByRole("main")).not.toContainText("{"); // no text left without its values
  await expect(page.getByTestId("rep-due")).toHaveText("Due: 2");
  await page.getByRole("tab", { name: "Drill" }).click();
  // the hole comes first: play the engine's move
  await expect(page.getByText(/You usually play f3 here/)).toBeVisible();
  await typeMove(page, "g1f3");
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  await page.getByRole("button", { name: /^Next (?!move)/ }).click();
  await expect(page.getByTestId("rep-due")).toHaveText("Due: 1");
});

test("repertoire: an imported PGN is drilled move by move, the reply played for you and the note shown; delete removes it", async ({ page }) => {
  await page.goto("/puzzles/repertoire");
  await expect(page.getByText(/No repertoire yet/)).toBeVisible();
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  // a move that can't be played is named, and nothing is saved
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. Ke3 *");
  await form.getByLabel("Name").fill("White: 1.d4");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(form.getByRole("alert")).toContainText("Could not play the move Ke3"); // not Next's route announcer
  // an invented White repertoire: 4 moves of yours in 2 lines
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 (1... Nf6 2. c4) 2. c4 {Space first} e6 3. Nc3 *");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(page.getByTestId("rep-book-status")).toHaveText("Imported “White: 1.d4”.");
  await expect(page.getByTestId("rep-book")).toContainText("4 moves to drill in 2 lines");
  await expect(page.getByTestId("rep-due")).toHaveText("Due: 4");
  await page.getByRole("tab", { name: "Drill" }).click(); // the import stays on the files tab
  // 1. d4 first, then 2. c4 after Black's 1... d5, played on the board for you
  await expect(page.getByText(/Play your prepared move \(White: 1\.d4\)/)).toBeVisible();
  await typeMove(page, "d2d4");
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  await page.getByRole("button", { name: /^Next (?!move)/ }).click();
  await expect(page.getByTestId("puzzle-status")).toContainText("Black played d5.");
  await typeMove(page, "c2c4");
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  await expect(page.getByTestId("rep-note")).toContainText("Space first");
  await page.getByRole("button", { name: /^Next (?!move)/ }).click();
  await expect(page.getByTestId("rep-due")).toHaveText("Due: 2");
  // U15: a repertoire drill, not a puzzle: its own prompt, no calculation options, and a miss shows the file's move at once
  const status = page.getByTestId("puzzle-status");
  // W21: shallowest first: 2. c4 after 1... Nf6 comes before 3. Nc3
  await expect(status).toContainText("Black played Nf6. Your repertoire move?");
  await expect(page.getByRole("button", { name: "Show solution" })).toBeVisible(); // a way past from the start (450)
  await expect(page.getByTestId("calc-toggle")).toHaveCount(0);
  // a sound move that is not the file's is no mistake: said so, nothing recorded, and you try again
  const attempts = () => page.evaluate(() => new Promise<number>((res) => { const o = indexedDB.open("blindspot"); o.onsuccess = () => { const q = o.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").count(); q.onsuccess = () => { res(q.result); o.result.close(); }; }; }));
  const before = await attempts();
  await typeMove(page, "g1f3");
  await expect(status).toHaveText("Nf3 is a good move too, but not the one in your line. Try again.", { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Next line" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show solution" })).toBeVisible();
  expect(await attempts()).toBe(before);
  await typeMove(page, "g2g4");
  await expect(status).toContainText("Not in your file (g4). Your move here is c4.", { timeout: 20_000 });
  await expect.poll(attempts).toBe(before + 1);
  await expect(page.getByRole("button", { name: "Show solution" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next line" })).toBeVisible();
  // line mode: the main line from move 1, Black's moves played for you, stopping at the first move not in the file
  await expect(page.getByTestId("rep-chapter")).toContainText("White: 1.d4");
  await page.getByRole("button", { name: "Play through a line" }).click();
  await expect(page.getByText("Line 1 of 2")).toBeVisible();
  await typeMove(page, "d2d4");
  await expect(status).toContainText("Black played d5.");
  await typeMove(page, "c2c4");
  await expect(status).toContainText("Black played e6.");
  await typeMove(page, "g2g4");
  await expect(status).toContainText("Not in your file (g4). Your move here is Nc3.", { timeout: 20_000 });
  await page.getByRole("button", { name: "Next line" }).click();
  await expect(page.getByText("Line 2 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Show solution" }).click();
  await expect(status).toContainText("The solution from the start");
  await expect(page.getByTestId("puzzle-solution")).toContainText("d4");
  await expect(page.getByRole("button", { name: "Next line" })).toBeVisible();
  await page.getByRole("button", { name: "Back to single moves" }).click();
  // delete asks first, then the repertoire and its lines are gone
  await page.getByRole("tab", { name: "Files" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete White: 1.d4" }).click();
  await expect(page.getByTestId("rep-book")).toHaveCount(0);
  await expect(page.getByTestId("rep-due")).toHaveCount(0);
  // the engine those moves started goes with the page
  expect(page.workers().length).toBeGreaterThan(0);
  await page.getByRole("link", { name: "Plan" }).first().click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect.poll(() => page.workers().length).toBe(0);
});

test("repertoire: the board, what is asked and the move box fit one screen; on a phone the question stands above the box", async ({ page }) => {
  await page.goto("/puzzles/repertoire");
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. c4 *");
  await form.getByLabel("Name").fill("Mine");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(page.getByTestId("rep-due")).toBeVisible();
  const bottom = async (sel: string) => { const b = await page.locator(sel).filter({ visible: true }).first().boundingBox(); return b!.y + b!.height; };
  for (const at of ["Drill", "Line", "Board", "Due"]) {
    if (at === "Line") await page.getByRole("button", { name: "Play through a line" }).click();
    else if (at === "Due") { await page.goto("/due"); await page.getByRole("button", { name: "Start" }).click(); }
    else await page.getByRole("tab", { name: at }).click();
    for (const height of [700, 650]) {
      await page.setViewportSize({ width: 1366, height });
      await expect(page.locator("cg-board").filter({ visible: true })).toBeVisible();
      await expect.poll(() => bottom("cg-board"), { message: `${at} board at ${height}` }).toBeLessThanOrEqual(height);
      await expect.poll(() => bottom("main input"), { message: `${at} move box at ${height}` }).toBeLessThanOrEqual(height);
    }
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByTestId("rep-ask")).toBeVisible();
  await expect.poll(() => bottom("[data-testid=rep-ask]")).toBeLessThan(await bottom("main input"));
});

test("repertoire: your games are checked against your file, and a position the opponent took out of it can be prepared", async ({ page }) => {
  // one invented game as White: 1. d4 e6 2. c4, against a file that answers only 1... d5
  const c = new Chess();
  const moves = ["d4", "e6", "c4"].map((san, i) => { const fen = c.fen(); const m = c.move(san); return { gameId: "g1", ply: i + 1, fen, san: m.san, uci: m.from + m.to, bestUci: m.from + m.to }; });
  await page.goto("/puzzles/repertoire");
  await expect(page.getByText(/No repertoire yet/)).toBeVisible();
  await page.evaluate((rows) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      tx.objectStore("games").put({ id: "g1", source: "pgn", white: "Me", black: "Opponent B", userColor: "white", result: "*", date: 1, pgn: "", importedAt: 0, analysis: "done" });
      for (const m of rows) tx.objectStore("moves").put(m);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), moves);
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. c4 *");
  await form.getByLabel("Name").fill("White: 1.d4");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await page.getByRole("tab", { name: "Lines" }).click(); // the games that left your file
  const dep = page.getByTestId("rep-dep");
  await expect(dep).toContainText("vs Opponent B");
  await expect(dep).toContainText("the opponent played 1...e6, not in your file.");
  await expect(dep.getByRole("link", { name: "1...e6" })).toHaveAttribute("href", "/games/g1?ply=2");
  await dep.getByRole("button", { name: "Prepare this position" }).click();
  // the choice: the move played in the game (here also the stored engine move), picked first
  const choose = page.getByTestId("rep-choose");
  await expect(choose.getByRole("radio", { name: /2\.c4 your move in the game/ })).toBeChecked();
  await choose.getByRole("button", { name: "Add to your file" }).click();
  await expect(page.getByTestId("rep-dep-status")).toHaveText("Added 2.c4 to your file, as your answer to 1...e6.");
  await page.getByRole("tab", { name: "Files" }).click();
  await expect(page.getByTestId("rep-book").filter({ hasText: "Prepared from your games" })).toContainText("1 move to drill");
  // the game now runs past the end of the file: nothing left to show
  await page.getByRole("tab", { name: "Lines" }).click();
  await expect(dep).toHaveCount(0);
});

test("calculation mode: the board stays on the start position until the line ends, and the choice is kept", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status");
  await expect(status).toContainText("Your turn");
  const toggle = page.getByTestId("calc-toggle");
  await toggle.check();
  await expect(page.getByLabel("Your move")).toBeFocused();
  const position = page.getByTestId("puzzle-position");
  const start = (await position.textContent())!;

  const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
  const moves = MIX.find((t) => t[0] === id)![2].split(" ");
  expect(moves.length).toBeGreaterThan(2); // a line, or the mid-line checks below never run
  for (let i = 1; i < moves.length; i += 2) {
    await typeMove(page, moves[i]);
    const last = i + 2 >= moves.length;
    await expect(status).toContainText(last ? "Solved." : "Correct.");
    if (!last) {
      await expect(position).toHaveText(start); // still the start, after your move and the reply
      await expect(page.getByTestId("calc-line")).toBeVisible();
      await expect(toggle).toBeDisabled(); // no switching mid-line
    }
  }
  await expect(position).not.toHaveText(start); // over: the real position
  await page.reload();
  await expect(page.getByTestId("calc-toggle")).toBeChecked();
});

test("candidates first: list 2–4 moves before the line, then see the list against the engine; the attempt keeps it", async ({ page }) => {
  test.setTimeout(120_000);
  await servePuzzles(page);
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status");
  await expect(status).toContainText("Your turn");
  await expect(page.getByTestId("cands-toggle")).toHaveCount(0); // only with calculation mode on
  await page.getByTestId("calc-toggle").check();
  await page.getByTestId("cands-toggle").check();
  const p = await current(page);
  const box = page.getByLabel("Candidate moves");
  await expect(box).toBeFocused();
  const start = page.getByRole("button", { name: "Start calculating" });
  await expect(start).toBeDisabled();
  const others = new Chess(p.start).moves().filter((s) => s !== p.sans[0]);
  for (const m of [p.sans[0], others[0], others[1]]) { await box.fill(m); await box.press("Enter"); }
  const say = page.getByTestId("cand-status");
  await expect(say).toContainText(`${others[1]} added (3 of 4).`);
  await box.fill(p.solution[0]); // the same move as UCI
  await box.press("Enter");
  await expect(say).toContainText("is already on the list");
  await box.fill("Zz9");
  await box.press("Enter");
  await expect(say).toContainText("Zz9");
  await box.fill("");
  await page.getByRole("button", { name: `Remove ${others[1]}` }).click();
  await expect(say).toContainText(`${others[1]} removed.`);
  await expect(box).toBeFocused();
  await expect(page.getByTestId("cand-list").getByRole("listitem")).toHaveCount(2);
  await expect(start).toBeEnabled();
  await box.press("Enter"); // an empty entry with enough listed starts the line
  await expect(page.getByLabel("Your move")).toBeVisible();
  await expect(page.getByTestId("cands-toggle")).toBeDisabled();
  for (let i = 0; i < p.solution.length; i += 2) await typeMove(page, p.solution[i]);
  await expect(status).toContainText("Solved.");
  await expect(page.getByTestId("cand-review")).toContainText(/best move, .+, was (not )?on your list|could not check your list/, { timeout: 60_000 });
  const last = () => page.evaluate(() => new Promise<{ cands?: number; bestListed?: boolean; missedKinds?: string[] } | undefined>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").getAll();
      all.onsuccess = () => { res(all.result.at(-1)); open.result.close(); };
    };
  }));
  await expect.poll(async () => (await last())?.cands).toBe(2);
  const a = (await last())!;
  if (a.bestListed !== undefined) expect(Array.isArray(a.missedKinds)).toBe(true);
  await page.reload();
  await expect(page.getByTestId("cands-toggle")).toBeChecked();
  await expect(page.getByLabel("Candidate moves")).toBeVisible(); // the next puzzle asks for a list again
});

// The puzzle on screen: its start position (after the setup move), its solution in UCI and SAN, and a wrong move maker.
async function current(page: Page) {
  const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
  const [, fen, line] = MIX.find((t) => t[0] === id)!;
  const [opening, ...solution] = line.split(" ");
  const c = new Chess(fen);
  c.move({ from: opening.slice(0, 2), to: opening.slice(2, 4), promotion: opening[4] });
  const start = c.fen();
  const sans = solution.map((u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
  // a legal move in `at` that is neither `uci` nor a mate (a different mate on the last move also solves)
  const wrong = (at: string, uci: string) => new Chess(at).moves({ verbose: true }).find((m) => m.from + m.to !== uci.slice(0, 4) && !m.san.includes("#"))!.lan;
  return { start, solution, sans, wrong };
}

// Plays your first move and its reply, then a wrong second move.
async function slipOnSecondMove(page: Page) {
  const status = page.getByTestId("puzzle-status");
  await expect(status).toContainText("Your turn");
  const p = await current(page);
  expect(p.solution.length).toBeGreaterThan(2);
  await typeMove(page, p.sans[0]);
  await expect(status).toContainText("Correct.");
  const c = new Chess(p.start);
  c.move(p.sans[0]);
  c.move(p.sans[1]);
  await typeMove(page, p.wrong(c.fen(), p.solution[2]));
  await expect(status).toContainText("Not the move.");
  return p;
}

test("take it back: after a wrong move, try again from that move; the first try stays the result", async ({ page }) => {
  await servePuzzles(page);
  await atClub(page);
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status");
  const { sans } = await slipOnSecondMove(page);
  const rating = page.getByTestId("puzzle-rating");
  await expect(rating).toContainText(/\(-\d+\)/);
  const rated = await rating.textContent();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible(); // the whole line, from its start
  await page.getByRole("button", { name: "Take it back" }).click();
  await expect(status).toContainText("Back before your move.");
  await expect(page.getByLabel("Your move")).toBeEnabled();
  await typeMove(page, sans[2]);
  await expect(status).toContainText("Solved.");
  await expect(rating).toHaveText(rated!);
});

test("coming back to the page after a miss gives a fresh puzzle, without the last one's result", async ({ page }) => {
  await servePuzzles(page);
  await atClub(page);
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status");
  await slipOnSecondMove(page);
  await expect(page.getByTestId("puzzle-rating")).toContainText(/\(-\d+\)/);
  await page.getByRole("navigation").getByRole("link", { name: "Games", exact: true }).first().click();
  await expect(page).toHaveURL(/\/games$/);
  await page.goBack();
  await expect(status).toContainText("Your turn");
  await expect(page.getByLabel("Your move")).toBeEditable();
  await expect(page.getByTestId("puzzle-rating")).not.toContainText(/\(-\d+\)/);
});

test("repertoire: Show solution before any try counts as a miss, and Next line goes on (450)", async ({ page }) => {
  await page.goto("/puzzles/repertoire");
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. c4 *");
  await form.getByLabel("Name").fill("White: 1.d4");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(page.getByTestId("rep-due")).toHaveText("Due: 2");
  await page.getByRole("tab", { name: "Drill" }).click();
  await page.getByRole("button", { name: "Show solution" }).click();
  await expect(page.getByTestId("puzzle-status")).toContainText("The solution from the start");
  await expect(page.getByTestId("puzzle-solution")).toContainText("d4");
  await expect.poll(() => page.evaluate(() => new Promise<boolean[]>((res) => { const o = indexedDB.open("blindspot"); o.onsuccess = () => { const q = o.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").getAll(); q.onsuccess = () => { res(q.result.map((a: { solved: boolean }) => a.solved)); o.result.close(); }; }; }))).toEqual([false]);
  await page.getByRole("button", { name: "Next line" }).click();
  await expect(page.getByRole("button", { name: "Show solution" })).toBeVisible();
});

test("show solution: the whole line from the start, stepped with the arrow keys, and Next is the only way on", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status");
  const { sans } = await slipOnSecondMove(page);
  await page.getByRole("button", { name: "Show solution" }).click();
  await expect(status).toContainText("The solution from the start");
  for (const name of ["Try again", "Take it back", "Show solution"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
  // it opens on the first move of the line, not empty and not after the moves you found
  await expect(page.getByTestId("puzzle-solution")).toContainText(sans[0]);
  await expect(status).toContainText(`Solution: `);
  await expect(status).toContainText(sans[0]);
  const shown = page.getByTestId("puzzle-solution");
  // the step buttons stay put while the status above the line changes length: a second click lands on the same one
  const fwd = page.getByRole("button", { name: "Next move" });
  const row = fwd.locator(".."); // the button itself sinks while pressed
  const at = (await row.boundingBox())!;
  await fwd.click();
  expect((await row.boundingBox())!.y).toBe(at.y);
  await page.getByRole("button", { name: "Previous move" }).click();
  await expect(shown).not.toContainText(` ${sans[1]}`);
  for (let i = 1; i < sans.length; i++) await page.keyboard.press("ArrowRight");
  await expect(shown).toContainText(sans.at(-1)!);
  await page.keyboard.press("ArrowLeft");
  await expect(shown).not.toContainText(` ${sans.at(-1)!}`);
  await expect(page.getByRole("button", { name: "Next puzzle" })).toBeVisible();
});

test("typed lines: a whole line plays at once; a wrong typed reply is named and play goes on from the real one", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/puzzles/rated");
  const status = page.getByTestId("puzzle-status");
  await expect(status).toContainText("Your turn");
  const { start, sans } = await current(page);
  const c = new Chess(start);
  c.move(sans[0]);
  const other = c.moves().find((m) => m !== sans[1])!;
  await typeMove(page, `${sans[0]} ${other} ${sans[2]}`);
  await expect(status).toHaveText(`After ${sans[0]} the reply is ${sans[1]}, not ${other}.`);
  await typeMove(page, sans.filter((_, i) => i >= 2 && i % 2 === 0).join(" "));
  await expect(status).toContainText("Solved.");

  await page.getByRole("button", { name: "Next puzzle" }).click();
  await expect(status).toContainText("Your turn");
  const next = await current(page);
  await typeMove(page, next.sans.join(" ")); // the replies typed too
  await expect(status).toContainText("Solved.");
});
