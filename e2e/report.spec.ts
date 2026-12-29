import { test, expect } from "@playwright/test";

test("weekly report: the week's numbers against the week before, as an image and as text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/report");
  // the app creates its database on load; seeding before that would make an empty one
  await expect(page.getByRole("heading", { level: 1, name: "Weekly report" })).toBeVisible();
  // U21: progress is one place; the report is the profile strip's fifth section
  const strip = page.getByRole("navigation", { name: "Profile sections" });
  // the section is "Report": it holds the week and the month
  await expect(strip.getByRole("link", { name: "Report", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(strip.getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/profile");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "puzzleAttempts"], "readwrite");
      const day = 864e5, now = Date.now();
      const game = (id: string, date: number, acc: number) => ({ id, source: "pgn", white: "me", black: "you", userColor: "white", result: "1-0",
        date, pgn: "", importedAt: date, analysis: "done", accuracy: { white: acc, black: 50, v: 2 } }); // imported as played: one games row
      tx.objectStore("games").put(game("w1", now - 1 * day, 80));
      tx.objectStore("games").put(game("w2", now - 2 * day, 90));
      tx.objectStore("games").put(game("p1", now - 9 * day, 70));
      const attempt = (at: number, mode: string, solved: boolean, ratingBefore: number, ratingAfter: number) =>
        tx.objectStore("puzzleAttempts").add({ puzzleId: `p${at}`, mode, solved, timeMs: 1000, at, ratingBefore, ratingAfter });
      attempt(now - 9 * day, "rated", true, 1500, 1510);
      attempt(now - 2 * day, "rated", true, 1510, 1530);
      attempt(now - 1 * day, "rated", false, 1530, 1525);
      attempt(now - 1 * day + 1, "rated", true, 1525, 1545);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();

  const row = (name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) });
  await expect(row("Games analysed")).toContainText("2");
  await expect(row("Games analysed").getByRole("cell").last()).toHaveText("1");
  await expect(row("Average accuracy")).toContainText("85.0%");
  await expect(row("Average accuracy")).toContainText("70.0%");
  await expect(row("Puzzle attempts")).toContainText("3");
  await expect(row("Solve rate")).toContainText("67%");
  await expect(row("Solve rate")).toContainText("100%");
  await expect(page.getByTestId("report-rating-change")).toContainText("+35"); // 1545 against 1510
  await expect(page.getByText("No pattern has come up in enough games to compare yet.")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download as image" }).click();
  expect((await download).suggestedFilename()).toMatch(/^takeback-report-week-\d{4}-\d{2}-\d{2}\.png$/);
  await expect(page.getByTestId("report-status")).toHaveText("Image saved.");

  await page.getByRole("button", { name: "Copy as text" }).click();
  await expect(page.getByTestId("report-status")).toHaveText("Copied.");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text.split("\n")).toHaveLength(5);
  expect(text).toContain("Games analysed: 2 (week before: 1)");

  // the month view: this month against the month before, remembered for this viewer
  const span = page.getByRole("radiogroup", { name: "Compare" });
  await expect(span.getByRole("radio", { name: "Week" })).toBeChecked();
  await span.getByRole("radio", { name: "Month" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Monthly report" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "This month" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Same days, month before" })).toBeVisible();
  // no pattern in any game, and too few games for the last-games comparison
  await expect(page.getByText("No pattern has come up in enough games to compare yet.")).toBeVisible();
  await expect(page).toHaveURL(/\?range=month$/);
  await expect(page).toHaveTitle("Monthly report — Takeback");
  // the month's image doesn't overwrite the week's in Downloads
  const monthly = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download as image" }).click();
  expect((await monthly).suggestedFilename()).toMatch(/^takeback-report-month-\d{4}-\d{2}-\d{2}\.png$/);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Monthly report" })).toBeVisible();
  await page.getByRole("radiogroup", { name: "Compare" }).getByRole("radio", { name: "Week" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Weekly report" })).toBeVisible();
});

test("with too few games in the period, a pattern compares its last 20 games with it against the 20 before", async ({ page }) => {
  await page.goto("/report");
  await expect(page.getByRole("heading", { level: 1, name: "Weekly report" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  // 40 slow games a week apart, one fork chance each: missed in the older 20, found in the newer 20
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "opportunities"], "readwrite");
      const day = 864e5, now = Date.now();
      for (let i = 0; i < 40; i++) {
        const date = now - (1 + 7 * i) * day;
        tx.objectStore("games").put({ id: `g${i}`, source: "pgn", white: "me", black: "you", userColor: "white", result: "1-0",
          date, pgn: "", importedAt: 0, analysis: "done" });
        tx.objectStore("opportunities").put({ gameId: `g${i}`, ply: 20, date, phase: "middlegame", bad: i >= 20,
          available: ["missed_fork"], missed: i >= 20 ? ["missed_fork"] : [] });
      }
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  const fork = page.getByRole("listitem").filter({ hasText: "100% → 0%" });
  await expect(fork).toBeVisible();
  await expect(fork).toContainText("(last 20 games with it against the 20 before)");
});

test("weekly report in Spanish fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/es/report");
  await expect(page.getByRole("heading", { level: 1, name: "Informe semanal" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar como imagen" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
});
