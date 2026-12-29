import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { CHESSCOM_GAMES, LICHESS_GAMES } from "./helpers";

/** Wholly on the screen: nothing of it above, below or beside. */
const inView = (page: Page, what: ReturnType<Page["locator"]>) => expect.poll(async () => {
  const b = await what.boundingBox(), v = page.viewportSize()!;
  return !!b && b.y >= 0 && b.x >= 0 && b.y + b.height <= v.height && b.x + b.width <= v.width;
}, { timeout: 5000 }).toBe(true);
const answer = async (page: Page) => { // any legal move of the player's: right or wrong, it is a result
  await page.getByRole("button", { name: /Show (the )?solution/ }).first().click();
};

for (const [width, height] of [[390, 780], [844, 390], [1366, 768]])
  test(`a result that is not saved is said on the screen, and stays until saving works (288) ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/puzzles/rated");
    const said = page.getByRole("alert").filter({ hasText: "Couldn't save this: " });
    const board = page.locator("[data-puzzle-id]");
    const id = await board.getAttribute("data-puzzle-id");
    await page.evaluate(() => {
      const full = () => { throw new DOMException("full", "QuotaExceededError"); }, p = IDBObjectStore.prototype, kept = { put: p.put, add: p.add };
      p.put = full; p.add = full;
      (window as unknown as { mend: () => void }).mend = () => Object.assign(p, kept);
    });
    await answer(page);
    await expect(said).toContainText("Until saving works again");
    await inView(page, said);
    // neither the board nor the way on is under it
    const next = page.getByRole("button", { name: "Next puzzle" }), squares = page.locator("[data-puzzle-id] cg-board");
    const over = async (what: ReturnType<Page["locator"]>) => { const x = (await said.boundingBox())!, y = (await what.boundingBox())!; return x.x < y.x + y.width && y.x < x.x + x.width && x.y < y.y + y.height && y.y < x.y + x.height; };
    expect([await over(next), await over(squares)]).toEqual([false, false]);
    await next.click();
    await expect(board).not.toHaveAttribute("data-puzzle-id", id!);
    await inView(page, said);
    expect([await over(squares), await over(page.getByLabel("Your move"))]).toEqual([false, false]);
    await page.evaluate(() => (window as unknown as { mend: () => void }).mend());
    await answer(page);
    await expect(said).toHaveCount(0);
  });

for (const [site, field, button] of [["Lichess", "#li-user", "Import from Lichess"], ["Chess.com", "#cc-user", "Import from Chess.com"]])
  for (const why of ["unreachable", "not found"]) test(`an import that fails says so on the screen (287) ${site}, ${why}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    const no = (r: import("@playwright/test").Route) => (why === "unreachable" ? r.abort() : r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, json: { error: "notFound" } }));
    await page.route(LICHESS_GAMES, no);
    await page.route(CHESSCOM_GAMES, no);
    await page.goto("/import");
    await page.locator(field).fill("sam_plays");
    const send = page.getByRole("button", { name: button });
    await send.evaluate((b) => b.scrollIntoView({ block: "end" }));
    await send.click();
    await expect(send).toBeEnabled();
    const said = page.getByTestId("import-status");
    await expect(said).not.toBeEmpty();
    await inView(page, said);
    // not under the bar, once the page has stopped gliding there
    await expect.poll(async () => (await said.boundingBox())!.y - (await page.locator(".site-nav").boundingBox())!.height).toBeGreaterThanOrEqual(0);
  });

test("resigning asks first, and a no leaves the game and the focus where they were (294)", async ({ page }) => {
  await page.goto("/openings/play");
  await page.getByRole("button", { name: "Start" }).click();
  const resign = page.getByRole("button", { name: "Resign" });
  let asked = "";
  page.once("dialog", (d) => { asked = d.message(); void d.dismiss(); });
  await resign.focus();
  await page.keyboard.press("Enter");
  expect(asked).toBe("Resign this game?");
  await expect(resign).toBeFocused();
  await expect(page.getByTestId("play-result")).toHaveCount(0);
  page.once("dialog", (d) => d.accept());
  await resign.click();
  await expect(page.getByTestId("play-result")).toHaveText("You resigned.");
});

test.describe("a line that hangs", () => {
  test.use({ serviceWorkers: "allow" });
  test("a game not opened before opens from this device, by its address and by a link (289)", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    let hangs = false;
    const to = new URL(baseURL!);
    const proxy = http.createServer((req, res) => {
      if (hangs) return;
      req.pipe(http.request({ host: to.hostname, port: to.port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode!, r.headers); r.pipe(res); }).on("error", () => res.destroy()));
    }).listen(0);
    const at = `http://localhost:${(proxy.address() as AddressInfo).port}`;
    try {
      await page.goto(`${at}/games`);
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();
      await expect.poll(() => page.evaluate(async () => !!navigator.serviceWorker.controller && !!(await caches.match("/games/_", { ignoreVary: true })))).toBe(true);
      await page.evaluate(() => new Promise<void>((res, rej) => {
        const open = indexedDB.open("blindspot");
        open.onerror = () => rej(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("games", "readwrite");
          for (const id of ["one", "two"]) tx.objectStore("games").put({ id, source: "pgn", pgn: "", importedAt: 0, analysis: "error", error: `seeded ${id}`, white: `Alice ${id}`, black: "me", userColor: "black", result: "1-0", speed: "rapid", date: Date.now() });
          tx.oncomplete = () => { open.result.close(); res(); };
          tx.onerror = () => rej(tx.error);
        };
      }));
      hangs = true;
      const start = Date.now();
      await page.goto(`${at}/games/one`, { waitUntil: "commit" });
      await expect(page.getByText("Analysis failed: seeded one.")).toBeVisible({ timeout: 15_000 });
      expect(Date.now() - start).toBeLessThan(9000);
      await page.goto(`${at}/games`, { waitUntil: "commit" });
      await page.locator('a[href$="/games/two"]:visible').first().click();
      await expect(page.getByText("Analysis failed: seeded two.")).toBeVisible({ timeout: 15_000 });
    } finally { proxy.closeAllConnections(); proxy.close(); }
  });
});

test("the first puzzle of someone who knows only the moves is one move long and among the easiest (290)", async ({ page }) => {
  await page.goto("/more");
  await page.getByRole("link", { name: "Never played online? Start here" }).click(); // takes them for a beginner
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  for (let i = 0; i < 5; i++) {
    await page.goto("/puzzles/rated");
    const id = await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id");
    const p = await page.evaluate(async (x) => ((await (await fetch("/puzzles/mix/300.json")).json()) as [string, string, string][]).find((t) => t[0] === x), id);
    expect(p, "from the lowest band").toBeTruthy();
    expect(p![2].split(" ")).toHaveLength(2);
  }
});
