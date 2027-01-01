import { test, expect, type Page, type Route } from "@playwright/test";
import { Chess } from "chess.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { importFixture, LICHESS_GAMES } from "./helpers";
import { TAGS_VERSION } from "../lib/analysis/tags";

// Later tasks append their routes. /games and /profile here show their empty states.
const ROUTES: string[] = ["/", "/otto", "/more", "/openings/find", "/import", "/games", "/wall", "/profile", "/puzzles", "/memory", "/play", "/blindfold", "/blindfold/lines", "/blindfold/play?level=5", "/puzzles/streak", "/puzzles/storm", "/puzzles/race", "/masters", "/masters/guess", "/masters/lessons/opera", "/plan", "/due", "/offline", "/nope", "/settings", "/about", "/learn", "/es/play", "/es/blindfold", "/es/blindfold/1", "/es", "/es/import", "/es/games", "/es/profile", "/es/plan", "/es/due", "/es/puzzles", "/es/puzzles/streak", "/es/puzzles/storm", "/es/puzzles/race", "/es/memory", "/es/offline", "/es/masters", "/es/masters/guess", "/es/nope", "/es/settings", "/es/about", "/es/learn", "/report", "/prep", "/puzzles/judge", "/puzzles/repertoire", "/puzzles/critical", "/puzzles/playout", "/puzzles/cycle", "/es/report", "/es/prep", "/es/puzzles/judge", "/profile/patterns", "/profile/thinking", "/profile/openings", "/es/profile/thinking", "/homework", "/homework/nope", "/shared/nope", "/es/shared/nope", "/puzzles/homework", "/guide", "/es/guide", "/openings", "/openings/italian", "/openings/basics", "/openings/play"];

// Axe (light/dark is set by the caller), keyboard focus on the first three tab stops, and no page scroll at 360px.
async function check(page: Page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForLoadState("networkidle");

  // axe marks text over a background image as "needs review" and skips it, so the decorative 1px
  // notebook grid is removed while analysing; text is then checked against --paper.
  await page.addStyleTag({ content: "body { background-image: none !important; }" });
  // Chessground's board and its coordinate labels are drawn by the library, not focusable, and sit on
  // the square colours; their contrast is reviewed by eye (see globals.css).
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .exclude("cg-board")
    .exclude("coords")
    .analyze();
  expect(results.violations).toEqual([]);

  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Tab");
    const outline = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return "none";
      const cs = getComputedStyle(el);
      return parseFloat(cs.outlineWidth) > 0 && cs.outlineColor !== "rgba(0, 0, 0, 0)" ? cs.outlineStyle : "none";
    });
    expect(outline).not.toBe("none");
  }

  await page.setViewportSize({ width: 360, height: 800 });
  // chessground re-sizes the board on a later frame, which can take longer than a fixed wait under load.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
}

for (const route of ROUTES) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`a11y ${route} (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(route);
      await check(page);
    });
  }
}

// Routes that need analysed games: reached the way e2e/review.spec.ts does.
for (const colorScheme of ["light", "dark"] as const) {
  test(`a11y /games, review, /profile, /plan and home with games (${colorScheme})`, async ({ page }) => {
    test.setTimeout(420_000);
    await page.emulateMedia({ colorScheme });
    await importFixture(page);
    await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
    for (const route of ["/games", "/wall", `/games/${encodeURIComponent("lichess:HqjDTU4A")}`, "/profile", "/profile/patterns", "/profile/thinking", "/profile/openings", "/plan", "/plan/run", "/"]) {
      await page.goto(route);
      await expect(page.locator("main, [data-testid=review]").first()).toBeVisible();
      if (route.startsWith("/games/")) {
        await expect(page.getByTestId("move")).toHaveCount(91);
        await page.getByTestId("move").nth(54).click(); // show a mistake panel with tags
        await page.getByTestId("review").focus();
      }
      if (route === "/profile/patterns") await expect(page.getByTestId("ledger")).toBeVisible();
      // the title and section strip show while a profile page loads; its sections only once it has
      if (route.startsWith("/profile")) await expect(page.getByRole("main").getByRole("heading", { level: 2 }).first()).toBeVisible();
      if (route === "/plan") await expect(page.getByTestId("plan-week")).toBeVisible();
      if (route === "/plan/run") await expect(page.getByTestId("run-step")).toBeVisible();
      if (route === "/") await expect(page.locator("#session-h")).toBeVisible();
      await check(page);
    }
  });
}

// A rated puzzle (served from the "mix" fixture shard, as e2e/puzzles.spec.ts does), before and after solving.
const PUZZLES = path.join(__dirname, "fixtures", "puzzles");
const MIX = JSON.parse(readFileSync(path.join(PUZZLES, "mix/1500.json"), "utf8")) as [string, string, string][];
for (const colorScheme of ["light", "dark"] as const) {
  test(`a11y /puzzles/rated, in progress and solved (${colorScheme})`, async ({ page }) => {
    const serve = (route: Route) =>
      route.fulfill({ path: path.join(PUZZLES, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
    await page.route("**/puzzles/**/*.json", serve);
    await page.route("**/puzzles/index.json", serve);
    await page.emulateMedia({ colorScheme });
    await page.goto("/puzzles/rated");
    const status = page.getByTestId("puzzle-status");
    await expect(status).toContainText("Your turn");
    await check(page);

    await page.goto("/puzzles/rated");
    await expect(status).toContainText("Your turn");
    const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
    const moves = MIX.find((t) => t[0] === id)![2].split(" ");
    for (let i = 1; i < moves.length; i += 2) {
      const input = page.getByLabel("Your move");
      await input.fill(moves[i]);
      await input.press("Enter");
    }
    await expect(status).toContainText("Solved.");
    await expect(page.getByTestId("puzzle-why")).toBeVisible();
    await check(page);
  });
}

// Blindfold stage 1: the lesson, a question, a missed answer, and the result of a round (every answer a guess).
for (const colorScheme of ["light", "dark"] as const) {
  test(`a11y /blindfold/board round (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/blindfold/board");
    await expect(async () => { // a click can come before the served page listens
      await page.getByRole("button", { name: "Start practice" }).click({ timeout: 2000 });
      await expect(page.getByTestId("drill")).toBeVisible({ timeout: 2000 });
    }).toPass();
    for (let i = 1; i <= 10; i++) {
      await expect(page.getByText(`Question ${i} of 10.`)).toBeVisible();
      if (i === 1) await check(page);
      await page.getByTestId("drill").getByRole("button").first().click();
      await expect(page.getByTestId("drill-feedback")).toBeVisible();
      if (i === 1) await check(page);
      await page.getByRole("button", { name: i === 10 ? "Finish" : "Next question" }).click();
    }
    await expect(page.getByTestId("blindfold-result")).toBeVisible();
    await page.evaluate(() => scrollTo(0, 0)); // left scrolled, the header's link is half under the bar and axe calls it small
    await check(page);
  });
}

// Blindfold stage 9 in play: the board without pieces, the reply, the move box; then the bare frame.
for (const colorScheme of ["light", "dark"] as const) {
  test(`a11y /blindfold/play in a game (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/blindfold/play?level=5");
    await expect(async () => { // a click can come before the served page listens
      await page.getByRole("button", { name: "Start practice" }).click({ timeout: 2000 });
      await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible({ timeout: 2000 });
    }).toPass();
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.getByLabel("Your move").fill("e4");
    await page.getByLabel("Your move").press("Enter");
    await expect(page.getByTestId("blindfold-reply")).toContainText("Sprout: ");
    await check(page);
    await page.getByRole("radio", { name: "Hidden" }).check();
    await check(page);
  });
}

// A race in progress (clock, track, fast board), served from the fixture shards.
for (const colorScheme of ["light", "dark"] as const) {
  test(`a11y /puzzles/race in progress (${colorScheme})`, async ({ page }) => {
    const serve = (route: Route) =>
      route.fulfill({ path: path.join(PUZZLES, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
    await page.route("**/puzzles/**/*.json", serve);
    await page.route("**/puzzles/index.json", serve);
    await page.emulateMedia({ colorScheme });
    await page.goto("/puzzles/race");
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
    await check(page);
  });
}

// The theme chosen in /settings overrides the device: dark over a light device, light over a dark one.
for (const [theme, colorScheme] of [["dark", "light"], ["light", "dark"]] as const) {
  test(`a11y /settings with data-theme=${theme} on a ${colorScheme} device`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/settings");
    // chosen, not only written to this device's mirror: the stored setting, read a moment later, wins over that
    await page.locator(`input[name="theme"][value="${theme}"]`).check();
    await page.evaluate(() => scrollTo(0, 0)); // nothing half under the bar
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await check(page);
  });
}

// Newer pages with data, seeded the way e2e/layout-new.spec.ts, e2e/clock.spec.ts and e2e/review.spec.ts do.
async function seed(page: Page) {
  await page.goto("/games");
  // the app creates its database on load; seeding before that would make an empty one
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const c = new Chess();
  const fens = [c.fen()];
  for (const san of ["e4", "e5", "f3"]) { c.move(san); fens.push(c.fen()); }
  await page.evaluate(({ fens, tagsVersion }) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes", "opportunities", "puzzleAttempts"], "readwrite");
      const day = 864e5, now = Date.now();
      // imported 23 days ago: the opportunities below from before it are the baseline, those from 16 days ago on the new games
      const game = { source: "pgn", white: "me", black: "you", userColor: "white", pgn: "", importedAt: now - 23 * day, analysis: "done", tagsVersion }; // current tags, so nothing is re-tagged
      tx.objectStore("games").put({ ...game, id: "new", result: "1-0", speed: "blitz", date: now - day, accuracy: { white: 80, black: 50, v: 2 } });
      tx.objectStore("games").put({ ...game, id: "old", result: "0-1", speed: "rapid", date: now - 9 * day, accuracy: { white: 70, black: 50, v: 2 } });
      ["e4", "e5", "f3"].forEach((san, i) => {
        const uci = ["e2e4", "e7e5", "f2f3"][i];
        for (const gameId of ["new", "old"])
          tx.objectStore("moves").put({ gameId, ply: i + 1, fen: fens[i], san, uci, winBefore: 50, winAfter: i === 2 ? 30 : 50,
            bestUci: i === 2 ? "g1f3" : uci, gap: i === 2 ? 20 : 0, score: { cp: 0 }, cls: i === 2 ? "mistake" : "good" });
      });
      tx.objectStore("mistakes").put({ id: "new:3", gameId: "new", ply: 3, fen: fens[2], playedUci: "f2f3", tags: ["conversion"], winDrop: 20, phase: "opening", cls: "mistake" });
      // a timed game for the clock split: 20 critical moves at 5 s (4 blunders), 20 routine ones at 20 s
      tx.objectStore("games").put({ ...game, id: "c1", result: "*", timeControl: "600+2", date: 0 });
      let clock = 600_000;
      for (let k = 0; k < 40; k++) {
        const critical = k < 20;
        clock -= (critical ? 5_000 : 20_000) - 2_000;
        const base = { gameId: "c1", san: "e4", uci: "e2e4", bestUci: "a1a2", winBefore: 50, winAfter: 50 };
        tx.objectStore("moves").put({ ...base, ply: 2 * k + 1, fen: "8/8/8/8/8/8/8/K6k w - - 0 1", clockMs: clock, cls: critical && k < 4 ? "blunder" : "good", gap: critical ? 30 : 2 });
        tx.objectStore("moves").put({ ...base, ply: 2 * k + 2, fen: "8/8/8/8/8/8/8/K6k b - - 0 1", clockMs: 300_000, cls: "good" });
      }
      // 40 older games missing half the forks, then 30 recent ones missing 3: one proven pattern, open ones, a season to start
      for (let i = 0; i < 70; i++) {
        const recent = i >= 40, j = i - 40;
        const fork = recent ? j < 3 : i % 2 === 0, hung = recent && j < 12, pin = i % 5 === 0;
        tx.objectStore("opportunities").put({ gameId: `g${i}`, ply: 1, date: now - (70 - i) * day / 2, phase: "middlegame", bad: fork || hung || pin,
          available: ["missed_fork", "missed_pin", ...(recent ? ["hung_piece"] : [])],
          missed: [...(fork ? ["missed_fork"] : []), ...(hung ? ["hung_piece"] : []), ...(pin ? ["missed_pin"] : [])] });
      }
      const attempt = (at: number, solved: boolean, ratingBefore: number, ratingAfter: number) =>
        tx.objectStore("puzzleAttempts").add({ puzzleId: `p${at}`, mode: "rated", solved, timeMs: 1000, at, ratingBefore, ratingAfter });
      attempt(now - 9 * day, true, 1500, 1510);
      attempt(now - 2 * day, true, 1510, 1530);
      attempt(now - day, false, 1530, 1525);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), { fens, tagsVersion: TAGS_VERSION });
}

const SEEDED: [path: string, ready: (page: Page) => Promise<void>][] = [
  ["/report", async (p) => { await expect(p.getByRole("row", { name: /^Games analysed/ })).toBeVisible(); }],
  ["/puzzles/repertoire", async (p) => { await expect(p.getByTestId("rep-due")).toBeVisible(); }],
  ["/puzzles/critical", async (p) => { await expect(p.getByTestId("puzzle-status")).toBeVisible(); }],
  ["/puzzles/playout", async (p) => { await expect(p.getByRole("link", { name: "Open the game" }).first()).toBeVisible(); }],
  ["/puzzles/playout?id=new%3A3", async (p) => { await expect(p.getByRole("button", { name: "Resign" })).toBeVisible(); }],
  ["/due", async (p) => { await expect(p.getByTestId("due-count")).toBeVisible(); }],
  ["/profile", async (p) => { await expect(p.getByTestId("short-list")).toBeVisible(); }],
  ["/profile/thinking", async (p) => { await expect(p.getByTestId("clock-split")).toBeVisible(); }],
  ["/games?color=white&speed=blitz", async (p) => { await expect(p.getByTestId("games-shown")).toBeVisible(); }],
  ["/games/new?ply=3", async (p) => { await expect(p.getByTestId("review-actions").getByRole("link").first()).toBeVisible(); }],
];

for (const colorScheme of ["light", "dark"] as const) {
  test(`a11y newer pages with data (${colorScheme})`, async ({ page }) => {
    test.setTimeout(240_000);
    const none = { status: 404, headers: { "access-control-allow-origin": "*" }, body: "{}" };
    await page.route("**/lichess.org/api/**", (route) => route.fulfill(none));
    await page.route("**/en.wikibooks.org/**", (route) => route.fulfill({ ...none, status: 200, contentType: "application/json", body: '{"query":{"pages":{"-1":{"missing":""}}}}' }));
    await page.emulateMedia({ colorScheme });
    await seed(page);
    for (const [route, ready] of SEEDED) {
      await test.step(route, async () => {
        await page.goto(route);
        await ready(page);
        await check(page);
      });
    }

    await test.step("/puzzles/judge, before and after answering", async () => {
      await page.goto("/puzzles/judge");
      await expect(page.getByText("How do you stand here?")).toBeVisible();
      await check(page);
      await page.goto("/puzzles/judge");
      await expect(page.getByText("How do you stand here?")).toBeVisible();
      await page.waitForLoadState("networkidle"); // the 1–5 keys only work once the page has hydrated
      await page.keyboard.press("2");
      await expect(page.getByTestId("judge-reveal")).toBeVisible();
      await expect(page.getByTestId("judge-score")).toBeVisible();
      await check(page);
    });

    await test.step("/report with a running season", async () => {
      await page.goto("/report");
      const season = page.getByRole("region", { name: "Training season" });
      await season.getByRole("button", { name: "Start the season" }).click();
      await expect(season.getByTestId("season-games")).toHaveText("0 of 20 games");
      await check(page);
    });

    await test.step("/plan with its settings", async () => {
      await page.goto("/plan");
      await page.getByTestId("plan-more").locator("summary").click(); // the event list is checked too
      await check(page);
    });

    await test.step("/settings after changing the stat speeds", async () => {
      await page.goto("/settings");
      await page.waitForLoadState("networkidle");
      const speeds = page.getByRole("region", { name: "Count in stats" });
      await speeds.getByRole("checkbox").first().click();
      await expect(speeds.getByRole("status")).not.toBeEmpty();
      await check(page);
    });
  });
}

// Opponent prep with a built sheet, from the stubbed Lichess proxy as e2e/prep.spec.ts does.
// each fixture game four times under new ids: a prep line needs at least 4 games
const GAMES = readFileSync(path.join(__dirname, "fixtures", "lichess-games.ndjson"), "utf8").trim().split("\n")
  .flatMap((l) => [0, 1, 2, 3].map((k) => { const g = JSON.parse(l); g.id = `${g.id}${k}`; return JSON.stringify(g); })).join("\n") + "\n";
async function openPrep(page: Page) {
  await page.route(LICHESS_GAMES, (route) => route.fulfill({ status: 200, contentType: "application/x-ndjson", body: GAMES }));
  await page.goto("/prep");
  await expect(page.getByRole("heading", { level: 1, name: "Opponent prep" })).toBeVisible();
  await page.waitForLoadState("networkidle");
}
for (const colorScheme of ["light", "dark"] as const) {
  test(`a11y /prep with a built sheet (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openPrep(page);
    await page.getByLabel("Opponent's username").fill("DrNykterstein");
    await page.getByRole("button", { name: "Build the sheet" }).click();
    await expect(page.getByTestId("prep-branch").first()).toBeVisible();
    await check(page);
  });
}

// Keyboard only: Tab from the top reaches every visible control in <main>, and each stop shows a focus outline.
async function tabsReachEveryControl(page: Page) {
  const stops = await page.evaluate(() => {
    let n = 0;
    const radios = new Set<string>();
    for (const el of document.querySelectorAll<HTMLElement>("main :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1']))")) {
      // tabIndex -1: the other options of a roving-tabindex group (Segmented), reached with the arrow keys
      if ((el as HTMLButtonElement).disabled || el.tabIndex < 0 || !el.checkVisibility()) continue;
      if (el instanceof HTMLInputElement && el.type === "radio") {
        // a radio group is one tab stop, on its checked radio
        if (radios.has(el.name)) continue;
        radios.add(el.name);
        const group = [...document.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${el.name}"]`)];
        (group.find((r) => r.checked) ?? group[0]).dataset.kb = "want";
      } else el.dataset.kb = "want";
      n++;
    }
    (document.activeElement as HTMLElement | null)?.blur();
    return n + document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]").length;
  });
  const bad = new Set<string>();
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(`(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      el.dataset.kb = "done";
      return parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== "none" && cs.outlineColor !== "rgba(0, 0, 0, 0)"
        ? null : el.tagName.toLowerCase() + ' "' + (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30) + '"';
    })()`);
    if (r) bad.add(r as string);
  }
  expect([...bad], "every focused control shows an outline").toEqual([]);
  expect(await page.locator('[data-kb="want"]').evaluateAll((els) => els.map((el) => `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}"`)),
    "Tab reaches every control in main").toEqual([]);
}

async function tabTo(page: Page, target: ReturnType<Page["getByRole"]>) {
  for (let i = 0; i < 60 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
}

test("keyboard only: /puzzles/judge before and after answering", async ({ page }) => {
  await page.goto("/puzzles/judge");
  await expect(page.getByRole("heading", { level: 1, name: "Judge the position" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      tx.objectStore("games").put({ id: "j1", source: "pgn", white: "me", black: "you", userColor: "white", result: "1-0", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
      for (const ply of [12, 14])
        tx.objectStore("moves").put({ gameId: "j1", ply, fen: "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", san: "d3", uci: "d2d3", winBefore: 85, bestUci: "e1g1" });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  await expect(page.getByText("How do you stand here?")).toBeVisible();
  await tabsReachEveryControl(page);

  // answer with Tab and Enter alone: focus lands on the verdict, then Next brings focus back to the answers
  await page.reload();
  const answers = page.getByRole("group", { name: "How do you stand here?" }).getByRole("button");
  await expect(answers.first()).toBeVisible();
  await tabTo(page, answers.nth(1));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("judge-reveal")).toBeFocused();
  await tabsReachEveryControl(page);
  await page.getByTestId("judge-reveal").focus();
  await tabTo(page, page.getByRole("button", { name: "Next position" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "How do you stand here?" })).toBeFocused(); // not on an answer: a held Enter must not give one
});

test("keyboard only: /prep form and the built sheet", async ({ page }) => {
  await openPrep(page);
  await tabsReachEveryControl(page);
  // the colour choice is one tab stop; the arrow keys pick within it
  await tabTo(page, page.getByRole("radio", { name: "White" }));
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Black" })).toBeFocused();
  await expect(page.getByRole("radio", { name: "Black" })).toHaveAttribute("aria-checked", "true");
  await tabTo(page, page.getByLabel("Opponent's username"));
  await page.keyboard.type("DrNykterstein");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("prep-branch").first()).toBeVisible();
  await tabsReachEveryControl(page);
});
