import { test, expect } from "@playwright/test";

// an online game, and an over-the-board one under FIDE's control, whose clock gains 30 minutes after move 40
for (const [timeControl, initialMs, incMs] of [["600+2", 600_000, 2_000], ["40/5400+30:1800+30", 5_400_000, 30_000]] as const)
test(`where your clock went (${timeControl}): critical vs routine think time, fast critical errors`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/profile/thinking");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // the app creates its database on load; seeding before that would make an empty one
  await page.waitForLoadState("networkidle");
  await page.evaluate(([timeControl, initialMs, incMs]) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      tx.objectStore("games").put({ id: "c1", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", timeControl, date: 0, pgn: "", importedAt: 0, analysis: "done" });
      // 40 white moves: the first 20 critical at 5 s each (4 of them blunders), the next 20 routine at 20 s each
      let clock = initialMs;
      for (let k = 0; k < 40; k++) {
        const critical = k < 20;
        clock -= (critical ? 5_000 : 20_000) - incMs;
        if (k === 39 && initialMs === 5_400_000) clock += 1_800_000; // the second period, shown after move 40
        const base = { gameId: "c1", san: "e4", uci: "e2e4", bestUci: "a1a2", winBefore: 50, winAfter: 50 };
        tx.objectStore("moves").put({ ...base, ply: 2 * k + 1, fen: "8/8/8/8/8/8/8/K6k w - - 0 1", clockMs: clock,
          cls: critical && k < 4 ? "blunder" : "good", gap: critical ? 30 : 2 });
        tx.objectStore("moves").put({ ...base, ply: 2 * k + 2, fen: "8/8/8/8/8/8/8/K6k b - - 0 1", clockMs: 300_000, cls: "good" });
      }
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), [timeControl, initialMs, incMs] as const);
  await page.reload();
  const box = page.getByTestId("clock-split");
  await expect(box.getByRole("heading", { name: "Where does your clock go?" })).toBeVisible();
  // the answer in words: 5 s on the moves that matter against 20 s on the others
  await expect(box.getByTestId("clock-split-answer")).toHaveText(/^Not to the moves that matter: you think longer on the others\./);
  await box.getByText("Show all the numbers").click();
  await expect(box.getByRole("row", { name: /Critical/ })).toContainText("20");
  await expect(box.getByRole("row", { name: /Critical/ })).toContainText("20%");
  await expect(box.getByTestId("clock-summary")).toHaveText(
    "4 of 4 errors at critical moments came fast: under 3% of the clock you had.");
  // time against difficulty: the 20 critical moves, 5 s each, are hard positions played fast
  const rush = page.getByTestId("rush");
  await expect(rush.getByTestId("rush-answer")).toContainText("You played 100% of them fast.");
  await rush.getByText("Show all the numbers").click();
  await expect(page.getByTestId("time-difficulty").getByRole("row", { name: /Hard, played fast/ })).toContainText("20");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
