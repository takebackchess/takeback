import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { importFixture } from "./helpers";

// Full storage: work that is not kept must say so (323), the trainer starts all the same (324), the reason stands once (325)
// and a score list holds only what was stored (326).
const said = (page: Page) => page.locator(".save-failed [role=alert]");
const fill = (page: Page) => page.evaluate(() => {
  const no = () => { throw new DOMException("The storage is full.", "QuotaExceededError"); };
  IDBObjectStore.prototype.put = no;
  IDBObjectStore.prototype.add = no;
});
const once = async (page: Page) => expect((await said(page).textContent())!.match(/The storage is full/g)).toHaveLength(1);

/** One analysed game with one mistake: nothing is left for the engine to do. */
async function seed(page: Page) {
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0);
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const fen = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
      const tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
      tx.objectStore("games").put({ id: "s1", source: "pgn", white: "me", black: "you", userColor: "white", result: "1-0", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "s1", ply: 12, fen, san: "d3", uci: "d2d3", winBefore: 85, bestUci: "e1g1" });
      tx.objectStore("mistakes").put({ id: "s1:12", gameId: "s1", ply: 12, fen, tags: ["conversion"], winDrop: 20, playedUci: "d2d3", bestUci: "e1g1" });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
}

test("your own line in a game review that is not kept says so (323)", async ({ page }) => {
  await page.goto("/games");
  await seed(page);
  await page.evaluate(() => new Promise<void>((res, rej) => { // 1. d4 d5, analysed
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves"], "readwrite");
      tx.objectStore("games").put({ id: "g1", source: "pgn", white: "me", black: "you", userColor: "white", result: "1-0", date: Date.now(), pgn: "1. d4 d5 1-0", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "g1", ply: 1, fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", san: "d4", uci: "d2d4", score: { cp: 20 }, winBefore: 52, winAfter: 52, bestUci: "d2d4" });
      tx.objectStore("moves").put({ gameId: "g1", ply: 2, fen: "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1", san: "d5", uci: "d7d5", score: { cp: 20 }, winBefore: 48, winAfter: 48, bestUci: "d7d5" });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.goto("/games/g1?ply=0");
  await expect(page.locator("cg-board piece").first()).toBeVisible();
  await fill(page);
  const box = (await page.locator("cg-board").first().boundingBox())!, q = box.width / 8, white = (await page.locator(".cg-wrap.orientation-white").count()) > 0;
  const at = (f: number, r: number) => [box.x + (white ? f + 0.5 : 7.5 - f) * q, box.y + (white ? 7.5 - r : r + 0.5) * q] as const;
  await page.mouse.move(...at(4, 1));
  await page.mouse.down();
  await page.mouse.move(...at(4, 3), { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("var-move")).toHaveText(["1. e4"]); // to look at all the same
  await expect(said(page)).toContainText("Couldn't save this: The storage is full.");
  await once(page);
});

test("a blindfold drill that is not kept says so (323)", async ({ page }) => {
  await page.goto("/blindfold/board");
  await expect(async () => {
    await page.getByRole("button", { name: "Start practice" }).click({ timeout: 2000 });
    await expect(page.getByTestId("lesson-step")).toHaveCount(0, { timeout: 2000 });
  }).toPass();
  await fill(page);
  for (let i = 0; i < 40 && !(await page.getByTestId("blindfold-result").isVisible()); i++) { // any answer does
    const next = page.getByRole("button", { name: /^(Next question|Finish)$/ });
    if (await next.isVisible()) { await next.click(); continue; }
    const open = page.getByTestId("drill").getByRole("button").and(page.locator(":enabled"));
    if (await open.count()) await open.first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(150);
  }
  await expect(page.getByTestId("blindfold-result")).toBeVisible();
  await expect(said(page)).toBeVisible();
});

test("your place in a master game lesson that is not kept says so (323)", async ({ page }) => {
  await page.goto("/masters/lessons/opera");
  await fill(page);
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await expect(page.getByTestId("lesson-at")).toContainText("Step 1 of");
  await expect(said(page)).toBeVisible();
  await said(page).getByRole("button", { name: "Got it" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByTestId("lesson-at")).toContainText("Step 2 of");
  await page.waitForTimeout(500);
  await expect(said(page)).toHaveCount(0); // quiet here (329), until another page is opened
  await page.evaluate(() => history.pushState(null, "", "/masters/lessons/other"));
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(said(page)).toBeVisible();
});

test("notes on your own review that are not kept say so, while you write and at Compare (323)", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("checkbox", { name: "Review new games yourself before the engine" }).check();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await importFixture(page);
  await page.goto(`/games/${encodeURIComponent("lichess:HqjDTU4A")}`);
  await expect(page.getByTestId("self-review")).toBeFocused();
  await fill(page);
  await page.keyboard.press("ArrowRight");
  await page.getByTestId("self-note").fill("Feared the knight");
  await expect(said(page)).toBeVisible();
  await said(page).getByRole("button", { name: "Got it" }).click();
  await page.getByTestId("self-note").fill("Feared the knight jump");
  await page.waitForTimeout(1300); // written 800 ms after the last key
  await expect(said(page)).toHaveCount(0); // quiet after "Got it" (329), but a save asked for answers
  await page.getByRole("button", { name: "Save and continue later" }).click();
  await expect(said(page)).toBeVisible();
  await expect(page.getByTestId("self-note")).toHaveValue("Feared the knight jump"); // still here to copy
});

test("the memory trainer starts, and says once why its result is not kept (324, 325)", async ({ page }) => {
  await page.route("**/memory/real.json", (route) => route.fulfill({ path: path.join(__dirname, "fixtures", "memory", "real.json") }));
  await page.goto("/memory");
  await page.getByRole("radio", { name: "Unlimited" }).check();
  await fill(page);
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("study-board")).toBeVisible();
  await page.getByRole("button", { name: "I'm ready" }).click();
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByTestId("memory-accuracy")).toBeVisible();
  await expect(page.getByText(/^Couldn't save this run: /)).toHaveText("Couldn't save this run: The storage is full.");
});

test("a score list leaves out what was not stored, and takes it in once there is room (326)", async ({ page }) => {
  for (const full of [true, false]) {
    await page.goto("/puzzles/judge");
    if (full) await seed(page);
    await expect(page.getByText("How do you stand here?")).toBeVisible();
    if (full) await fill(page);
    await page.keyboard.press("2");
    await expect(page.getByTestId("judge-reveal")).toBeVisible();
    await expect(said(page)).toHaveCount(full ? 1 : 0);
    await expect(page.getByTestId("judge-score")).toHaveCount(full ? 0 : 1);
  }
});

for (const [width, height] of [[390, 780], [360, 640]] as const) for (const lang of ["", "/de", "/ru"])
  test(`in a game review the note leaves the buttons and the board free (328) ${width}x${height} ${lang || "/en"}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${lang}/games`);
    await seed(page);
    await page.goto(`${lang}/games/s1?ply=0`);
    await expect(page.locator("cg-board piece").first()).toBeVisible();
    await fill(page);
    const covered = () => said(page).evaluate((e) => {
      const n = e.getBoundingClientRect();
      const taken = [...document.querySelectorAll("#main :is([data-keep] button, cg-board), .site-nav")];
      // scrolled so that board and buttons fill a small screen, there may be no room for it at all
      const rows = [...taken.map((x) => x.getBoundingClientRect()), { top: innerHeight, bottom: innerHeight }].filter((r) => r.bottom > 0).sort((a, b) => a.top - b.top);
      let end = 0, room = 0;
      for (const r of rows) { room = Math.max(room, Math.min(r.top, innerHeight) - end); end = Math.max(end, r.bottom); }
      if (room < n.height + 6) return [];
      return taken.filter((x) => { const r = x.getBoundingClientRect(); return r.width && r.top < n.bottom - 1 && n.top < r.bottom - 1 && r.left < n.right && n.left < r.right; })
        .map((x) => `${scrollY} ${x.textContent!.slice(0, 20) || x.tagName}`);
    });
    const box = (await page.locator("cg-board").boundingBox())!, q = box.width / 8;
    await page.mouse.move(box.x + 0.5 * q, box.y + 6.5 * q); // a4
    await page.mouse.down();
    await page.mouse.move(box.x + 0.5 * q, box.y + 4.5 * q, { steps: 5 });
    await page.mouse.up();
    await page.mouse.move(1, 1);
    await expect(page.getByTestId("line-tools")).toBeVisible();
    await expect.poll(covered).toEqual([]);
    expect(await page.getByTestId("line-tools").getByRole("button").evaluateAll((all) => {
      const n = document.querySelector(".save-failed [role=alert]")!.getBoundingClientRect();
      return all.filter((x) => { const r = x.getBoundingClientRect(); return r.top < n.bottom - 1 && n.top < r.bottom - 1; }).length;
    })).toBe(0); // at rest there is always room
    for (let y = 0, end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight); y <= end; y += 40) {
      await page.evaluate((to) => scrollTo({ top: to, behavior: "instant" }), y);
      await expect.poll(covered).toEqual([]);
    }
  });
