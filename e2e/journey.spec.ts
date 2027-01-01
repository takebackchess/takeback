import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";
import { importFixture, LICHESS_GAMES } from "./helpers";

// One user's whole journey with real (fixture) games, collecting page and console errors on the way.
const PUZZLES = path.join(__dirname, "fixtures", "puzzles");
type Tuple = [string, string, string, number, string, string];
const MIX = JSON.parse(readFileSync(path.join(PUZZLES, "mix/1500.json"), "utf8")) as Tuple[];
const FIXTURE = readFileSync(path.join(__dirname, "fixtures", "lichess-games.ndjson"), "utf8");
const GAME = `/games/${encodeURIComponent("lichess:HqjDTU4A")}`;

// The proxies and online sources are stubbed: 404s from them are expected answers, not errors.
// the explorer answers 401 with no Lichess token: the panel says so
const STUBBED = /cloud-eval|wikibooks|\/api\/lichess\/|\/api\/sync|\/api\/auth|\/api\/explorer/;
function watch(page: Page, errors: string[]) {
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (/^Failed to load resource/.test(m.text()) && STUBBED.test(m.location().url)) return;
    errors.push(`console: ${m.text()} @ ${m.location().url}`);
  });
}

async function servePuzzles(page: Page | BrowserContext) {
  const serve = (route: import("@playwright/test").Route) =>
    route.fulfill({ path: path.join(PUZZLES, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
  await page.route("**/puzzles/**/*.json", serve);
  await page.route("**/puzzles/index.json", serve);
}

async function typeMove(page: Page, move: string) {
  const input = page.getByLabel("Your move");
  await input.fill(move);
  await input.press("Enter");
}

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

const idb = <T,>(page: Page, store: string, op: "getAll" | "count" = "getAll") => page.evaluate(([store, op]) => new Promise<T>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const req = open.result.transaction(store).objectStore(store)[op as "getAll"]();
    req.onsuccess = () => { res(req.result as T); open.result.close(); };
    req.onerror = () => rej(req.error);
  };
}), [store, op] as const);

test.use({ actionTimeout: 20_000 }); // a stuck click fails its step, not the whole 15-minute journey

test("journey: import, review, profile, plan, every drill, report, prep, settings, backup, reload", async ({ page, browser }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  watch(page, errors);
  await servePuzzles(page);

  await test.step("import and analyse", async () => {
    await importFixture(page);
    await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  });

  await test.step("overview: the season sheet, fetch with the stubbed proxy, due counts", async () => {
    await page.goto("/overview");
    // the title is the week in one fact; the margin holds the one next thing to do
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(No session yet this week\.|This week: \d+ sessions?, )/);
    await expect(page.getByTestId("overview-next").getByRole("link", { name: "Today's session" })).toHaveAttribute("href", "/");
    await expect(page.getByRole("region", { name: "Recent games" }).getByRole("link", { name: / vs / })).toHaveCount(2);
    // the import remembered the username, so the button fetches; the stubbed proxy answers the same two games
    const fetch = page.getByRole("main").getByRole("button", { name: /fetch/i });
    await fetch.click();
    await expect(page.getByTestId("fetch-status")).toHaveText(/No new games|no new games/i, { timeout: 30_000 });
    await expect(fetch).toBeEnabled();
    // the analysed mistakes are due before /puzzles was ever opened, and the queue holds them all
    await page.goto("/puzzles");
    const cards = Number((await page.getByTestId("mistakes-due").textContent())!.match(/\d+/)![0]);
    expect(cards).toBeGreaterThan(0);
    await page.goto("/due");
    const total = Number((await page.getByTestId("due-count").textContent())!.match(/\d+/)![0]);
    expect(total).toBeGreaterThanOrEqual(cards);
    await page.goto("/");
  });

  await test.step("games list: filters and the URL", async () => {
    await page.goto("/games");
    const rows = page.locator("tbody tr:has(td)");
    await expect(rows).toHaveCount(2);
    await page.getByLabel("Colour").selectOption("white");
    await expect(page).toHaveURL(/[?&]color=white/);
    const white = await rows.count();
    await page.reload();
    await expect(page.getByLabel("Colour")).toHaveValue("white");
    await expect(rows).toHaveCount(white);
    await page.getByLabel("Colour").selectOption("");
    await expect(rows).toHaveCount(2);
    await expect(page).not.toHaveURL(/color=/);
  });

  await test.step("review: keys, engine, a line, play out, next game", async () => {
    await page.goto(GAME);
    const moves = page.getByTestId("move");
    await expect(moves).toHaveCount(91);
    await expect(page.getByTestId("review")).toBeFocused();
    await page.keyboard.press("Home"); // it opens on its first moment
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(moves.nth(1)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("End");
    await expect(moves.nth(90)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Home");
    await page.keyboard.press("]");
    await expect(page.locator('[data-testid="move"][aria-current="true"] :is([data-sign*="?"], [data-sign="missed"])')).toBeVisible();
    await page.keyboard.press("f");
    await expect(page.locator(".cg-wrap")).toHaveClass(/orientation-black/);
    await page.keyboard.press("f");

    await page.getByRole("button", { name: "Turn on engine" }).click();
    await expect(page.getByTestId("engine-lines").locator("li")).toHaveCount(3, { timeout: 30_000 });
    await page.getByTestId("review").focus();
    await page.keyboard.press("l");
    await expect(page.getByTestId("engine-lines")).toHaveCount(0);

    // a line of your own, kept over a reload
    await page.goto(`${GAME}?ply=0`);
    await drag(page, [4, 1], [4, 3]);
    await expect(page.getByTestId("var-move")).toHaveText(["1. e4"]);
    await page.reload();
    await expect(page.getByTestId("var-move")).toHaveText(["1. e4"]);

    const actions = page.getByTestId("review-actions");
    // the fixture's slips match no technique pattern: call the 28. Nd2 blunder a conversion slip, as Play it out needs one
    await page.evaluate(() => new Promise<void>((res, rej) => {
      const open = indexedDB.open("blindspot");
      open.onsuccess = () => {
        const store = open.result.transaction("mistakes", "readwrite").objectStore("mistakes");
        const get = store.get("lichess:HqjDTU4A:55");
        get.onsuccess = () => { const put = store.put({ ...get.result, tags: ["conversion"] }); put.onsuccess = () => { open.result.close(); res(); }; put.onerror = () => rej(put.error); };
        get.onerror = () => rej(get.error);
      };
    }));
    // a position the Play it out list offers opens from its game's review too
    await page.goto("/puzzles/playout");
    const listed = page.getByRole("main").getByRole("link", { name: "Open the game" }).first();
    await expect(listed).toBeVisible();
    await page.goto((await listed.getAttribute("href"))!);
    const playout = actions.getByRole("link", { name: "Play it out from here" });
    await playout.click();
    await expect(page).toHaveURL(/\/puzzles\/playout\?id=/);
    await expect(page.getByRole("button", { name: "Resign" })).toBeVisible();

    // Next game shows on the last move; the newest game has an older one after it
    const newest = (await idb<{ id: string; date: number }[]>(page, "games")).sort((a, b) => b.date - a.date);
    await page.goto(`/games/${encodeURIComponent(newest[0].id)}?ply=999`);
    const next = actions.getByRole("link", { name: "Next game" });
    await expect(next).toHaveAttribute("href", `/games/${encodeURIComponent(newest[1].id)}`);
    await next.click();
    await expect(page).toHaveURL(new RegExp(`/games/${encodeURIComponent(newest[1].id)}$`));
    await expect(page.getByTestId("move").first()).toBeVisible();
  });

  await test.step("profile: every page through the section strip, details toggles", async () => {
    await page.goto("/profile");
    await expect(page.getByTestId("short-list")).toBeVisible();
    await page.goto("/report");
    // the season lives on the report; two analysed games are too few for one (e2e/plan.spec.ts starts one on seeded data)
    const season = page.getByRole("region", { name: "Training season" });
    await expect(season).toContainText("more games before a season can start");
    await expect(season.getByRole("button", { name: "Start the season" })).toHaveCount(0);
    await page.goto("/profile/patterns");
    await expect(page.getByTestId("leaks").getByRole("heading", { name: "Your blind spots", level: 2 })).toBeVisible();
    await expect(page.getByTestId("ledger")).toBeVisible();
    const strip = page.getByRole("navigation", { name: "Profile sections" });
    await expect(strip.getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/profile");
    for (const [name, path] of [["Patterns", "/profile/patterns"], ["Thinking", "/profile/thinking"], ["Openings", "/profile/openings"]]) {
      await strip.getByRole("link", { name }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(strip.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
      // visible ones only: the page left behind stays in the tree, hidden, after a client navigation
      for (const s of await page.locator("details > summary").filter({ visible: true }).all()) {
        // some start open (a table with only thin rows): open the closed ones
        if ((await s.locator("xpath=..").getAttribute("open")) === null) await s.click();
        await expect(s.locator("xpath=..")).toHaveAttribute("open", "");
      }
    }
    await expect(page.getByTestId("openings").locator("tbody tr:has(td)")).toHaveCount(2);
  });

  await test.step("plan: the session only, the season is on the report", async () => {
    await page.goto("/plan");
    await expect(page.getByTestId("plan-week")).toBeVisible();
    await expect(page.getByRole("region", { name: "Training season" })).toHaveCount(0);
    await page.getByTestId("plan-more").locator("summary").click();
    await expect(page.getByRole("main").getByRole("link", { name: "Training season and progress" })).toHaveAttribute("href", "/report#season-h");
    for (const a of await page.locator('[data-testid^="plan-"] a').all())
      expect(await a.getAttribute("href")).toMatch(/^\/[a-z]/);
  });

  await test.step("puzzles hub", async () => {
    await page.goto("/puzzles");
    await expect(page.getByTestId("mistakes-due")).toContainText(/\d+ due/);
    await expect(page.getByTestId("last-streak")).toHaveText("");
  });

  await test.step("drill: mistakes", async () => {
    await page.goto("/puzzles/mistakes");
    await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
    const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
    const best = (await idb<{ id: string; bestUci: string }[]>(page, "mistakes")).find((m) => m.id === id)!.bestUci;
    await typeMove(page, best);
    // the card is the engine line (up to five plies): its first move solves or goes on
    await expect(page.getByTestId("puzzle-status")).toContainText(/Solved\.|Correct\./);
  });

  await test.step("drill: critical", async () => {
    await page.goto("/puzzles/critical");
    // the home page counted two critical moments: the drill has them
    await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
    await expect(page.getByText(/In the game you (missed|found)|You found the best move/)).toBeVisible();
  });

  await test.step("drill: judge", async () => {
    await page.goto("/puzzles/judge");
    await expect(page.getByText("How do you stand here?")).toBeVisible();
    await page.waitForLoadState("networkidle"); // the answer keys listen only once the page has hydrated
    await page.keyboard.press("3");
    await expect(page.getByTestId("judge-reveal")).toContainText(/Engine: /);
    await page.keyboard.press("n");
    await expect(page.getByText("How do you stand here?").or(page.getByText(/No more positions/))).toBeVisible();
  });

  await test.step("drill: repertoire", async () => {
    await page.goto("/puzzles/repertoire");
    await expect(page.getByTestId("rep-due").or(page.getByText(/No repertoire yet/))).toBeVisible();
    if (await page.getByTestId("puzzle-status").count()) await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
  });

  await test.step("drill: play it out, a few moves against the engine, then resign", async () => {
    await page.goto("/puzzles/playout");
    const startBtn = page.getByRole("button", { name: /^Start/ }).first();
    await expect(startBtn).toBeVisible();
    await startBtn.click();
    const resign = page.getByRole("button", { name: "Resign" });
    await expect(resign).toBeVisible();
    const goal = (await page.locator("section p.text-title").first().textContent()) ?? "";
    // the only position is the one tagged in the review step; replay the move list on it to know the current one
    const fen = (await idb<{ id: string; fen: string }[]>(page, "mistakes")).find((m) => m.id === "lichess:HqjDTU4A:55")!.fen;
    const movesList = page.getByRole("list", { name: "Moves" });
    for (let i = 0; i < 2; i++) {
      await expect(page.getByLabel("Your move")).toBeEnabled({ timeout: 30_000 });
      const played = await movesList.getByRole("listitem").allTextContents();
      const c = new Chess(fen);
      played.forEach((s) => c.move(s));
      await typeMove(page, c.moves()[0]);
      await expect(movesList.getByRole("listitem")).toHaveCount(played.length + 2, { timeout: 30_000 });
    }
    await expect(page.locator("cg-board square.last-move")).toHaveCount(2); // the engine's reply is marked
    expect(goal).toMatch(/Convert|Hold/);
    page.once("dialog", (d) => d.accept());
    await resign.click();
    await expect(page.getByTestId("playout-result")).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "All positions" }).click();
    await expect(page.getByRole("button", { name: /^Start/ }).first()).toBeVisible();
  });

  await test.step("drill: rated", async () => {
    await page.goto("/puzzles/rated");
    const status = page.getByTestId("puzzle-status");
    await expect(status).toContainText("Your turn");
    const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
    const line = MIX.find((t) => t[0] === id)![2].split(" ");
    for (let i = 1; i < line.length; i += 2) await typeMove(page, line[i]);
    await expect(status).toContainText("Solved.");
    await expect(page.getByTestId("puzzle-rating")).not.toContainText(/^1500$/);
  });

  await test.step("drill: a streak run", async () => {
    await page.goto("/puzzles/streak");
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
    const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
    const [, fen, l] = MIX.find((t) => t[0] === id)!;
    const [opening, best] = l.split(" ");
    const c = new Chess(fen);
    c.move({ from: opening.slice(0, 2), to: opening.slice(2, 4) });
    const wrong = c.moves({ verbose: true }).find((m) => m.from + m.to !== best.slice(0, 4))!;
    await typeMove(page, wrong.from + wrong.to + (wrong.promotion ?? ""));
    await expect(page.getByTestId("run-verdict")).toHaveText(/^[^:]+: 0 solved in \d+:\d\d\.$/);
    await page.getByRole("link", { name: "Back to puzzles" }).click();
    await expect(page.getByTestId("last-streak")).toHaveText("0");
  });

  await test.step("report: image and copy", async () => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/report");
    await expect(page.getByRole("heading", { level: 1, name: "Weekly report" })).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download as image" }).click();
    expect((await download).suggestedFilename()).toMatch(/\.png$/);
    await page.getByRole("button", { name: "Copy as text" }).click();
    await expect(page.getByTestId("report-status")).toHaveText("Copied.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Games analysed");
  });

  await test.step("prep, stubbed", async () => {
    await page.route(LICHESS_GAMES, (route) => route.fulfill({ status: 200, contentType: "application/x-ndjson", body: FIXTURE }));
    await page.goto("/prep");
    await page.getByLabel("Opponent's username").fill("someone");
    await page.getByRole("button", { name: "Build the sheet" }).click();
    await expect(page.getByTestId("prep-status").or(page.getByTestId("prep-branch")).first()).toBeVisible();
    expect(await idb<number>(page, "games", "count")).toBe(2);
  });

  const fresh = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: "block" });
  await test.step("settings: theme, board, switches, speeds, backup into a fresh browser", async () => {
    await page.goto("/settings");
    await page.getByRole("group", { name: "Colour theme" }).getByLabel("Dark").check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("group", { name: "Board" }).getByLabel("Slate").check();
    await expect(page.locator("html")).toHaveAttribute("data-board", "slate");
    await page.getByLabel("Move sounds").uncheck();
    await page.getByLabel("Move animation").uncheck();
    await page.getByRole("group", { name: "Count in stats" }).getByLabel("Blitz").uncheck();
    await expect(page.getByRole("region", { name: "Count in stats" }).getByRole("status")).toHaveText("Saved.");
    await expect.poll(async () => (await idb<{ key: string; value: unknown }[]>(page, "settings")).filter((s) => ["theme", "board", "sound", "animation"].includes(s.key)).length).toBe(4);

    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download a backup" }).click()]);
    const file = (await dl.path())!;

    const other = await fresh.newPage();
    watch(other, errors);
    await other.goto("/settings");
    await expect(other.getByRole("group", { name: "Colour theme" }).getByLabel("Same as this device")).toBeChecked();
    const restore = other.getByRole("region", { name: "Backup" });
    await restore.getByLabel("Restore from a backup").setInputFiles(file);
    await restore.getByRole("button", { name: "Replace my data" }).click();
    await expect(restore.getByRole("status")).toHaveText("Backup restored.");
    await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
    // the panels on the page show what was restored
    await expect(other.getByRole("group", { name: "Colour theme" }).getByLabel("Dark")).toBeChecked();
    await expect(other.getByRole("group", { name: "Board" }).getByLabel("Slate")).toBeChecked();
    await expect(other.getByLabel("Move sounds")).not.toBeChecked();
    await expect(other.getByRole("group", { name: "Count in stats" }).getByLabel("Blitz")).not.toBeChecked();
    await expect(other.getByRole("region", { name: "Accounts and analysis" }).getByLabel("Lichess username")).toHaveValue("DrNykterstein");
    await other.goto("/games");
    await expect(other.locator("tbody tr:has(td)")).toHaveCount(2);
    await other.goto(GAME);
    await expect(other.getByTestId("var-move")).toHaveText(["1. e4"]);
  });
  await fresh.close();

  await test.step("reload: everything persisted", async () => {
    await page.goto("/settings");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("group", { name: "Board" }).getByLabel("Slate")).toBeChecked();
    await expect(page.getByLabel("Move sounds")).not.toBeChecked();
    await expect(page.getByLabel("Move animation")).not.toBeChecked();
    await expect(page.getByRole("group", { name: "Count in stats" }).getByLabel("Blitz")).not.toBeChecked();
    await page.goto("/report");
    await expect(page.getByRole("region", { name: "Training season" }).getByTestId("season-games").or(page.getByText(/before a season can start/))).toBeVisible();
    await page.goto("/puzzles");
    await expect(page.getByTestId("last-streak")).toHaveText("0");
    await page.goto(GAME);
    await expect(page.getByTestId("var-move")).toHaveText(["1. e4"]);
    await page.goto("/overview");
    await expect(page.getByTestId("overview-week")).toBeVisible();
  });

  expect(errors).toEqual([]);
});
