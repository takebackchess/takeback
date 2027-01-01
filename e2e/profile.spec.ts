import { test, expect } from "@playwright/test";
import { importFixture } from "./helpers";

test("profile page shows tactic rates with sample sizes and a chart over time", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  await page.goto("/profile");
  // the title is a fact: two games are too few for a pattern to rank as a leak
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2 games so far. Blind spots show here from about 20.");
  // the first page: an empty short list and four ways further, no speed filter and no figures
  await expect(page.getByTestId("short-list").getByRole("link", { name: "Import your games" })).toHaveAttribute("href", "/import");
  await expect(page.getByRole("group", { name: "Speeds on these pages" })).toHaveCount(0);
  await expect(page.getByTestId("ledger")).toHaveCount(0);
  await page.getByRole("navigation", { name: "Profile sections" }).locator('a[href="/profile/patterns"]').click();
  await expect(page).toHaveURL(/\/profile\/patterns$/);
  // the patterns against your games, with the verdicts
  await expect(page.getByTestId("ledger")).toBeVisible();
  await expect(page.getByTestId("leaks").getByRole("heading", { name: "Your blind spots", level: 2 })).toBeVisible();
  await expect(page.getByTestId("openings")).toHaveCount(0);
  // the games with an error no tactical or positional pattern explains, the sheet's last row: each game a square of a board, one step in
  const plain = page.getByTestId("ledger-plain");
  await expect(plain).toContainText(/\d+ of 2/);
  // with hundreds of games the figure still ends inside the sheet, in line with the button under it
  const over = await plain.evaluate((li) => {
    const nums = [...li.querySelectorAll("span.font-num")], were = nums.map((n) => n.textContent);
    nums.forEach((n) => { n.textContent = "1283"; });
    const past = Math.max(...nums.map((n) => n.getBoundingClientRect().right)) - li.getBoundingClientRect().right;
    nums.forEach((n, i) => { n.textContent = were[i]; });
    return past;
  });
  expect(over).toBeLessThanOrEqual(1);
  await expect(plain.getByRole("link", { name: "Judge the position" })).toHaveAttribute("href", /\/puzzles\/judge$/);
  await plain.getByRole("button", { name: /^Show every game/ }).click();
  const squares = plain.getByRole("link", { name: /: (went wrong|handled)$/ });
  await expect(squares).toHaveCount(2);
  for (const a of await squares.all()) await expect(a).toHaveAttribute("href", /\/games\/[^/]+\?ply=\d+$/);
  // the title is a fact: with two games no pattern has come up in the 10 a rate needs
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2 games analysed; no pattern has come up in 10 games yet.");
  await expect(page.getByRole("navigation", { name: "Profile sections" }).getByRole("link", { name: "Patterns" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("navigation", { name: "Profile sections" }).getByRole("link", { name: "Report", exact: true })).toHaveAttribute("href", "/report");

  // rates count games: with two games every pattern is under 10, so the toggle with those that came up and the judgement-error row starts open; one that never came up is no row
  await expect(page.getByText(/^\d+ patterns came up in too few games/)).toBeVisible();
  const rows = page.getByRole("table", { name: "Patterns in too few games" }).locator("tbody tr:has(td)");
  await expect(rows.first()).toBeVisible();
  await expect(rows.filter({ hasText: /\b0 \/ 0\b/ })).toHaveCount(0);
  await expect(rows.filter({ hasText: "Errors with no pattern" })).toContainText(/\d+ \/ 2/);
  for (const r of await rows.all()) {
    await expect(r).toContainText(/\d+ \/ \d+/);
    await expect(r).toContainText(/not enough data|likely|clear/);
  }
  const hung = rows.filter({ hasText: "Hung piece" });
  // a chance on every move, but one game counts once: 2 games, not the dozens of moves
  const games = Number(((await hung.textContent()) ?? "").match(/(\d+) \/ (\d+)/)![2]);
  expect(games).toBe(2);
  await expect(hung).toContainText("not enough data");
  // sorting: a head sorts by its column, again the other way, and one button goes back to the order it came in
  const thin = page.getByRole("region", { name: "Patterns in too few games" });
  const heads = thin.getByRole("columnheader");
  const names = () => rows.getByRole("rowheader").evaluateAll((xs) => xs.map((x) => x.firstChild!.textContent));
  const came = await names();
  await thin.getByRole("button", { name: "Pattern" }).click();
  await expect(heads.first()).toHaveAttribute("aria-sort", "ascending");
  const az = await names();
  expect(az).toEqual([...came].sort((a, b) => a!.localeCompare(b!)));
  await thin.getByRole("button", { name: "Pattern" }).click();
  await expect(heads.first()).toHaveAttribute("aria-sort", "descending");
  await page.getByRole("button", { name: "Most worth training first" }).click();
  await expect(heads.first()).not.toHaveAttribute("aria-sort");
  expect(await names()).toEqual(came);

  // the chart over time draws from 20 games with a pattern; two games leave it waiting
  await expect(page.getByText("Needs 20 games with this pattern. An error rate on fewer is mostly chance, so nothing is drawn yet.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "By phase", level: 2 })).toBeVisible();

  await page.goto("/profile/openings");
  await expect(page.getByRole("heading", { name: "Openings and structures", level: 1 })).toBeVisible();

  // openings: one row per opening family and colour, with a link to the first opening slip when there is one
  const openings = page.getByTestId("openings");
  await expect(openings.locator("tbody tr:has(td)")).toHaveCount(2);
  await expect(openings).toContainText("Queen's Indian Accelerated");
  await expect(openings).toContainText("Rapport-Jobava System");

  // pawn structures follow the openings: two games are too few to judge, so any rows wait behind the opened toggle
  const structs = page.getByTestId("structures-section");
  await expect(structs.getByRole("heading", { name: "Pawn structures", level: 2 })).toBeVisible();
  expect(await openings.evaluate((o, s) => !!(o.compareDocumentPosition(s!) & Node.DOCUMENT_POSITION_FOLLOWING), await structs.elementHandle())).toBe(true);
  await expect(structs.getByText("None of your analysed games has kept one of these structures").or(structs.getByTestId("structures-thin"))).toBeVisible();
  await expect(structs.getByTestId("structures-weak")).toHaveCount(0);
  for (const a of await structs.getByRole("link", { name: "Show games" }).all()) await expect(a).toHaveAttribute("href", /\/games\?structure=/);

  // the profile's own speed filter: both fixture games are blitz; the pick holds across sections and leaves Settings alone
  const speeds = page.getByRole("group", { name: "Speeds on these pages" });
  await expect(speeds.getByRole("button", { name: "All counted speeds" })).toHaveAttribute("aria-pressed", "true");
  await speeds.getByRole("button", { name: "Rapid and slower" }).click();
  await expect(openings.locator("tbody tr:has(td)")).toHaveCount(0);
  await speeds.getByRole("button", { name: "Blitz" }).click();
  await expect(openings.locator("tbody tr:has(td)")).toHaveCount(2);
  await page.getByRole("navigation", { name: "Profile sections" }).getByRole("link", { name: "Patterns" }).click();
  await expect(page.getByTestId("ledger")).toBeVisible();
  await expect(page.getByRole("group", { name: "Speeds on these pages" }).getByRole("button", { name: "Blitz" })).toHaveAttribute("aria-pressed", "true");
  await speeds.getByRole("button", { name: "All counted speeds" }).click();
  await page.goto("/settings");
  await expect(page.getByRole("group", { name: "Count in stats" }).getByLabel("Blitz")).toBeChecked();
  // correspondence starts unticked, and the section says why
  await expect(page.getByRole("group", { name: "Count in stats" }).getByLabel("Correspondence")).not.toBeChecked();
  await expect(page.getByRole("group", { name: "Count in stats" })).toHaveAccessibleDescription(/often played with engine help/);

  // thinking skills, on their own page: with no drill played yet, one line pointing at the drills
  await page.goto("/profile/thinking");
  await expect(page).toHaveURL(/\/profile\/thinking$/);
  const think = page.getByTestId("thinking-section");
  await expect(think).toContainText("No thinking drill played yet.");
  await expect(think.getByRole("link", { name: "Start one" })).toHaveAttribute("href", /\/puzzles$/);
  // five threat attempts in each window (4 then 2 found), one positional, one endgame position learned
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["puzzleAttempts", "settings"], "readwrite");
      const at = (days: number) => Date.now() - days * 864e5;
      for (let i = 0; i < 5; i++) {
        tx.objectStore("puzzleAttempts").put({ puzzleId: `t${i}`, mode: "threat", solved: i < 4, timeMs: 1000, at: at(1 + i) });
        tx.objectStore("puzzleAttempts").put({ puzzleId: `u${i}`, mode: "threat", solved: i < 2, timeMs: 1000, at: at(40 + i) });
      }
      tx.objectStore("puzzleAttempts").put({ puzzleId: "p1", mode: "positional", solved: false, credit: 0.5, timeMs: 1000, at: at(2) });
      tx.objectStore("settings").put({ key: "endgame:opp-1", value: { due: Date.now() + 30 * 864e5, stability: 30, difficulty: 5, elapsed_days: 0,
        scheduled_days: 30, learning_steps: 0, reps: 2, lapses: 0, state: 2, introducedAt: at(10) } });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  await expect(think.getByTestId("thinking-section-answer")).toContainText("Too few tries yet");
  await think.getByText("Show all the numbers").click();
  const thinkRows = page.getByTestId("thinking").locator("tbody tr:has(td)");
  await expect(thinkRows).toHaveCount(2);
  const threat = thinkRows.filter({ hasText: "What's the threat?" });
  await expect(threat).toContainText("10");
  await expect(threat).toContainText("80%");
  await expect(threat).toContainText("40%");
  await expect(threat).toContainText("better");
  await expect(threat.getByRole("link")).toHaveAttribute("href", /\/puzzles\/threat$/);
  const positional = thinkRows.filter({ hasText: "Positional exercises" });
  await expect(positional).toContainText("50%");
  await expect(positional).not.toContainText(/better|worse|no change/); // one attempt is too few to compare
  await expect(page.getByTestId("endgames-learned")).toContainText(/1 of \d+ learned/);

  // with an analysed game here, the home page opens on your training instead of the introduction
  await page.goto("/");
  await expect(page.locator("#session-h")).toBeVisible(); // D12: home is today's session
  await expect(page.getByRole("heading", { name: "Redraw the ending." })).toBeHidden();
  await page.setViewportSize({ width: 375, height: 800 });
  // a phone sorts from a select, as its folded columns have no head
  await page.goto("/profile/thinking");
  await page.getByTestId("thinking-section").getByText("Show all the numbers").click();
  await page.getByLabel("Sort by").selectOption({ label: "Drill" });
  await expect(page.getByTestId("thinking").getByRole("rowheader").first()).toContainText("Positional exercises");
  await page.getByRole("button", { name: "Reverse the order" }).click();
  await expect(page.getByTestId("thinking").getByRole("rowheader").first()).toContainText("What's the threat?");
  for (const path of ["/profile", "/profile/patterns", "/profile/thinking", "/profile/openings"]) {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "Profile sections" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true);
  }
});

test("patterns: the first six show, a button or a sort opens the rest", async ({ page }) => {
  await page.goto("/profile/patterns");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle"); // the app creates its database before it is seeded
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "opportunities"], "readwrite");
      const tags = ["hung_piece", "missed_fork", "missed_pin", "missed_skewer", "missed_mate", "back_rank", "missed_capture", "conversion"];
      for (let i = 0; i < 12; i++) {
        const gameId = `s${i}`, date = new Date(2026, 9, 1 + i).getTime();
        tx.objectStore("games").put({ id: gameId, source: "pgn", white: "a", black: "b", userColor: "white", result: "1-0", date, pgn: "", importedAt: 0, analysis: "done", tagsVersion: 4 });
        tags.forEach((tag, k) => tx.objectStore("opportunities").put({ gameId, ply: 21 + 2 * k, date, phase: "middlegame", bad: i <= k, available: [tag], missed: i <= k ? [tag] : [] }));
      }
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  const sheet = page.getByRole("region", { name: "Patterns and situations" });
  const rows = sheet.locator("tbody tr");
  await expect(rows).toHaveCount(6);
  const all = page.getByRole("button", { name: "Show all 8 patterns" });
  await all.click();
  await expect(rows).toHaveCount(9); // and the errors with no pattern
  await page.getByRole("button", { name: "Show only the first 6" }).click();
  await expect(rows).toHaveCount(6);
  await sheet.getByRole("button", { name: "Rate" }).click();
  await expect(rows).toHaveCount(9);
  await expect(all).toBeHidden();
});

test("openings: named in the reader's language, with a link to the guide", async ({ page }) => {
  await page.goto("/es/profile/openings");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle"); // the app creates its database before it is seeded
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("games", "readwrite");
      ["Sicilian Defense: Najdorf Variation", "Vienna Game"].forEach((opening, i) => tx.objectStore("games").put({
        id: `o${i}`, source: "pgn", white: "a", black: "b", userColor: "black", result: "1-0", date: i, pgn: `[Opening "${opening}"]\n\n1. e4 *`, importedAt: 0, analysis: "done", tagsVersion: 4, structure: null }));
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  const sicilian = page.getByTestId("openings").getByRole("row", { name: /Defensa Siciliana/i });
  await expect(sicilian.getByRole("link", { name: /^Guía/ })).toHaveAttribute("href", "/es/openings/sicilian");
  await expect(page.getByTestId("openings").getByRole("row", { name: /Apertura vienesa/ }).getByRole("link", { name: /^Guía/ })).toHaveCount(0);
});
