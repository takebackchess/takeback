import { test, expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";

// Newer screens at phone width, in English and Spanish (longer words): nothing spills sideways.

async function seed(page: Page) {
  await page.goto("/games");
  // the app creates its database on load; seeding before that would make an empty one
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const c = new Chess();
  const fens = [c.fen()];
  for (const san of ["e4", "e5", "f3"]) { c.move(san); fens.push(c.fen()); }
  await page.evaluate((fens) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes", "opportunities"], "readwrite");
      const day = 864e5, now = Date.now();
      const game = { source: "pgn", white: "Magnus Carlsen-Longname", black: "Hikaru Nakamura-Longname", userColor: "white", result: "1-0", pgn: "", importedAt: 0, analysis: "done" };
      tx.objectStore("games").put({ ...game, id: "new", date: now - day });
      tx.objectStore("games").put({ ...game, id: "old", date: now - 2 * day, result: "0-1" });
      ["e4", "e5", "f3"].forEach((san, i) => {
        const uci = ["e2e4", "e7e5", "f2f3"][i];
        for (const gameId of ["new", "old"])
          tx.objectStore("moves").put({ gameId, ply: i + 1, fen: fens[i], san, uci, winBefore: 50, winAfter: i === 2 ? 30 : 50,
            bestUci: i === 2 ? "g1f3" : uci, gap: i === 2 ? 20 : 0, score: { cp: 0 }, cls: i === 2 ? "mistake" : "good" });
      });
      tx.objectStore("mistakes").put({ id: "new:3", gameId: "new", ply: 3, fen: fens[2], playedUci: "f2f3", tags: ["conversion"], winDrop: 20, phase: "opening", cls: "mistake" });
      for (let i = 0; i < 40; i++)
        tx.objectStore("opportunities").put({ gameId: `g${i}`, ply: 1, date: now - (40 - i) * day, phase: "middlegame", bad: true,
          available: ["missed_fork", "missed_pin", "hung_piece"], missed: [...(i % 2 ? ["missed_fork"] : []), ...(i % 5 === 0 ? ["missed_pin"] : [])] });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }), fens);
}

/** Elements of <main> whose box leaves the viewport sideways, unless a scrolling/clipping ancestor holds them. */
const spills = (page: Page) => page.evaluate(() => {
  const w = window.innerWidth;
  const held = (el: Element) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
      if (getComputedStyle(p).overflowX !== "visible") return true;
    return false;
  };
  return [...document.querySelectorAll("main *")].flatMap((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || (r.left >= -1 && r.right <= w + 1) || held(el)) return [];
    return [`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} [${Math.round(r.left)}..${Math.round(r.right)}] "${(el.textContent ?? "").trim().slice(0, 30)}"`];
  });
});

const SCREENS: [name: string, path: string, ready: (page: Page) => Promise<void>][] = [
  ["games", "/games", async (p) => { await expect(p.locator("tbody tr:has(td)")).toHaveCount(2); }],
  ["review", "/games/new?ply=3", async (p) => { await expect(p.getByTestId("review-actions").getByRole("link").first()).toBeVisible(); }],
  ["repertoire", "/puzzles/repertoire", async (p) => { await expect(p.getByTestId("rep-due")).toBeVisible(); }],
  ["critical", "/puzzles/critical", async (p) => { await expect(p.getByTestId("puzzle-status")).toBeVisible(); }],
  ["playout", "/puzzles/playout?id=new%3A3", async (p) => { await expect(p.getByRole("button").first()).toBeVisible(); }],
  ["plan", "/plan", async (p) => { await expect(p.getByTestId("plan-week")).toBeVisible(); }],
  ["due", "/due", async (p) => { await expect(p.getByTestId("due-count")).toBeVisible(); }],
  ["profile", "/profile", async (p) => { await expect(p.getByTestId("short-list")).toBeVisible(); }],
  ["profile-patterns", "/profile/patterns", async (p) => { await expect(p.getByRole("heading", { level: 2 }).first()).toBeVisible(); }],
  ["profile-thinking", "/profile/thinking", async (p) => { await expect(p.getByTestId("clock-split")).toBeVisible(); }],
  ["profile-openings", "/profile/openings", async (p) => { await expect(p.getByTestId("structures-section")).toBeVisible(); }],
  ["home", "/", async (p) => { await expect(p.locator("section[aria-labelledby]:visible").first()).toBeVisible(); }],
  ["settings", "/settings", async (p) => { await expect(p.getByRole("switch").or(p.getByRole("checkbox")).first()).toBeVisible(); }],
];

test.use({ viewport: { width: 375, height: 812 } });

for (const locale of ["en", "es"] as const) {
  test(`phone width, ${locale}: new screens fit the viewport`, async ({ page }) => {
    test.setTimeout(180_000);
    const none = { status: 404, headers: { "access-control-allow-origin": "*" }, body: "{}" };
    await page.route("**/lichess.org/api/**", (route) => route.fulfill(none));
    await page.route("**/en.wikibooks.org/**", (route) => route.fulfill({ ...none, status: 200, contentType: "application/json", body: '{"query":{"pages":{"-1":{"missing":""}}}}' }));
    await seed(page);
    const failures: string[] = [];
    for (const [name, path, ready] of SCREENS) {
      await page.goto(locale === "en" ? path : `/es${path === "/" ? "" : path}`);
      await ready(page);
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: `test-results/layout-new/${locale}-${name}.png`, fullPage: true });
      const { sw, w } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
      if (sw > w) failures.push(`${name}: page scrolls sideways (${sw} > ${w})`);
      for (const s of await spills(page)) failures.push(`${name}: ${s}`);
      // start alignment: the h1's text hugs the left edge
      const gap = await page.locator("main h1").first().evaluate((h) => {
        const r = document.createRange(); r.selectNodeContents(h);
        return r.getBoundingClientRect().left;
      });
      if (gap > 48) failures.push(`${name}: h1 is ${Math.round(gap)}px from the start edge`);
    }
    expect(failures).toEqual([]);
  });
}

test("phone width: the Index opens the grouped list, marks the page, and Escape closes it", async ({ page }) => {
  await page.goto("/settings");
  const nav = page.getByRole("navigation", { name: "Main" });
  const menu = nav.getByRole("button", { name: "Index" });
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Profile" })).toBeHidden();
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  // every link in reach without sideways scrolling, the current one marked and focused
  for (const name of ["Today", "Plan", "Games", "Weekly report", "Puzzles", "Profile", "Your repertoire", "Masters", "Import", "Settings", "Guide"]) {
    const box = (await nav.locator("#nav-index").getByRole("link", { name, exact: true }).boundingBox())!;
    expect(box.x + box.width, name).toBeLessThanOrEqual(375);
  }
  const current = nav.locator("#nav-index").getByRole("link", { name: "Settings" });
  await expect(current).toHaveAttribute("aria-current", "page");
  await expect(current).toBeFocused();
  await expect(nav.locator("#nav-index").getByText("Train", { exact: true })).toBeVisible(); // the group names
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeFocused();
  await expect(current).toBeHidden();
  // a link closes it on the way
  await menu.click();
  await nav.locator("#nav-index").getByRole("link", { name: "Profile" }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  // so does any other route change, such as going back
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("md and up: one line, and the Index opens every group, marks the page and closes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/games");
  const nav = page.locator("nav.site-nav");
  expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(59); // one 56px bar and its 3px line, no sidebar
  await expect(nav.getByRole("link", { name: "Takeback, home", exact: true })).toHaveAttribute("href", "/");
  const index = nav.getByRole("button", { name: "Index" });
  await expect(index).toHaveAttribute("aria-expanded", "false");
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Puzzles" })).toBeHidden();
  await index.click();
  await expect(index).toHaveAttribute("aria-expanded", "true");
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Puzzles" })).toBeVisible();
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Games", exact: true })).toHaveAttribute("aria-current", "page");
  // Escape closes it and focus goes back to its button; Enter opens it again
  await page.keyboard.press("Escape");
  await expect(index).toHaveAttribute("aria-expanded", "false");
  await expect(index).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(index).toHaveAttribute("aria-expanded", "true");
  // a press outside closes it (low on the page, clear of the sticky bar and its open Index)
  await page.mouse.click(640, 700);
  await expect(index).toHaveAttribute("aria-expanded", "false");
  // a link in it closes it on the way
  await index.click();
  await nav.locator("#nav-index").getByRole("link", { name: "Puzzles" }).click();
  await expect(page).toHaveURL(/\/puzzles$/);
  await expect(index).toHaveAttribute("aria-expanded", "false");
});

test("strong level: the side tools join Import under More; other levels keep them in their groups", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/settings");
  const nav = page.locator("nav.site-nav");
  const index = nav.getByRole("button", { name: "Index" });
  const group = (name: string) => nav.getByRole("group", { name }).getByRole("link").allTextContents();
  await index.click();
  expect(await group("Train")).toEqual(["Otto's week", "Due today", "Puzzles", "Play a bot", "Blindfold", "Memory"]);
  expect(await group("More")).toEqual(["Import", "Settings", "Set homework", "Chess words"]);
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Due today", exact: true })).toHaveAttribute("href", "/due");
  await page.keyboard.press("Escape");

  await page.getByRole("group", { name: "Your level" }).getByRole("radio", { name: "Strong player" }).check();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  await index.click();
  expect(await group("Train")).toEqual(["Due today", "Puzzles", "Play a bot"]);
  expect(await group("More")).toEqual(["Memory", "Blindfold", "Masters", "Otto's week", "Import", "Settings", "Set homework", "Chess words"]);
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
  // the deepest link marks the page: Your repertoire, not Puzzles
  await page.goto("/puzzles/repertoire");
  await index.click();
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Your repertoire" })).toHaveAttribute("aria-current", "page");
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Puzzles" })).not.toHaveAttribute("aria-current", "page");
  // the Index marks the plan too
  await page.goto("/plan");
  await index.click();
  await expect(nav.locator("#nav-index").getByRole("link", { name: "Plan", exact: true })).toHaveAttribute("aria-current", "page");
});
