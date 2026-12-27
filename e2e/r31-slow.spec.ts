import { expect, test, type Page } from "@playwright/test";

/** The page's scripts come this late: what is typed and sent before is held until then. */
async function lateScripts(page: Page, ms: number) {
  await page.route("**/_next/static/chunks/**", async (route) => { await new Promise((ok) => setTimeout(ok, ms)); await route.continue().catch(() => {}); });
}
const PGN = '[Event "Early"]\n[White "ana"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0\n';

test("a name sent before the page works stays in its box, and is looked up once it does (262)", async ({ page }) => {
  await lateScripts(page, 2500);
  let asked = "";
  await page.route("**/api/{lichess,chesscom}/**", (route) => { asked = route.request().url(); return route.fulfill({ status: 404, json: { error: "notFound" } }); });
  await page.route("https://lichess.org/**", (route) => { asked = route.request().url(); return route.fulfill({ status: 404, body: "" }); });
  await page.goto("/more", { waitUntil: "commit" });
  const box = page.locator('input[name="name"]');
  await box.fill("sam_plays");
  await box.press("Enter");
  await expect(box).toHaveValue("sam_plays");
  await expect.poll(() => asked, { timeout: 15_000 }).toContain("sam_plays");
  expect(new URL(page.url()).search).toBe("");
});

test("a game pasted before the page works is brought in, and never goes into the address (262)", async ({ page }) => {
  await lateScripts(page, 2500);
  const sent: string[] = [];
  page.on("request", (r) => { if (/Early|pgn=/.test(decodeURIComponent(r.url()) + (r.postData() ?? ""))) sent.push(r.url()); });
  await page.goto("/import", { waitUntil: "commit" });
  await page.locator("#pgn-text").fill(PGN);
  await page.locator("form", { has: page.locator("#pgn-text") }).locator('button[type="submit"]').first().click();
  await expect.poll(() => page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === "blindspot")) return 0;
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("blindspot"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    try { return await new Promise<number>((ok) => { const r = db.transaction("games").objectStore("games").count(); r.onsuccess = () => ok(r.result); }); } finally { db.close(); }
  }), { timeout: 15_000 }).toBe(1);
  expect(sent).toEqual([]);
});

test("coming back to Import does not import again (279)", async ({ page }) => {
  const asked: string[] = [];
  await page.route(/\/api\/lichess\/|lichess\.org\//, (route) => { asked.push(route.request().url()); return route.fulfill({ status: 404, json: { error: "notFound" } }); });
  await page.goto("/import");
  await page.locator("#li-user").fill("sam_plays");
  const send = page.locator("form", { has: page.locator("#li-user") }).locator('button[type="submit"]').first();
  await send.click();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await expect(send).toBeEnabled();
  const before = asked.length;
  for (let i = 0; i < 2; i++) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Puzzles" }).first().click();
    await expect(page).toHaveURL(/\/puzzles$/);
    await page.goBack();
    await expect(page.locator("#li-user")).toBeVisible();
    await page.locator("#li-user").fill("other_name");
    await page.waitForTimeout(700);
  }
  expect(asked.length).toBe(before);
});

test.describe("offline copy", () => {
  test.use({ serviceWorkers: "allow" });
  test("pages a cut-off first visit left out are fetched on the next one (263)", async ({ page, context }) => {
    await page.goto("/puzzles/rated");
    await page.evaluate(() => navigator.serviceWorker.ready);
    const saved = (p: string) => page.evaluate(async (u) => !!(await caches.match(u, { ignoreVary: true })), p);
    await expect.poll(() => saved("/memory"), { timeout: 20_000 }).toBe(true);
    await page.evaluate(async () => { for (const n of await caches.keys()) for (const u of ["/memory", "/settings"]) await (await caches.open(n)).delete(u, { ignoreVary: true }); });
    expect(await saved("/memory")).toBe(false);
    const cdp = await context.newCDPSession(page);
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.stopAllWorkers"); // as a browser does with one left alone
    await page.goto("/learn");
    await expect.poll(async () => [await saved("/memory"), await saved("/settings")], { timeout: 20_000 }).toEqual([true, true]);
  });
});

test("a first week that is over does not begin again with the first bot game (265)", async ({ page }) => {
  await page.goto("/more");
  await expect(page.locator('input[name="name"]')).toBeVisible();
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0); // opened before the app has made it, it would be an empty one
  const put = (store: string, rows: object[]) => page.evaluate(async ([name, list]) => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("blindspot"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const tx = db.transaction(name as string, "readwrite");
    for (const row of list as object[]) tx.objectStore(name as string).put(row);
    await new Promise((ok) => { tx.oncomplete = ok; });
    db.close();
  }, [store, rows] as const);
  const steps = ["games", "due", "lesson", "focus", "opening", "masters", "blindfold"]; // those that read games go with the first one
  await put("settings", steps.map((id) => ({ key: `guide:${id}`, value: "skipped" })));
  const over = () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open("blindspot"); r.onsuccess = () => ok(r.result); });
    try { return await new Promise((ok) => { const r = db.transaction("settings").objectStore("settings").get("firstWeekHidden"); r.onsuccess = () => ok(r.result?.value); }); } finally { db.close(); }
  });
  await page.evaluate(() => localStorage.setItem("blindspot:returning", "1"));
  await page.goto("/");
  await expect.poll(over).toBe(true);
});

test("the analysis is read out once a game, and at its end (259)", async ({ page }) => {
  await page.addInitScript(() => {
    const heard: string[] = []; Object.assign(window, { heard });
    // what a screen reader is told: changes inside a status that was there before
    new MutationObserver((l) => { for (const m of l) { const s = (m.target.nodeType === 1 ? m.target as Element : m.target.parentElement)?.closest('nav [role="status"], header [role="status"]'); if (s?.textContent) heard.push(s.textContent); } })
      .observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto("/import");
  await page.locator("#pgn-text").fill('[White "ana"]\n[Black "bob"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1\n');
  await page.locator("form", { has: page.locator("#pgn-text") }).locator('button[type="submit"]').first().click();
  const heard = () => page.evaluate(() => [...new Set((window as unknown as { heard: string[] }).heard)]);
  await expect.poll(async () => (await heard()).at(-1), { timeout: 60_000 }).toBe("The analysis is finished.");
  expect((await heard()).filter((x) => x.includes("%"))).toEqual([]);
});
