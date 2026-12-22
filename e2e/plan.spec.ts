import { test, expect } from "@playwright/test";
import { importFixture, inHalf, navLink } from "./helpers";

test("fresh profile: plan asks for games and keeps the memory drill; home has no Today panel", async ({ page }) => {
  await page.goto("/plan");
  await expect(page.getByText("Import and analyse some games first")).toBeVisible();
  const memory = page.getByTestId("plan-memory");
  await expect(memory).toContainText("One memory drill");
  await expect(memory).toContainText("0/1");
  // the blank schedule: importing games is the row where you are, the memory drill is under it with the session's
  // time (memory has no history: 3 minutes)
  await expect(page.getByTestId("plan-import")).toHaveAttribute("aria-current", "step");
  await expect(page.getByTestId("plan-import").getByRole("link", { name: "Import your games" })).toHaveAttribute("href", "/import");
  await expect(memory).not.toHaveAttribute("aria-current", "step");
  await expect(page.getByTestId("plan-estimate")).toHaveText("About 3 minutes to go");
  // no daily streak on the plan (no streak pressure)
  await expect(page.getByTestId("plan-streak")).toHaveCount(0);
  // the week is the main measure, a chart of its seven days with today marked, and its target and the day's time are
  // the player's choice, always shown beside the schedule (U21)
  await expect(page.getByTestId("plan-week")).toHaveText("0 of 5 sessions");
  const week = page.getByRole("table", { name: "This week" });
  await expect(week.getByRole("row")).toHaveCount(8); // the column heads and seven days
  await expect(week.locator('tr[aria-current="date"]')).toHaveCount(1);
  const target = page.getByRole("radiogroup", { name: "Sessions a week" });
  await expect(target.getByRole("radio", { name: "5" })).toHaveAttribute("aria-checked", "true");
  await target.getByRole("radio", { name: "3" }).click();
  await expect(page.getByTestId("plan-week")).toHaveText("0 of 3 sessions");
  const budget = page.getByRole("radiogroup", { name: "Time today" });
  await expect(budget.getByRole("radio", { name: "30 min" })).toHaveAttribute("aria-checked", "true");
  await budget.getByRole("radio", { name: "15 min" }).click();
  await expect(budget.getByRole("radio", { name: "15 min" })).toHaveAttribute("aria-checked", "true");
  // the choice shows before it is saved: a reload right after the click can come first
  await expect.poll(() => page.evaluate(() => new Promise((res) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const get = open.result.transaction("settings").objectStore("settings").get("budget");
      get.onsuccess = () => { open.result.close(); res(get.result?.value); };
    };
  }))).toBe(15);
  await page.reload();
  await expect(page.getByTestId("plan-week")).toHaveText("0 of 3 sessions");
  await expect(budget.getByRole("radio", { name: "15 min" })).toHaveAttribute("aria-checked", "true");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Train on your own games, then see if it shows." })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toHaveCount(0);
});

test("with games: today's lesson, memory progress and the home panel", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });

  await (await navLink(page, "Main", "Plan")).click();
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  await expect(page.getByText("Import and analyse some games first")).toHaveCount(0);
  await expect(page.getByTestId("plan-memory").getByRole("link")).toHaveAttribute("href", "/memory");
  if (await page.getByTestId("plan-targeted").count())
    // the row's own link (its name, or the yellow row's button); a target with a drill of its own adds a link to that drill under it
    await expect(page.getByTestId("plan-targeted").getByRole("link", { name: "Targeted puzzles" })).toHaveAttribute("href", "/puzzles/targeted");
  // one thinking drill a day (lib/plan/drills.ts rotates them), linking to its page
  const thinking = page.locator('[data-testid="plan-threat"], [data-testid="plan-positional"], [data-testid="plan-defence"], [data-testid="plan-deep"]');
  await expect(thinking).toHaveCount(1);
  await expect(thinking.getByRole("link")).toHaveAttribute("href", /^\/puzzles\/(threat|positional|defence|deep)$/);

  // one memory run, perfect or not, completes the memory item
  await page.goto("/memory");
  await page.getByRole("radio", { name: "Random positions" }).check();
  await page.getByLabel("Pieces", { exact: true }).fill("3");
  await page.getByRole("radio", { name: "Unlimited" }).check();
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("button", { name: "I'm ready" }).click();
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByText(/^First run at this setting: \d+%\.$/)).toBeVisible(); // the run is saved

  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toContainText("1/1");
  await expect(page.getByTestId("plan-memory")).not.toHaveAttribute("aria-current", "step");
  // the puzzles item is still open, so it is the one highlighted next
  await expect(page.locator('[data-testid^="plan-"][aria-current="step"]')).toHaveCount(1);
  await expect(page.getByTestId("plan-estimate")).toHaveText(/^About \d+ minutes? to go$/);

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
  // V24: the season left the plan for the profile
  await page.goto("/profile");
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

// the lesson on your top weakness is offered only when it can be put together (lib/lessons/load.ts readyLesson): one
// that puzzles fill always, one from your own games alone not before it has three positions of yours (the four
// positional patterns are provisional and never a target, lib/rates.ts)
// (forks, missed less often, are there in both: the list of targets hangs under the plan's puzzle row)
for (const [top, name, href] of [["missed_fork", "Missed fork", "/learn/missed_fork"], ["conversion", "Converting a win", undefined]] as const)
  test(`the plan ${href ? "links" : "does not link"} the lesson on ${top}`, async ({ page }) => {
    await page.goto("/plan");
    await expect(page.getByTestId("plan-week")).toBeVisible();
    const ids = Array.from({ length: 40 }, (_, i) => inHalf(`g${i}`, i % 2 === 1));
    await page.evaluate(({ ids, top }) => new Promise<void>((res, rej) => {
      const open = indexedDB.open("blindspot");
      open.onsuccess = () => {
        const tx = open.result.transaction(["games", "opportunities"], "readwrite");
        const day = 864e5, t0 = Date.now() - 45 * day;
        tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: t0, pgn: "", importedAt: 0, analysis: "done" });
        ids.forEach((gameId, i) => {
          const pair = Math.floor(i / 2), tags = [...new Set([top, "missed_fork"])];
          tx.objectStore("opportunities").put({ gameId, ply: 1, date: t0 + i * day, phase: "middlegame", bad: true, available: tags, missed: tags.filter((t) => (t === top ? pair % 2 : pair % 5 === 0)) });
        });
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      };
    }), { ids, top });
    await page.reload();
    await expect(page.getByText("Puzzle focus:").locator("xpath=following-sibling::ul/li[1]")).toContainText(name);
    const lesson = page.getByTestId("plan-lesson");
    if (href) await expect(lesson).toHaveAttribute("href", href);
    else await expect(lesson).toHaveCount(0);
  });

test("a due endgame position: one Due today row, one line on the home panel, and the queue hands off and back", async ({ page, context }) => {
  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toBeVisible(); // the database exists now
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
  await page.reload();
  const row = page.getByTestId("plan-review");
  await expect(row).toContainText("Due today");
  await expect(row).toContainText("0/1");
  await expect(row.getByRole("link")).toHaveAttribute("href", "/due");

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
  await expect(page.getByTestId("plan-memory")).toBeVisible();
  await expect(page.getByTestId("tournament-line")).toHaveCount(0);
  // events are set in the margin, beside the schedule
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
  await expect(page.getByTestId("plan-memory")).toBeVisible();
  if (!(await form.isVisible())) await add.click();
  await form.getByRole("checkbox", { name: "Club championship R1" }).check();
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Name (optional)").fill("Club championship");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("tournament-line")).toHaveText("Club championship in 5 days: openings first.");
  // the prep row leads, linked to the sheet
  await expect(page.getByTestId("plan-prep").getByRole("link")).toHaveAttribute("href", /\/prep\?sheet=e2e$/);
  await page.reload();
  await expect(page.getByTestId("tournament-line")).toHaveText("Club championship in 5 days: openings first.");
  const events = page.getByTestId("tournament-events");
  await expect(events).toContainText("Club championship");
  await expect(events).toContainText("1 round"); // W26: dates, rounds and the sheet's opponent beside the name
  await events.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("tournament-line")).toHaveCount(0);
  await expect(page.getByTestId("plan-prep")).toHaveCount(0);
});

test("a player who keeps failing defence gets defence the next day and is told why; home, plan and profile name the same worst pattern", async ({ page }) => {
  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toBeVisible(); // the app has created its database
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
  // the day's pick made on the empty profile goes: this is the day after
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("settings", "readwrite");
      tx.objectStore("settings").delete("plan:thinking");
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  await expect(page.getByTestId("plan-defence").getByTestId("plan-why")).toHaveText("Why today: you missed 5 of your last 6 here.");
  await expect(page.getByTestId("plan-targeted")).toContainText("Missed fork");
  await page.reload(); // the reason is kept with the day's pick
  await expect(page.getByTestId("plan-defence").getByTestId("plan-why")).toBeVisible();
  await page.goto("/profile");
  await expect(page.getByTestId("leaks").getByRole("heading", { level: 3 }).first()).toContainText("Missed fork");
  await page.goto("/overview");
  await expect(page.getByTestId("overview-spots").getByRole("rowheader").first()).toContainText("Missed fork");
});

test("the plan and the overview say a hung piece happened, not that it was missed", async ({ page }) => {
  await page.goto("/settings"); // creates the database without making the day's plan
  await page.waitForLoadState("networkidle");
  await page.evaluate((ids) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "opportunities", "settings"], "readwrite");
      const day = 864e5, now = Date.now();
      ids.forEach((id, i) => {
        tx.objectStore("games").put({ id, source: "pgn", white: "a", black: "b", userColor: "white", result: "*", speed: "blitz", date: now - (i + 2) * day, pgn: "", importedAt: now - 60 * day, analysis: "done" });
        tx.objectStore("opportunities").put({ gameId: id, ply: 1, date: now - (i + 2) * day, phase: "middlegame", bad: i < 5, available: ["hung_piece"], missed: i < 5 ? ["hung_piece"] : [] });
      });
      // the day's pick and its reason, as the plan keeps them
      const d = new Date(), pad = (n: number) => String(n).padStart(2, "0");
      tx.objectStore("settings").put({ key: "plan:thinking", value: { day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, drill: "threat", n: { threat: 6 }, why: { threat: { tag: "hung_piece", missed: 5, of: 14 } } } });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
    open.onerror = () => rej(open.error);
  }), Array.from({ length: 14 }, (_, i) => inHalf(`h${i}`, false)));
  await page.goto("/plan");
  await expect(page.getByTestId("plan-threat").getByTestId("plan-why")).toHaveText("Why today: Hung piece, happened in 5 of 14 recent games.");
  await page.goto("/overview");
  await expect(page.getByTestId("overview-spots")).toContainText("happened in 5 of 14 games");
});
