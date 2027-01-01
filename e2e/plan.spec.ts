import { test, expect } from "@playwright/test";
import { importFixture, inHalf, navLink } from "./helpers";

test("fresh profile: the plan asks for the time, says what fills it and offers the import; home has no Today panel", async ({ page }) => {
  await page.goto("/plan");
  await expect(page.getByRole("heading", { name: "How much time do you have?" })).toBeVisible();
  await expect(page.getByTestId("plan-import")).toContainText("Import your games and the plan uses your own mistakes.");
  await expect(page.getByTestId("plan-import").getByRole("link", { name: "Import games", exact: true })).toHaveAttribute("href", "/import");
  // the week with today marked, and no daily streak (no streak pressure)
  const week = page.getByTestId("plan-week");
  await expect(week.getByRole("listitem")).toHaveCount(7);
  await expect(week.locator('[aria-current="date"]')).toHaveCount(1);
  await expect(page.getByRole("main").getByText(/in a row|streak/i)).toHaveCount(0);
  // the time decides how many parts there are: one more with each longer time
  const pick = page.getByTestId("plan-pick"), parts = page.getByTestId("plan-parts").locator(".c-plan-on");
  await expect(pick.getByRole("radio", { name: "15 min", exact: true })).toBeChecked();
  await expect(parts).toHaveCount(2);
  await expect(page.getByTestId("plan-start")).toHaveText("Start 15 minutes");
  await page.getByTestId("plan-parts").getByRole("listitem").nth(2).click(); // a part left out is a way to its time
  await expect(pick.getByRole("radio", { name: "30 min", exact: true })).toBeChecked();
  await expect(parts).toHaveCount(3);
  // the choice shows before it is saved: a reload right after the click can come first
  await expect.poll(() => page.evaluate(() => new Promise((res) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const get = open.result.transaction("settings").objectStore("settings").get("budget");
      get.onsuccess = () => { open.result.close(); res(get.result?.value); };
    };
  }))).toBe(30);
  await page.reload();
  await expect(pick.getByRole("radio", { name: "30 min", exact: true })).toBeChecked();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Play a game. Take one mistake back." })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toHaveCount(0);
});

test("with games: the plan's parts, a memory run and the home panel", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });

  await (await navLink(page, "Main", "Plan")).click();
  await expect(page.getByTestId("plan-pick")).toBeVisible();
  await expect(page.getByTestId("plan-import")).toHaveCount(0);
  // the first part is the player's own mistakes, and every part says why it is there
  const parts = page.getByTestId("plan-parts").getByRole("listitem");
  await expect(parts.first()).toHaveAttribute("data-kind", "mistakes");
  for (const p of await parts.all()) await expect(p.locator(".c-plan-words > span")).not.toBeEmpty();

  // one memory run, perfect or not, is saved
  await page.goto("/memory");
  await page.getByRole("radio", { name: "Random positions" }).check();
  await page.getByLabel("Pieces", { exact: true }).fill("3");
  await page.getByRole("radio", { name: "Unlimited" }).check();
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("button", { name: "I'm ready" }).click();
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByText(/^First run at this setting: \d+%\.$/)).toBeVisible(); // the run is saved

  await page.goto("/overview");
  // the season sheet: the week as a chart, Monday to Sunday with today marked, no streak; one next action
  const week = page.getByTestId("overview-week");
  await expect(week.getByRole("row")).toHaveCount(8); // the column heads and seven days
  await expect(week.locator('tr[aria-current="date"]')).toHaveCount(1);
  await expect(page.getByRole("main").getByText(/in a row/)).toHaveCount(0);
  await expect(page.getByTestId("overview-next").getByRole("link", { name: "Today's session" })).toHaveAttribute("href", "/");
  const panel = page.getByRole("region", { name: "Recent games" });
  const games = panel.getByRole("link", { name: / vs / });
  await expect(games).toHaveCount(2);
  await expect(games.first()).toHaveAttribute("href", /^\/games\/lichess/);
  // the biggest mistake deep-links to its move
  await expect(panel.locator('a[href*="?ply="]').first()).toHaveAttribute("href", /^\/games\/lichess[^?]+\?ply=\d+$/);
});

test("training season, on the profile: start on your two worst patterns, and a finished one shows its measured result", async ({ page }) => {
  await page.goto("/plan");
  // the app creates its database on load; seeding before that would make an empty one
  await expect(page.getByTestId("plan-week")).toBeVisible();
  // 40 games, every other one in the measurement half (lib/rates.ts measured): the selection half picks the patterns
  // (forks missed in 10 of its 20 games, pins in 4), the measurement half's 20 are their baseline
  const ids = Array.from({ length: 40 }, (_, i) => inHalf(`g${i}`, i % 2 === 1));
  await page.evaluate((ids) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "opportunities"], "readwrite");
      const day = 864e5, t0 = Date.now() - 45 * day;
      tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: t0, pgn: "", importedAt: 0, analysis: "done" });
      ids.forEach((gameId, i) => {
        const pair = Math.floor(i / 2); // the same misses in a selection game and the measurement game after it
        tx.objectStore("opportunities").put({ gameId, ply: 1, date: t0 + i * day, phase: "middlegame", bad: true,
          available: ["missed_fork", "missed_pin"], missed: [...(pair % 2 ? ["missed_fork"] : []), ...(pair % 5 === 0 ? ["missed_pin"] : [])] });
      });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), ids);
  // the season left the plan for the report
  await page.goto("/report");
  const season = page.getByRole("region", { name: "Training season" });
  await expect(season).toContainText("Missed fork, Missed pin");
  // the method waits one step in
  await expect(season.getByText("Your leaks are picked on one half of your games")).toBeHidden();
  await season.getByText("How this is measured").click();
  await expect(season.getByText("Your leaks are picked on one half of your games")).toBeVisible();
  await season.getByRole("button", { name: "Start the season" }).click();
  // counted in games, not weeks: none yet, and a finish date at the pace of the 40 seeded games (about 6 a week)
  await expect(season.getByTestId("season-games")).toHaveText("0 of 20 games");
  await expect(season.getByTestId("season-finish")).toContainText("At your pace, likely done around");

  // move the season back past its six-month cap: the next visit closes it into the history
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("settings", "readwrite");
      const store = tx.objectStore("settings");
      const get = store.get("season");
      get.onsuccess = () => { const v = get.result.value; store.put({ key: "season", value: { ...v, start: v.start - 200 * 864e5, end: v.end - 200 * 864e5 } }); };
      tx.oncomplete = () => res(); // committed before the reload reads it
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  await expect(season.getByTestId("season-done")).toHaveCount(1);
  // moved back 200 days, the season started before every seeded game: no baseline, so it closed unjudged, no badge
  await expect(season.getByTestId("season-done")).toContainText("Not enough earlier games to judge this season");
  await expect(season.getByRole("button", { name: "Start the season" })).toBeVisible();
});

test("a due endgame position: the queue hands off and back", async ({ page, context }) => {
  await page.goto("/plan");
  await expect(page.getByTestId("plan-week")).toBeVisible(); // the database exists now
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "settings"], "readwrite");
      // an analysed game, so the home page shows its Today panel
      tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("settings").put({ key: "endgame:opp-1", value: { due: Date.now() - 864e5, state: 2, reps: 1 } });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.goto("/due");
  await expect(page.getByTestId("due-count")).toHaveText("1 due");
  await page.getByRole("button", { name: "Start" }).click();
  const start = page.getByRole("link", { name: "Start" });
  await expect(start).toHaveAttribute("href", "/puzzles/endgames?id=opp-1&from=due");
  await start.click();
  await expect(page.getByTestId("endgame-task")).toBeVisible(); // the position opens on its own page
  // U13: back with no move played, it is not done
  await page.goBack();
  await expect(page.getByTestId("due-count")).toHaveText(/^(1 due|0 of 1 done)$/);
  // offline it waits, with one line, instead of stalling the queue
  await context.setOffline(true);
  await expect(page.getByTestId("due-offline")).toHaveText("1 endgame position needs a connection; it stays due.");
  await context.setOffline(false);
  await expect(page.getByTestId("due-offline")).toHaveCount(0);
  const go = page.getByRole("button", { name: "Start" });
  if (await go.isVisible()) await go.click();
  await page.getByRole("link", { name: "Start" }).click();
  await expect(page.getByTestId("endgame-task")).toBeVisible();
  await page.getByRole("button", { name: "Give up" }).click();
  await page.getByRole("link", { name: "Next due item" }).click();
  await expect(page).toHaveURL(/\/due$/);
  // the queue waits in a hidden Activity with this visit's progress, or loads afresh: either way nothing is left
  await expect(page.getByText(/That's everything due.|Nothing is due now./)).toBeVisible();
});

test("tournament mode: an event 5 days out puts openings first, then it is removed", async ({ page }) => {
  await page.goto("/plan");
  // events are under More settings, closed until asked for
  const more = page.getByTestId("plan-more"), openMore = async () => { if (!(await more.evaluate((e) => (e as HTMLDetailsElement).open))) await more.locator("summary").click(); };
  await openMore();
  await expect(page.getByTestId("tournament-line")).toHaveCount(0);
  const add = page.getByRole("button", { name: "Add a tournament" });
  await add.click();
  const d = new Date(Date.now() + 5 * 864e5);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const form = page.getByRole("form", { name: "Tournament" });
  await expect(form).toContainText("over-the-board and online events");
  // U12: no sheet yet; one saved on /prep while the form waits shows on coming back (the plan page waits in a hidden
  // Activity with the form open, or loads afresh)
  await expect(form.getByText("No prep sheets saved yet.")).toBeVisible();
  await form.getByRole("link", { name: "Make one" }).click();
  await expect(page).toHaveURL(/\/prep$/);
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("settings", "readwrite");
      tx.objectStore("settings").put({ key: "prep:e2e", value: { event: "Club championship R1", name: "rival", at: Date.now(), sides: [] } });
      tx.oncomplete = () => res();
    };
  }));
  await page.goBack();
  await expect(page.getByTestId("plan-week")).toBeVisible();
  await openMore();
  if (!(await form.isVisible())) await add.click();
  await form.getByRole("checkbox", { name: "Club championship R1" }).check();
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Name (optional)").fill("Club championship");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("tournament-line")).toHaveText("Club championship in 5 days: openings first.");
  await page.reload();
  await openMore();
  await expect(page.getByTestId("tournament-line")).toHaveText("Club championship in 5 days: openings first.");
  const events = page.getByTestId("tournament-events");
  await expect(events).toContainText("Club championship");
  await expect(events).toContainText("1 round"); // W26: dates, rounds and the sheet's opponent beside the name
  await expect(events.locator('a[href*="sheet="]')).toHaveAttribute("href", /\/prep\?sheet=e2e$/);
  await events.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("tournament-line")).toHaveCount(0);
});

test("the plan, the profile and the overview name the same worst pattern", async ({ page }) => {
  await page.goto("/plan");
  await expect(page.getByTestId("plan-week")).toBeVisible(); // the app has created its database
  const ids = Array.from({ length: 14 }, (_, i) => inHalf(`g${i}`, false));
  const other = inHalf("once", false); // one game with a worse-looking rate, too few to rank
  await page.evaluate(({ ids, other }) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "opportunities", "puzzleAttempts"], "readwrite");
      const day = 864e5, now = Date.now();
      const fen = "r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP4/1P3PPP/RNBQR1K1 w - - 0 9"; // a defence position
      [...ids, other].forEach((id, i) => {
        tx.objectStore("games").put({ id, source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: now - (i + 2) * day, pgn: "", importedAt: now - 60 * day, analysis: "done" });
        // moves in one game only: the app works its patterns out again from them
        if (id === other) tx.objectStore("moves").put({ gameId: id, ply: 17, fen, san: "b4", uci: "b2b4", score: { cp: -450 }, winBefore: 30, winAfter: 17, bestUci: "b1d2", bestLine: ["Nbd2", "Ba7"], cls: "mistake" });
        const tag = id === other ? "back_rank" : "missed_fork";
        tx.objectStore("opportunities").put({ gameId: id, ply: 1, date: now - (i + 2) * day, phase: "middlegame", bad: true, available: ["missed_fork", tag], missed: i < 5 || id === other ? [tag] : [] });
      });
      for (let i = 0; i < 6; i++) tx.objectStore("puzzleAttempts").add({ puzzleId: `old:${i}`, mode: "defence", solved: i === 0, timeMs: 9000, at: now - day - i * 1000, themes: [] });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
    open.onerror = () => rej(open.error);
  }), { ids, other });
  await page.reload();
  const fork = page.getByTestId("plan-parts").locator('[data-kind="pattern"]').first();
  await expect(fork).toContainText("Forks");
  await expect(fork).toContainText("You missed 5 in your games in the last month.");
  await page.goto("/profile/patterns");
  await expect(page.getByTestId("leaks").getByRole("heading", { level: 3 }).first()).toContainText("Missed fork");
  await page.goto("/overview");
  await expect(page.getByTestId("overview-spots").getByRole("rowheader").first()).toContainText("Missed fork");
});

test("the plan claims no missed hung piece, and the overview says it happened", async ({ page }) => {
  await page.goto("/settings"); // creates the database
  await page.waitForLoadState("networkidle");
  await page.evaluate((ids) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "opportunities"], "readwrite");
      const day = 864e5, now = Date.now();
      ids.forEach((id, i) => {
        tx.objectStore("games").put({ id, source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: now - (i + 2) * day, pgn: "", importedAt: now - 60 * day, analysis: "done" });
        tx.objectStore("opportunities").put({ gameId: id, ply: 1, date: now - (i + 2) * day, phase: "middlegame", bad: i < 5, available: ["hung_piece"], missed: i < 5 ? ["hung_piece"] : [] });
      });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
    open.onerror = () => rej(open.error);
  }), Array.from({ length: 14 }, (_, i) => inHalf(`h${i}`, false)));
  await page.goto("/plan");
  await expect(page.getByTestId("plan-parts").getByRole("listitem")).toHaveCount(5);
  await expect(page.getByTestId("plan-parts")).not.toContainText(/hung|you missed \d/i);
  await page.goto("/overview");
  await expect(page.getByTestId("overview-spots")).toContainText("happened in 5 of 14 games");
});

test("a rest day says so and offers to train anyway; pressing today turns it back", async ({ page }) => {
  await page.goto("/plan");
  const title = page.getByRole("main").getByRole("heading", { level: 1 }), start = page.getByTestId("plan-start");
  const today = page.getByTestId("plan-week").locator('[aria-current="date"]');
  await expect(title).toHaveText("How much time do you have?");
  await today.click();
  await expect(title).toHaveText("Today is a rest day");
  await expect(start).toHaveText("Train anyway: 15 min");
  await expect(today).toContainText("Rest");
  await today.click();
  await expect(title).toHaveText("How much time do you have?");
  await today.click();
  await expect(title).toHaveText("Today is a rest day");
  await page.waitForLoadState("networkidle"); // the choice shows before it is saved
  await page.reload();
  await expect(title).toHaveText("Today is a rest day");
  await start.click();
  await expect(page.getByTestId("run-step")).toBeVisible();
});
