import { test, expect, type Locator, type Page } from "@playwright/test";

// Drags on the review board, white at the bottom; squares as [file, rank] from 0.
async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.locator("cg-board").scrollIntoViewIfNeeded(); // at 1280x720 the board can end below the fold
  const box = (await page.locator("cg-board").boundingBox())!;
  const at = ([f, r]: [number, number]) => ({ x: box.x + (f + 0.5) * (box.width / 8), y: box.y + (8 - r - 0.5) * (box.height / 8) });
  const a = at(from), b = at(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}
import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { importFixture, inHalf } from "./helpers";
import { TAG_LABEL } from "../lib/analysis/tags";

test("game review: navigation, flip, graph dots, best-move arrow", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  await page.goto(`/games/${encodeURIComponent("lichess:HqjDTU4A")}`);
  const moves = page.getByTestId("move");
  await expect(moves).toHaveCount(91);
  await expect(page.getByTestId("review")).toBeFocused();

  // it opens where the game was decided, on the position before the first moment, with a bare address; Home goes to the start
  await expect(page.getByTestId("moment-ask")).toBeVisible();
  await expect(page.getByTestId("review-moments").getByRole("button").first()).toHaveAttribute("aria-current", "true");
  await expect(page).not.toHaveURL(/ply=/);
  await page.keyboard.press("Home");
  await expect(page.getByTestId("move-announce")).toHaveText("Start position");
  await expect(page).toHaveURL(/\?ply=0$/);
  await page.keyboard.press("ArrowRight");
  const first = ((await moves.first().textContent()) ?? "").replace(/^\d+\.\s*/, "").split(/[\s?!,]/)[0];
  await expect(page.getByTestId("move-announce")).toContainText(`1. ${first}`);
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
  await expect(moves.nth(2)).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("move-announce")).toContainText(/^2\. /);

  // board matches the position after ply 3 (replayed from the SANs in the list)
  const sans = await moves.evaluateAll((els) => els.slice(0, 3).map((e) => (e.textContent ?? "").replace(/^\d+\.\s*/, "").split(/[\s?!,]/)[0]));
  const c = new Chess();
  sans.forEach((s) => c.move(s));
  const want = c.board().flat().filter(Boolean).map((p) => `${p!.color === "w" ? "white" : "black"} ${{ p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" }[p!.type]}`).sort();
  const got = (await page.locator("cg-board piece").evaluateAll((els) => els.map((e) => e.className.replace(/\b(anim|fading|dragging)\b/g, "").trim()))).sort();
  expect(got).toEqual(want);

  await page.keyboard.press("f");
  await expect(page.locator(".cg-wrap")).toHaveClass(/orientation-black/);
  await page.keyboard.press("f");

  const marked = moves.filter({ has: page.locator('[data-sign*="?"], [data-sign="missed"]') });
  const count = await marked.count();
  expect(count).toBeGreaterThan(0);
  await expect(page.getByTestId("graph-dot")).toHaveCount(count);

  // one sign, one kind: no two rows of the overview share a sign, and a count steps through all its moves (491)
  const rows = page.getByTestId("overview").locator("tr[data-kind]");
  const signs = await rows.locator("th [data-sign]").evaluateAll((els) => els.map((e) => e.getAttribute("data-sign")));
  expect(signs.length).toBe(await rows.count());
  expect(new Set(signs).size).toBe(signs.length);
  const steps = rows.filter({ has: page.locator('[data-sign*="?"], [data-sign="missed"]') }).getByRole("button");
  for (const b of await steps.all()) {
    const seen = new Set<number>(), n = Number(await b.textContent());
    for (let i = 0; i < n; i++) {
      await b.click();
      seen.add(await moves.evaluateAll((els) => els.findIndex((e) => e.hasAttribute("aria-current"))));
    }
    expect(seen.size).toBe(n);
  }

  // position before a mistake: arrow for the best move, legal and starting on a mover's piece
  const idx = (await moves.evaluateAll((els) => els.map((e) => !!e.querySelector('[data-sign="?"], [data-sign="??"]')))).findIndex((x, i) => x && i >= 1);
  await moves.nth(idx - 1).click(); // ply idx = position before ply idx+1
  const panel = page.getByTestId("mistake-panel");
  // one of the moments that decided the game keeps its better move back until asked
  const showBest = panel.getByRole("button", { name: "Show the better move" });
  if (await showBest.count()) {
    await expect(panel).not.toContainText("Best was");
    await expect(page.locator("svg.cg-shapes line")).toHaveCount(0);
    await showBest.click();
  }
  await expect(panel).toContainText(/Best was \S+?\./);
  const bestSan = ((await panel.textContent()) ?? "").match(/^.*Best was (\S+?)\./)![1]; // the last one: the move before may have had a better one too
  const all = await moves.evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/^\d+\.\s*/, "").split(/[\s?!,]/)[0]));
  const g = new Chess();
  all.slice(0, idx).forEach((m) => g.move(m));
  const bm = g.move(bestSan); // throws if illegal; from-square holds the side to move's piece
  const line = page.locator("svg.cg-shapes line").first();
  await expect(line).toBeAttached();
  const f = bm.from.charCodeAt(0) - 97, r = Number(bm.from[1]) - 1;
  expect(Number(await line.getAttribute("x1"))).toBeCloseTo(f - 3.5, 1);
  expect(Number(await line.getAttribute("y1"))).toBeCloseTo(3.5 - r, 1);

  // after the mistake itself: the panel names the better move, but no arrow: it can't be played there (T15)
  await page.keyboard.press("ArrowRight");
  await expect(panel).toContainText(/win\)\. Best was/);
  // (unless the reply is flagged too: then its own better move is drawn)
  if (!(await moves.nth(idx + 1).locator(':is([data-sign*="?"], [data-sign="missed"])').count())) await expect(page.locator("svg.cg-shapes line")).toHaveCount(0);

  // phones: the note sits under the board's steps, before the graph and the engine (T15)
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 375, height: 812 });
  const y = async (l: Locator) => (await l.boundingBox())!.y;
  const noteY = await y(panel);
  expect(noteY).toBeGreaterThan(await y(page.getByTestId("review-steps")));
  expect(noteY).toBeLessThan(await y(page.getByTestId("graph-dot").first()));
  expect(noteY).toBeLessThan(await y(page.getByTestId("engine-panel")));
  // and the DOM (Tab, screen readers) follows the same order: steps, note, graph, engine
  const order = await page.evaluate(() => ["review-steps", "mistake-panel", "graph-dot", "engine-panel"]
    .map((id) => document.querySelector(`[data-testid="${id}"]`)!)
    .every((el, i, all) => i === 0 || !!(all[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)));
  expect(order).toBe(true);
  await page.setViewportSize(size);
  // wide screens: the note beside the board, at the top of the second column, the graph under the board
  const board = (await page.locator("cg-board").boundingBox())!;
  const note = (await panel.boundingBox())!;
  expect(note.x).toBeGreaterThan(board.x + board.width);
  expect(note.y).toBeLessThan(board.y + board.height);
  expect(await y(page.getByTestId("graph-dot").first())).toBeGreaterThan(board.y + board.height);

  // a moment's panel opens the position before the move; its better move comes on a press in the note, drawn, never in the panels
  const row = page.getByTestId("review-moments").getByRole("button").filter({ hasText: "28. Nd2" });
  await page.reload();
  await expect(page.getByTestId("review")).toBeFocused();
  await page.keyboard.press("Home");
  await row.click();
  await expect(moves.nth(53)).toHaveAttribute("aria-current", "true");
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("moment-ask")).toContainText("You played Nd2 here.");
  // 439: the move just played keeps its colour, sign and name while the note asks about the next one
  await expect(page.getByRole("main").locator("[data-move-kind] [data-sign]")).toBeVisible();
  await expect(page.getByTestId("played")).toContainText("27... ");
  await expect(page.locator("svg.cg-shapes line")).toHaveCount(0);
  await expect(page.getByTestId("review-endings")).toHaveCount(0);
  await expect(page.getByTestId("review-moments")).not.toContainText("Kd2");
  // on a small laptop the board with its steps, the moments and the note that asks are on the first screen,
  // and so are the drawing and the better move once it is shown
  await page.setViewportSize({ width: 1366, height: 700 });
  const inView = async (...ls: Locator[]) => {
    for (const l of ls) {
      const b = (await l.boundingBox())!;
      expect(b.y + b.height).toBeLessThanOrEqual(700);
    }
  };
  await inView(page.getByTestId("review-steps"), page.getByTestId("review-moments"), panel);
  await panel.getByRole("button", { name: "Show the better move" }).click();
  await expect(moves.nth(53)).toHaveAttribute("aria-current", "true");
  await expect(page.locator("svg.cg-shapes line").first()).toBeAttached();
  await expect(page.getByTestId("review-endings")).toContainText("28. Kd2");
  await expect(panel).toContainText(/28\. Nd2 .*Best was /);
  await inView(page.getByTestId("review-steps"), page.getByTestId("review-endings"), panel.locator("p").filter({ hasText: "Best was" }).first());
  await page.setViewportSize(size);

  // [ and ] jump between the user's flagged moves
  await page.keyboard.press("Home");
  await page.keyboard.press("]");
  const mine = page.locator('[data-testid="move"][aria-current="true"]');
  await expect(mine.locator(':is([data-sign*="?"], [data-sign="missed"])')).toBeVisible();
  const firstMine = await mine.textContent();
  await page.getByRole("button", { name: "Next move" }).click();
  await page.getByRole("button", { name: "Previous mistake" }).click();
  await expect(page.locator('[data-testid="move"][aria-current="true"]')).toHaveText(firstMine!);

  await page.keyboard.press("Home");
  await expect(moves.first()).not.toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowRight");
  await expect(moves.first()).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(moves.first()).not.toHaveAttribute("aria-current", "true");
  await page.keyboard.press("f");
  await page.keyboard.press("f");
  await expect(page.locator(".cg-wrap")).toHaveClass(/orientation-white/);

  await page.keyboard.press("End");
  await expect(moves.nth(90)).toHaveAttribute("aria-current", "true");
});

test("review shows tags and explanations for the user's mistake", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  await page.goto(`/games/${encodeURIComponent("lichess:HqjDTU4A")}`);
  const moves = page.getByTestId("move");
  await expect(moves).toHaveCount(91);
  await moves.nth(54).click(); // ply 55: white's 28. Nd2
  const tags = page.getByTestId("mistake-tags");
  await expect(tags).toBeVisible();
  await expect(tags).toContainText(new RegExp([...Object.values(TAG_LABEL), "Other mistake: no common pattern"].join("|").replace(/[()]/g, "")));
  await expect(page.getByTestId("move-announce")).toContainText("28. Nd2");

  // the engine's best line, read out in words, once the better move is asked for
  await page.getByTestId("mistake-panel").getByRole("button", { name: "Show the better move" }).click();
  const toggle = page.getByRole("button", { name: "Read the line in words" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const words = page.getByTestId("line-words");
  await expect(words).toContainText(", then ");
  await expect(words).toHaveText(/^(King|Queen|Rook|Bishop|Knight|Pawn|Castles|[a-h][1-8])/);
  await toggle.click();
  await expect(words).toHaveCount(0);

  // deep links: ?ply selects a move, out-of-range values clamp, and arrows keep the URL in step
  const url = `/games/${encodeURIComponent("lichess:HqjDTU4A")}`;
  const current = page.locator('[data-testid="move"][aria-current="true"]');
  await page.goto(`${url}?ply=5`);
  await expect(moves.nth(4)).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("review")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(moves.nth(5)).toHaveAttribute("aria-current", "true");
  await expect(page).toHaveURL(/\?ply=6$/);
  await page.goto(`${url}?ply=999`);
  await expect(moves.nth(90)).toHaveAttribute("aria-current", "true");
  await page.goto(`${url}?ply=-3`);
  await expect(page.getByTestId("move-announce")).toHaveText("Start position");
  await expect(current).toHaveCount(0);
  await page.goto(`${url}?ply=x`);
  await expect(page.getByTestId("move-announce")).toHaveText("Start position");

  // the live engine: three numbered lines that follow the shown position, an arrow, and l to switch it off.
  // The Lichess cloud is mocked: first as having nothing, so the local engine runs.
  let cloud = false;
  await page.route("**/api/cloud-eval**", (r) => cloud
    ? r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ depth: 50, knodes: 1, pvs: [{ moves: "c2c4 e7e6", cp: 20 }, { moves: "g1f3 g7g6", cp: 25 }, { moves: "c1g5 f6e4", cp: 30 }] }) })
    : r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "{}" }));
  await page.getByRole("button", { name: "Turn on engine" }).click();
  const lines = page.getByTestId("engine-lines").locator("li");
  await expect(lines).toHaveCount(3, { timeout: 30_000 });
  await expect(lines.first()).toHaveText(/^[+−]?\d+\.\d|^0\.0/);
  await expect(lines.first()).toContainText("1. ");
  await expect(page.getByTestId("engine-depth")).toHaveText(/^Depth \d+ of 22$/);
  await page.getByRole("button", { name: "Search deeper" }).click();
  await expect(page.getByTestId("engine-depth")).toHaveText(/^Depth \d+ of 27$/);
  await expect(page.locator("svg.cg-shapes line")).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(lines.first()).toContainText("1... ", { timeout: 30_000 });
  // settings: fewer lines, then a position the cloud knows
  await page.getByRole("button", { name: "Engine settings" }).click();
  await page.getByLabel("Lines").selectOption("2");
  await expect(lines).toHaveCount(2, { timeout: 30_000 });
  cloud = true;
  await page.getByTestId("review").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("engine-depth")).toHaveText("Lichess cloud, depth 50");
  await expect(lines.first()).toContainText("2. c4 e6");
  await page.getByLabel("Lines").selectOption("3");
  await page.getByTestId("review").focus();
  await page.keyboard.press("l");
  await expect(page.getByTestId("engine-lines")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Turn on engine" })).toBeVisible();

  // your own lines, shown as a tree in the move list: a move that isn't the game's starts one, more moves extend
  // it, a different move inside it branches in brackets, Esc leaves; lines are saved, and can be deleted
  await page.goto(`${url}?ply=0`);
  const vars = page.getByTestId("var-move");
  // a line shows only once it is saved, so a reload right after can't lose it: here a busy transaction holds the save back
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const store = open.result.transaction("lines", "readwrite").objectStore("lines");
      let held = true;
      Object.assign(window, { release: () => { held = false; } });
      const spin = () => { if (held) store.count().onsuccess = spin; else open.result.close(); };
      spin();
      res();
    };
  }));
  await drag(page, [4, 1], [4, 3]); // e4, where the game went 1. d4
  await page.waitForTimeout(500);
  await expect(vars).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect(vars).toHaveText(["1. e4"]);
  await drag(page, [4, 6], [4, 4]);
  await expect(vars).toHaveText(["1. e4", "e5"]);
  await expect(page.locator("cg-board piece")).toHaveCount(32);
  await page.getByTestId("review").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('[data-testid="var-move"][aria-current="true"]')).toHaveText("1. e4");
  await drag(page, [2, 6], [2, 4]); // 1... c5 instead of e5
  await expect(vars).toHaveText(["1. e4", "e5", "1... c5"]);
  await expect(page.getByTestId("variations")).toHaveText(/^1\. e4\s*e5\s*\(\s*1\.\.\. c5\s*\)$/); // the branch sits in brackets after e5
  await page.getByTestId("review").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-testid="var-move"][aria-current="true"]')).toHaveCount(0);
  await page.reload();
  await expect(vars).toHaveText(["1. e4", "e5", "1... c5"]);
  await vars.filter({ hasText: "1... c5" }).click();
  await page.getByRole("button", { name: "Delete this line" }).click();
  await expect(vars).toHaveText(["1. e4", "e5"]);
  // the game's own move steps the game instead
  await page.goto(`${url}?ply=0`);
  await drag(page, [3, 1], [3, 3]);
  await expect(page.getByTestId("move-announce")).toContainText("1. d4");
  await expect(page.locator('[data-testid="var-move"][aria-current="true"]')).toHaveCount(0);

  // the opening book's note on the position, from Wikibooks (mocked)
  await page.route("**/en.wikibooks.org/**", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ query: { pages: { "1": { title: "Chess Opening Theory/1. d4", extract: "== 1. d4 ==\nThe queen's pawn opening claims the centre." } } } }) }));
  await page.reload();
  await expect(page.getByTestId("book-note")).toContainText("The queen's pawn opening claims the centre.");

  // every move gets a grade and, when it cost something, the engine's preference
  await expect(page.getByTestId("grade")).toHaveText(/^(Brilliant move|Great move|Best move|Excellent move|Good move|Inaccuracy)/);
  // 437: the board's squares take the colour of the move's kind, with its sign on them
  const board = page.getByRole("main").locator("[data-move-kind]");
  await expect(board.locator("[data-sign]")).toBeVisible();
  // the overview counts every kind (brilliant and great even at nought); a number shows its moves one after another
  const kinds = page.getByRole("main").getByTestId("overview");
  await expect(kinds.locator('[data-kind="brilliant"], [data-kind="great"]')).toHaveCount(2);
  const number = kinds.getByRole("button").filter({ hasText: /^([2-9]|\d\d)$/ }).first(), now = page.locator('[data-testid="move"][aria-current="true"]');
  await number.click();
  const first = (await now.textContent())!;
  await expect(board.locator("[data-sign]")).toBeVisible();
  await number.click();
  await expect(now).not.toHaveText(first);
  // 441: the links under the board walk the kind just pressed, until another move is chosen
  const steps = page.getByTestId("review-steps"), second = (await now.textContent())!;
  await expect(steps.getByRole("button", { name: "Next mistake" })).toHaveCount(0);
  await steps.getByRole("button", { name: /^Previous (?!move)/ }).click();
  await expect(now).toHaveText(first);
  await steps.getByRole("button", { name: /^Next (?!move)/ }).click();
  await expect(now).toHaveText(second);
  await page.getByRole("button", { name: "Next move" }).click();
  await expect(steps.getByRole("button", { name: "Next mistake" })).toBeVisible();

  // "Use online sources" switched off: not even the first look at the page asks for the note
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("settings", "readwrite");
      tx.objectStore("settings").put({ key: "engine", value: { cloud: false } });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  const asked: string[] = [];
  page.on("request", (r) => { if (r.url().includes("wikibooks.org")) asked.push(r.url()); });
  await page.reload();
  await expect(page.getByTestId("grade")).toHaveText(/^(Brilliant move|Great move|Best move|Excellent move|Good move|Inaccuracy)/);
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
  await expect(page.getByTestId("book-note")).toHaveCount(0);
});

test("profile chart marks when training started", async ({ page }) => {
  await page.goto("/profile/patterns");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // the title shows while the page loads: wait for the app to create its database before seeding it
  await page.waitForLoadState("networkidle");
  // one analysed game, 24 games with a fork chance (past the chart's 20) and a training start after them
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "opportunities", "settings"], "readwrite");
      tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: 0, pgn: "", importedAt: 0, analysis: "done" });
      // the chart's games come from opportunities: 12 fork chances in each of two weeks, 6 then 3 missed
      for (const [week, missed] of [[new Date(2026, 9, 6).getTime(), 6], [new Date(2026, 9, 13).getTime(), 3]])
        for (let i = 0; i < 12; i++)
          tx.objectStore("opportunities").put({ gameId: `w${week}-${i}`, ply: 1, date: week, phase: "middlegame", bad: i < missed,
            available: ["missed_fork"], missed: i < missed ? ["missed_fork"] : [] });
      tx.objectStore("settings").put({ key: "trainingStarts", value: { missed_fork: new Date(2026, 9, 14).getTime() } });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  await page.getByRole("combobox", { name: "Pattern" }).selectOption({ label: TAG_LABEL.missed_fork });
  await expect(page.getByRole("img", { name: new RegExp(`^Error rate for ${TAG_LABEL.missed_fork} over each 20 games in a row`) }))
    .toHaveAccessibleDescription(/^Training started on /);
});

test("from the review: play it out, next game", async ({ page }) => {
  await page.goto("/games");
  // the app creates its database on load; seeding before that would make an empty one
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const start = new Chess();
  const fens = [start.fen()];
  for (const san of ["e4", "e5", "Nf3"]) { start.move(san); fens.push(start.fen()); }
  await page.evaluate((fens) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      const game = { source: "pgn", white: "me", black: "you", userColor: "white", result: "*", pgn: "", importedAt: 0, analysis: "done" };
      tx.objectStore("games").put({ ...game, id: "new", date: 2000 });
      tx.objectStore("games").put({ ...game, id: "old", date: 1000, black: "older" });
      ["e4", "e5", "Nf3"].forEach((san, i) => {
        const uci = ["e2e4", "e7e5", "g1f3"][i];
        for (const gameId of ["new", "old"])
          tx.objectStore("moves").put({ gameId, ply: i + 1, fen: fens[i], san, uci, winBefore: 90, winAfter: 90, score: { cp: 400 }, ...(gameId === "old" && i === 2 && { winAfter: 80, cls: "inaccuracy" }) });
      });
      tx.objectStore("mistakes").put({ id: "new:3", gameId: "new", ply: 3, fen: fens[2], playedUci: "g1f3", tags: ["conversion"], winDrop: 30, phase: "opening", cls: "mistake" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), fens);

  await page.goto("/games/new?ply=3");
  const actions = page.getByTestId("review-actions");
  // the last ply: the next game is the older one, and n opens it
  await expect(actions.getByRole("link", { name: "Next game" })).toHaveAttribute("href", "/games/old");
  await actions.getByRole("link", { name: "Play it out from here" }).click();
  await expect(page).toHaveURL(/\/puzzles\/playout\?id=new%3A3$/);
  await expect(page.getByText(/Convert: keep at least/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Resign" })).toBeVisible();

  await page.goto("/games/new?ply=3");
  await expect(actions.getByRole("link", { name: "Next game" })).toBeVisible();
  await page.getByTestId("review").focus();
  await page.keyboard.press("n");
  await expect(page).toHaveURL(/\/games\/old$/);
  await expect(page.getByRole("heading", { name: /older/ })).toBeVisible();
  // a game with no moments starts at move 0 and offers its biggest mistake
  await page.reload(); // the review left behind stays in the document, hidden
  await expect(page.getByTestId("move-announce")).toHaveText("Start position");
  await expect(page.getByTestId("review-moments")).toHaveCount(0);
  await page.getByRole("button", { name: "Go to the biggest mistake" }).click();
  await expect(page.getByTestId("move-announce")).toContainText("2. Nf3");
});

test("unknown game id shows not found", async ({ page }) => {
  await page.goto("/games/nope");
  await expect(page.getByRole("heading", { level: 1, name: "Game not found." })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Back to games" })).toHaveAttribute("href", "/games");
});

test("export PGN downloads an annotated game that chess.js loads", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  await page.goto(`/games/${encodeURIComponent("lichess:HqjDTU4A")}`);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export PGN" }).click()]);
  expect(dl.suggestedFilename()).toBe("takeback-HqjDTU4A.pgn");
  const c = new Chess();
  c.loadPgn(readFileSync((await dl.path())!, "utf8"));
  expect(c.history()).toHaveLength(91);

  await page.goto("/games");
  const [all] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export all analysed" }).click()]);
  expect(all.suggestedFilename()).toBe("takeback-games.pgn");
  expect(readFileSync((await all.path())!, "utf8").match(/^\[Event /gm)).toHaveLength(2);
});

test("the review adapts to the level: evals for strong, plain words and /learn links for new", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  const level = async (name: string) => {
    await page.goto("/settings");
    await page.getByRole("group", { name: "Your level" }).getByRole("radio", { name }).check();
    await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  };
  const url = `/games/${encodeURIComponent("lichess:HqjDTU4A")}?ply=55`; // white's 28. Nd2, a blunder
  const panel = page.getByTestId("mistake-panel");

  await level("Strong player");
  await page.goto(url);
  await expect(page.getByTestId("move-eval").first()).toHaveText(/^([+−]\d+\.\d|0\.0|#−?\d+)$/);
  await expect(page.getByTestId("eval-change")).toHaveText(/^Eval \S+ → \S+\.$/);
  await expect(panel).not.toContainText("Line:");
  await panel.getByRole("button", { name: "Show the better move" }).click();
  await expect(panel).toContainText("Line:");
  await expect(page.getByRole("button", { name: "Read the line in words" })).toHaveCount(0);
  await expect(page.getByTestId("tag-tip")).toHaveCount(0);
  await expect(page.getByTestId("explain")).toHaveCount(0);
  // the fixture's scores come from Lichess, so no depth is shown; a verdict our engine scored says how deep it looked
  await expect(page.getByTestId("verdict-depth")).toHaveCount(0);
  // the switch re-tags both games, then gives them the deep pass alone, which rewrites their moves: wait for it first
  await expect.poll(() => page.evaluate(() => new Promise<string[]>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const all = open.result.transaction("games").objectStore("games").getAll();
      all.onsuccess = () => res(all.result.map((g: { errorsFrom?: string; recheck?: boolean }) => `${g.errorsFrom} ${!!g.recheck}`));
      all.onerror = () => rej(all.error);
    };
  })), { timeout: 30_000 }).toEqual(["inaccuracy false", "inaccuracy false"]);
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const store = open.result.transaction("moves", "readwrite").objectStore("moves");
      const get = store.get(["lichess:HqjDTU4A", 55]);
      get.onsuccess = () => { const put = store.put({ ...get.result, depth: 20 }); put.onsuccess = () => res(); put.onerror = () => rej(put.error); };
      get.onerror = () => rej(get.error);
    };
  }));
  await page.reload();
  await expect(page.getByTestId("verdict-depth")).toHaveText(", depth 20");
  await expect(panel).toContainText(/\(−\d+% win\), depth 20\./);

  await level("New to chess");
  await page.goto(url);
  await expect(page.getByTestId("explain")).toBeVisible();
  await panel.getByRole("button", { name: "Show the better move" }).click();
  await expect(page.getByTestId("line-words")).toContainText(", then ");
  await expect(panel).not.toContainText("Line:");
  await expect(page.getByTestId("move-eval")).toHaveCount(0);
  // The fixture's mistakes match no pattern, so give 28. Nd2 a tag.
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const store = open.result.transaction("mistakes", "readwrite").objectStore("mistakes");
      const get = store.get("lichess:HqjDTU4A:55");
      get.onsuccess = () => { const put = store.put({ ...get.result, tags: ["hung_piece"] }); put.onsuccess = () => res(); put.onerror = () => rej(put.error); };
      get.onerror = () => rej(get.error);
    };
  }));
  await page.reload();
  const tag = page.getByTestId("mistake-tags").getByRole("link", { name: "Hung piece", exact: true });
  // the mistake goes straight to the drill that trains its pattern
  await expect(page.getByTestId("mistake-tags").getByRole("link", { name: /^Practise it ?: Hung piece$/ })).toHaveAttribute("href", "/puzzles/threat?for=hung_piece");
  const href = (await tag.getAttribute("href"))!;
  expect(href).toMatch(/^\/learn#\w+$/);
  await tag.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.locator(`[id="${href.split("#")[1]}"] dt`)).toBeVisible();

  // puzzles opened for a pattern say so above the board and start with your own position of it
  await page.goto("/puzzles/theme?theme=hangingPiece&for=hung_piece");
  await expect(page.getByTestId("puzzle-for")).toHaveText("For: Hung piece. Look for what your opponent can take.");
  await expect(page.locator("[data-puzzle-id]")).toHaveAttribute("data-puzzle-id", "lichess:HqjDTU4A:55");
  await page.goto("/puzzles/theme?theme=hangingPiece&for=nope");
  await expect(page.locator("[data-puzzle-id]")).not.toHaveAttribute("data-puzzle-id", "lichess:HqjDTU4A:55");
  await expect(page.getByTestId("puzzle-for")).toHaveCount(0);
});

// Seeds the training ledger: one done game imported `importedDays` ago, opportunities from `opps` ([daysAgo, available,
// missed, in the measurement half]), and the plan targeting `trained` from the import on (only patterns trained on
// purpose get a row).
async function seedMastery(page: Page, importedDays: number, opps: [number, string[], string[], boolean][], trained: string[]) {
  const rows = opps.map(([ago, available, missed, m], i) => [inHalf(`g${i}`, m), ago, available, missed] as const);
  await page.evaluate(([importedDays, opps, trained]) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "opportunities", "settings"], "readwrite");
      const day = 864e5, now = Date.now();
      tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: 0, pgn: "", importedAt: now - importedDays * day, analysis: "done" });
      tx.objectStore("settings").put({ key: "trainingStarts", value: Object.fromEntries(trained.map((t) => [t, now - importedDays * day])) });
      opps.forEach(([gameId, ago, available, missed]) => tx.objectStore("opportunities").put({ gameId, ply: 1, date: now - ago * day, phase: "middlegame", bad: missed.length > 0, available, missed }));
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), [importedDays, rows, trained] as const);
}

test("training ledger: a pattern the games since training stopped missing is fixed, a leak is not", async ({ page }) => {
  await page.goto("/profile/patterns");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // the title shows while the page loads: wait for the app to create its database before seeding it
  await page.waitForLoadState("networkidle");
  // imported 40 days ago: 40 games before it missing half the forks, every other one in the measurement half (the
  // baseline: its 20 games, 10 missed, 50%), then 30 from 30 days ago missing 3, every other one in each half too; hung
  // pieces missed in 12 of those 30. Only the new games are judged, so the fork is proven and the hung piece has no baseline.
  // The plan targeted both; the pin, missed now and then, was never trained, so it gets no row.
  const opps: [number, string[], string[], boolean][] = [];
  for (let i = 0; i < 40; i++) opps.push([80 - i, ["missed_fork"], i % 4 < 2 ? ["missed_fork"] : [], i % 2 === 1]);
  for (let j = 0; j < 30; j++) opps.push([30 - j, ["missed_fork", "hung_piece", "missed_pin"], [...(j < 3 ? ["missed_fork"] : []), ...(j < 12 ? ["hung_piece"] : []), ...(j % 5 ? [] : ["missed_pin"])], j % 2 === 1]);
  await seedMastery(page, 40, opps, ["missed_fork", "hung_piece"]);
  await page.reload();
  const ledger = page.getByTestId("ledger");
  await expect(page.getByTestId("leaks").getByRole("heading", { name: "Your blind spots" })).toBeVisible();
  await expect(page.getByTestId("ledger-count")).toHaveText("Fixed: 1 of 2");
  // each row says its verdict in words; its figures are one click away, with every game
  const fixed = ledger.locator('li[data-judgement="fixed"]'), nobase = ledger.locator('li[data-judgement="nobase"]');
  await expect(fixed).toContainText(TAG_LABEL.missed_fork);
  await expect(fixed.getByText(/^Fixed: went wrong in 3 of 30 games since you trained it, 10 of 20 before\.$/)).toBeVisible();
  await fixed.getByRole("button", { name: /^Show every game/, expanded: false }).click();
  await expect(fixed.getByTestId("ledger-verdict")).toHaveText("Fixed");
  await expect(fixed).toContainText("50% (36% – 64%)"); // before, with its range too
  await expect(fixed).toContainText(/missed in 23 of 70 games: 33% \(/i); // per game, with its range
  await expect(fixed.getByTestId("leak-per")).toHaveText("3.0 times per 10 games"); // what it is ranked by
  await expect(nobase).toContainText(TAG_LABEL.hung_piece);
  await expect(nobase.getByText("In training, with too few games from before to compare with.")).toBeVisible();
  await nobase.getByRole("button", { name: /^Show every game/ }).click();
  await expect(nobase.getByTestId("ledger-verdict")).toHaveText("No earlier baseline");
  // W11: no baseline says what would make one: about twice the 20 games short (only the measurement half counts)
  await expect(nobase.getByTestId("ledger-nobase")).toContainText("Needs about 40 more games with this pattern from before");
  await expect(nobase.getByTestId("ledger-nobase").getByRole("link", { name: "import your older games" })).toHaveAttribute("href", "/import");
  // W10: no puzzles yet, which the foot says; the top leak by times per 10 games in the latest 30 games of the selection
  // half (the fork, missed in 9 of them) leads the rows, each with its drill
  await expect(page.getByTestId("ledger-empty")).toContainText("Start with the top one");
  const names = ledger.locator("li[data-judgement]").getByRole("heading", { level: 3 });
  await expect(names).toHaveText([TAG_LABEL.missed_fork, TAG_LABEL.hung_piece]);
  await expect(fixed.getByRole("link", { name: `Train ${TAG_LABEL.missed_fork}` })).toHaveAttribute("href", /\/puzzles\/theme\?theme=fork&for=missed_fork$/);
  await expect(nobase.getByRole("link", { name: `Train ${TAG_LABEL.hung_piece}` })).toHaveAttribute("href", /\/puzzles\/threat\?for=hung_piece$/);

  // the profile's first page: the same mistakes in plain words, the most frequent first, one open at a time
  await page.goto("/profile");
  const list = page.getByTestId("short-list"), fork = list.locator('details[data-tag="missed_fork"]'), hung = list.locator('details[data-tag="hung_piece"]');
  await expect(page.getByRole("heading", { level: 1 })).toContainText("leave a piece to be taken");
  expect(await list.locator("details").evaluateAll((d) => d.map((x) => [x.getAttribute("data-tag"), (x as HTMLDetailsElement).open]))).toEqual([["hung_piece", true], ["missed_fork", false], ["missed_pin", false]]);
  await expect(hung.getByRole("link", { name: "Train safe pieces" })).toHaveAttribute("href", /\/puzzles\/threat\?for=hung_piece$/);
  await fork.locator("summary").click();
  await expect(hung).not.toHaveAttribute("open");
  await expect(fork.getByRole("link", { name: "Train forks" })).toBeVisible();
  await expect(fork).toContainText("10 of 20 before"); // its verdict, in words
  await fork.getByRole("button", { name: "See games" }).click();
  await expect(fork.getByRole("link", { name: /: (went wrong|handled)$/ }).first()).toBeVisible();
  await expect(fork.getByRole("button", { name: "Hide games" })).toBeVisible();
});

test("training ledger: a trained pattern that is no leak any more still shows its verdict, not behind the fold", async ({ page }) => {
  await page.goto("/profile/patterns");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  // forks missed only in the measurement half (10 of its 20 old games) and never since: fixed, and nothing the selection half ranks
  const opps: [number, string[], string[], boolean][] = [];
  for (let i = 0; i < 40; i++) opps.push([80 - i, ["missed_fork"], i % 4 === 1 ? ["missed_fork"] : [], i % 2 === 1]);
  for (let j = 0; j < 30; j++) opps.push([30 - j, ["missed_fork", "hung_piece"], j < 12 ? ["hung_piece"] : [], j % 2 === 1]);
  await seedMastery(page, 40, opps, ["missed_fork"]);
  await page.reload();
  const ledger = page.getByTestId("ledger");
  await expect(ledger.getByRole("heading", { level: 3 }).first()).toHaveText(TAG_LABEL.hung_piece);
  await expect(ledger.locator('li[data-judgement="fixed"]').getByText(/^Fixed: went wrong in 0 of 30 games/)).toBeVisible();
  await expect(page.getByTestId("ledger-count")).toBeVisible();
});

test("a pattern trained but never met in a game is no blind spot: no rank, no 0 of 0", async ({ page }) => {
  await page.goto("/profile/patterns");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await seedMastery(page, 1, [[1, ["allowed_tactic"], ["allowed_tactic"], false]], ["missed_skewer"]);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 game analysed; no pattern has come up in 10 games yet.");
  const leaks = page.getByTestId("leaks");
  await expect(leaks.getByRole("link", { name: "Import your games" })).toHaveAttribute("href", /\/import$/);
  await expect(leaks.getByText("What you train", { exact: true })).toBeVisible();
  const skewer = leaks.locator("li[data-judgement]", { hasText: TAG_LABEL.missed_skewer });
  await expect(skewer).toContainText("It has not come up in your games yet.");
  await expect(leaks).not.toContainText("0 of 0");
  // what was allowed was not missed, and its drill is only near it
  const allowed = leaks.getByRole("listitem").filter({ hasText: TAG_LABEL.allowed_tactic });
  await expect(allowed).toContainText("games with it");
  await expect(allowed).toContainText("Closest drill: Defensive move");
});

test("training ledger: right after the first import nothing is fixed; rows say how far the check has got", async ({ page }) => {
  await page.goto("/profile/patterns");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // the title shows while the page loads: wait for the app to create its database before seeding it
  await page.waitForLoadState("networkidle");
  // imported 10 days ago: 40 older games, all in the measurement half, with a falling fork miss rate (the old rule
  // called this proven), the first week after the import, which counts for nothing, then 4 games from the last 3 days
  const opps: [number, string[], string[], boolean][] = [];
  for (let i = 0; i < 40; i++) opps.push([60 - i, ["missed_fork"], i < 20 && i % 2 === 0 ? ["missed_fork"] : [], true]);
  for (let i = 0; i < 5; i++) opps.push([9 - i, ["missed_fork"], [], i % 2 === 1]);
  for (let i = 0; i < 4; i++) opps.push([2 - i / 2, ["missed_fork"], [], i % 2 === 1]);
  await seedMastery(page, 10, opps, ["missed_fork"]);
  await page.reload();
  const ledger = page.getByTestId("ledger");
  await expect(page.getByTestId("ledger-count")).toHaveText("Fixed: 0 of 1");
  // 17% missed before (5 of the last 30: older games don't count), none of the 4 new games: too few to call it better yet
  const row = ledger.locator('li[data-judgement="measuring"]');
  await expect(row).toContainText(TAG_LABEL.missed_fork);
  await expect(row.getByText("In training. New games with this situation so far: 4 of the 20 it takes to judge it.")).toBeVisible();
  await row.getByRole("button", { name: /^Show every game/ }).click();
  await expect(row.getByTestId("ledger-verdict")).toHaveText("Measuring (4 of 20)");
  await expect(row.getByTestId("ledger-chances")).toHaveText("4 of 20");
  // 16 to go at your pace: the fork came up in 44 or 45 games over the last 8 weeks, about 5.5 a week
  await expect(row.getByTestId("ledger-togo")).toHaveText("About 16 more games, about 3 weeks at your pace.");
  await expect(row).toContainText("0% (0% – 29%)"); // the since rate with its 80% range
  // only the trained pattern has a verdict, and it is not "fixed"
  await expect(ledger.locator("li[data-judgement]")).toHaveCount(1);
});
