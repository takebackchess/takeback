import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "allow" });

// Waits until the worker is active and controls this page (it claims clients on activate).
async function controlled(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test("manifest and icons are served", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.name).toBe("Takeback");
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(["192x192", "512x512", "512x512"]);
  for (const icon of m.icons) {
    const img = await request.get(icon.src);
    expect(img.ok()).toBe(true);
    expect(img.headers()["content-type"]).toBe("image/png");
  }
  expect((await request.get("/apple-icon")).headers()["content-type"]).toBe("image/png");
});

test("online navigations come from the network, offline from the cache, still isolated", async ({ page, context }) => {
  await page.goto("/puzzles/rated");
  await controlled(page);

  // Network first: an online reload is fetched by the worker from the server, not the cache.
  const online = await page.reload();
  expect(online?.status()).toBe(200);
  expect(online?.fromServiceWorker()).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Rated puzzles" })).toBeVisible();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  // A route never visited falls back to /offline.
  await page.goto("/masters");
  await expect(page.getByText("You're offline. Puzzles you kept for offline use still work.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to puzzles" })).toHaveAttribute("href", "/puzzles");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await context.setOffline(false);
});

// The worker fetches shards itself, which page.route can't see, so this uses the real public/puzzles files.
test("puzzles kept for offline use play offline, and can be removed", async ({ page, context }) => {
  const offline = page.getByRole("region", { name: "Offline" });
  await page.goto("/puzzles");
  await controlled(page);
  await expect(offline.getByRole("status")).toHaveText("No puzzles saved for offline use.");
  await expect(offline.getByText(/About \d+\.\d MB to download \(7 of 7 files\)/)).toBeVisible();

  await page.getByRole("button", { name: "Keep puzzles for offline use" }).click();
  await expect(offline.getByRole("status")).toHaveText(/Saved 7 of 7 files \(\d+\.\d MB\)/);

  await context.setOffline(true);
  await page.goto("/puzzles/rated");
  await expect(page.locator("[data-puzzle-id]")).toBeVisible();
  await context.setOffline(false);

  await page.goto("/puzzles");
  await page.getByRole("button", { name: "Remove offline puzzles" }).click();
  await expect(offline.getByRole("status")).toHaveText("No puzzles saved for offline use.");
});

// A run starts 500 below your rating, so those files are kept too.
test("Storm and Race start offline from kept puzzles, for a club player", async ({ page, context }) => {
  await page.goto("/");
  await controlled(page);
  await page.getByRole("radio", { name: "Club or online" }).click();
  await page.goto("/puzzles");
  await page.getByRole("button", { name: "Keep puzzles for offline use" }).click();
  await expect(page.getByRole("region", { name: "Offline" }).getByRole("status")).toHaveText(/Saved 9 of 9 files/);
  await context.setOffline(true);
  for (const run of ["storm", "race"]) {
    await page.goto(`/puzzles/${run}`);
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.locator("[data-puzzle-id]")).toBeVisible();
  }
  await context.setOffline(false);
});

// /memory loads its board with next/dynamic: those chunks are named only by other chunks, never by the page.
test("a memory run starts offline from a page visited online, board and all", async ({ page, context }) => {
  await page.goto("/memory");
  await controlled(page);

  await context.setOffline(true);
  await page.reload();
  await page.getByRole("radio", { name: "Real positions" }).check();
  await page.getByLabel("Pieces", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("study-board").locator("cg-board")).toBeVisible();
  await context.setOffline(false);
});

// The worker precaches these at install, in the language of the page that registered it, so they open offline without
// an online visit of their own.
const LOCAL_ONLY = ["/report", "/prep", "/puzzles/judge", "/puzzles/repertoire", "/puzzles/critical", "/puzzles/playout", "/plan"];
const OFFLINE_TITLE = { en: "Offline", es: "Sin conexión" };
const PREP_OFFLINE = { en: "You're offline; prep needs to read the opponent's games.", es: "Estás sin conexión; la preparación necesita leer las partidas del rival." };
const BUILD = { en: "Build the sheet", es: "Crear la ficha" };

for (const locale of ["en", "es"] as const) {
  test(`local-only pages open offline after one online visit (${locale})`, async ({ page, context }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const at = (p: string) => (locale === "en" ? p : `/${locale}${p}`);
    await page.goto(at("/"));
    await controlled(page);

    await context.setOffline(true);
    for (const p of LOCAL_ONLY) {
      await page.goto(at(p));
      const h1 = page.getByRole("heading", { level: 1 });
      await expect(h1, p).toBeVisible();
      await expect(h1, p).not.toHaveText(OFFLINE_TITLE[locale]);
    }
    await page.goto(at("/prep"));
    await expect(page.getByRole("status").filter({ hasText: PREP_OFFLINE[locale] })).toBeVisible();
    await expect(page.getByRole("button", { name: BUILD[locale] })).toBeDisabled();
    await context.setOffline(false);
    expect(errors).toEqual([]);
  });
}

// /games/[id] is drawn from IndexedDB: offline, one cached shell serves every game, and the page reads the id from the address.
test("the game list and a game never opened online work offline", async ({ page, context }) => {
  await page.goto("/games");
  await controlled(page);
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("games", "readwrite");
      tx.objectStore("games").put({ id: "offline-game", source: "pgn", pgn: "", importedAt: 0, analysis: "error", error: "seeded", white: "Alice", black: "me", userColor: "black", result: "1-0", speed: "rapid", date: Date.now() });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
    open.onerror = () => rej(open.error);
  }));

  await context.setOffline(true);
  await page.goto("/games");
  await expect(page.getByRole("heading", { name: "1 game.", level: 1 })).toBeVisible();
  await expect(page.getByText("Alice")).toBeVisible();
  await page.goto("/games/offline-game");
  await expect(page.getByText("Analysis failed: seeded.")).toBeVisible();
  await expect(page).toHaveURL(/\/games\/offline-game$/);
  await context.setOffline(false);
});

test("the offline page lists what works without a connection", async ({ page }) => {
  await page.goto("/offline");
  const works = page.getByRole("region", { name: "Works offline" });
  await expect(works.getByRole("listitem")).toHaveCount(5);
  await expect(works.getByText(/^Needs a connection:/)).toBeVisible();
});
