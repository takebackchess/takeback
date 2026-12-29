import { expect, test, type Page } from "@playwright/test";

// Round 28, layout: the games list a hundred at a time, tables and title cards that stay in their boxes, high contrast.

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
/** Whether an element's box ends inside the box of the closest `outer` around it. */
const inside = (page: Page, inner: string, outer: string) => page.locator(inner).first().evaluate((el, sel) => {
  const a = el.getBoundingClientRect(), b = el.closest(sel)!.getBoundingClientRect();
  return a.left >= b.left - 1 && a.right <= b.right + 1;
}, outer);

/** `blitz` newer and `rapid` older analysed games, each turned on 28...Qxd5+, in the last days of December. */
async function seed(page: Page, blitz: number, rapid: number) {
  await page.goto("/settings"); // creates the database
  await page.waitForLoadState("networkidle");
  await page.evaluate(([b, r]) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "opportunities"], "readwrite");
      const newest = Date.UTC(2025, 11, 24, 12);
      for (let i = 0; i < b + r; i++) {
        const id = `g${i}`, date = newest - i * 36e5;
        tx.objectStore("games").put({ id, source: "lichess", white: `opponent${i}`, black: "me", userColor: i % 2 ? "white" : "black", result: "1-0",
          speed: i < b ? "blitz" : "rapid", date, pgn: '[TimeControl "300+0"]\n\n*', timeControl: "300+0", importedAt: date, analysis: "done", accuracy: { white: 80, black: 70, v: 2 } });
        const move = { gameId: id, fen: "3qk3/8/8/3P4/8/8/3K4/8 b - - 0 28", san: "Qxd5+", uci: "d8d5" };
        tx.objectStore("moves").put({ ...move, ply: 54, clockMs: 200_000 });
        tx.objectStore("moves").put({ ...move, ply: 55, fen: move.fen.replace(" b ", " w "), clockMs: 200_000 });
        tx.objectStore("moves").put({ ...move, ply: 56, clockMs: 100_000, cls: "blunder", winBefore: 90, winAfter: 10 });
        tx.objectStore("opportunities").put({ gameId: id, ply: 56, date, phase: "middlegame", bad: true, available: ["back_rank"], missed: i % 2 ? ["back_rank"] : [] });
      }
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), [blitz, rapid]);
}

test("the games list draws the newest hundred, and a group's next ones where its button stood (131)", async ({ page }) => {
  await seed(page, 90, 40);
  await page.goto("/games");
  const rows = page.locator("tbody tr[data-analysis]");
  await expect(rows).toHaveCount(100);
  await expect(page.locator("h1")).toContainText("130 games"); // the counts are of all of them
  const rapid = page.getByTestId("games-group").filter({ hasText: "rapid" });
  await expect(rapid.locator("tr[data-analysis]")).toHaveCount(10);
  await expect(rapid.locator("tr[data-analysis] td").first()).toHaveText("40");
  await page.getByTestId("games-more").focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(130);
  await expect(page.getByTestId("games-more")).toHaveCount(0);
  await expect(rapid.locator("tr[data-analysis]").nth(10).getByRole("link")).toBeFocused();
  // a filter looks at all of them
  await page.goto("/games?speed=rapid");
  await expect(rows).toHaveCount(40);
});

test("the games table stays in its frame on a phone, a German date on two lines at most (128, 191)", async ({ page }) => {
  await seed(page, 6, 0);
  for (const [lang, width] of [["", 320], ["/de", 320], ["/de", 360], ["/de", 390], ["/ru", 360], ["/es", 360]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${lang}/games`);
    await expect(page.locator("tbody tr[data-analysis]")).toHaveCount(6);
    expect(await fits(page), `${lang} ${width}`).toBeLessThanOrEqual(0);
    if (lang === "/de" && width === 390) expect(await page.locator("tbody tr[data-analysis] td:last-child").first().evaluate((d) => {
      const r = document.createRange();
      r.selectNodeContents(d);
      return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    })).toBeLessThanOrEqual(2);
  }
});

test("the overview's tables stay in their boxes (191)", async ({ page }) => {
  await seed(page, 24, 0);
  for (const [lang, width] of [["/de", 360], ["/de", 390], ["/ru", 360], ["", 640], ["/de", 768]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${lang}/overview`);
    for (const id of ["overview-spots", "overview-recent"]) {
      await expect(page.getByTestId(id).locator("tbody th").first()).toBeVisible();
      expect(await inside(page, `[data-testid=${id}]`, "section"), `${lang} ${width} ${id}`).toBe(true);
    }
    expect(await fits(page), `${lang} ${width}`).toBeLessThanOrEqual(0);
  }
});

test("the longest titles and the pattern names fit the narrowest phone (235, 237)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const path of ["/de/settings", "/de/prep", "/ru/settings"]) {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    expect(await fits(page), path).toBeLessThanOrEqual(0);
  }
  await seed(page, 24, 0);
  await page.goto("/overview");
  const name = page.getByTestId("overview-spots").locator("tbody th").first();
  await expect(name).toBeVisible();
  expect(await name.evaluate((x) => x.getBoundingClientRect().width)).toBeGreaterThan(70);
});

test("the report's table stays in its frame on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const lang of ["", "/de", "/es", "/ru"]) {
    await page.goto(`${lang}/report`);
    const table = page.locator("main table").first();
    await expect(table).toBeVisible();
    expect(await table.evaluate((x) => x.parentElement!.scrollWidth - x.parentElement!.clientWidth), lang).toBeLessThanOrEqual(0);
  }
});

test("the weekly report fits a tablet, its buttons clear of the title, also with a status (132)", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const [path, width] of [["/report", 640], ["/report", 683], ["/de/report", 640], ["/ru/report", 768], ["/de/report", 360]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    const copy = page.locator("header button").nth(1);
    await copy.click();
    await expect(page.getByTestId("report-status")).not.toBeEmpty();
    expect(await fits(page), `${path} ${width}`).toBeLessThanOrEqual(0);
    const apart = await page.locator("main header").evaluate((h) => {
      const range = document.createRange();
      range.selectNodeContents(h.querySelector("h1")!);
      const t = range.getBoundingClientRect(), b = h.querySelector("button")!.getBoundingClientRect();
      return t.bottom <= b.top + 1 || t.right <= b.left;
    });
    expect(apart, `${path} ${width}`).toBe(true);
  }
});

test("a phone's profile strip shows that it goes on, until its last tab (127)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/de/profile");
  const strip = page.getByRole("navigation", { name: "Bereiche des Profils" }).locator("ul");
  const arrow = strip.locator('li[aria-hidden="true"]');
  const top = () => arrow.evaluate((el) => {
    const r = el.getBoundingClientRect(), over = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { atEdge: Math.abs(r.right - el.parentElement!.getBoundingClientRect().right) < 1.5, covered: over.some((x) => x.matches('a[href$="/report"]')) };
  });
  expect(await top()).toEqual({ atEdge: true, covered: false });
  await strip.evaluate((ul) => ul.scrollTo(ul.scrollWidth, 0));
  expect((await top()).covered).toBe(true);
});

test("the plan's five times stand three and two, never one alone (192)", async ({ page }) => {
  for (const [path, width] of [["/plan", 1366], ["/de/plan", 1366], ["/plan", 390], ["/de/plan", 375]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    const cells = page.getByTestId("plan-adjust").getByRole("radio").filter({ hasText: /min/i });
    await expect(cells).toHaveCount(5);
    const tops = await cells.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops.slice(0, 3)).size, path).toBe(1);
    expect(tops[4], path).toBe(tops[3]);
  }
});

test("high contrast shows the squares, the chosen option and your colour (107, 193, 194)", async ({ page }) => {
  await seed(page, 2, 0);
  await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
  await page.goto("/plan");
  const bg = (checked: boolean) => page.getByRole("radiogroup", { name: "Time today" }).locator(`[aria-checked="${checked}"]`).first().evaluate((e) => getComputedStyle(e).backgroundColor);
  await expect.poll(async () => (await bg(true)) !== (await bg(false))).toBe(true);
  await page.goto("/games");
  const mark = (name: string) => page.locator("tbody").getByRole("img", { name, exact: true }).first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await mark("White")).not.toBe(await mark("Black"));
  // the drill boards (blindfold, memory) paint their own squares inside a .board-frame
  expect(await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement("div")), square = frame.appendChild(document.createElement("div"));
    frame.className = "board-frame";
    square.style.background = "rgb(1, 2, 3)";
    return getComputedStyle(square).backgroundColor;
  })).toBe("rgb(1, 2, 3)");
});

test("a lesson's moves carry the page language's letters under the figurines (202)", async ({ page }) => {
  await seed(page, 1, 0);
  for (const [lang, letter] of [["", "Q"], ["/de", "D"], ["/es", "D"], ["/ru", "Ф"]] as const) {
    await page.goto(`${lang}/games`);
    await expect(page.locator("h1 .fig-Q")).toHaveText(letter);
    await expect(page.locator("tbody").getByRole("link")).toHaveAccessibleName(new RegExp(`28\\.\\.\\.${letter}xd5`));
  }
});
