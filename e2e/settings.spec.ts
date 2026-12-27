import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { importFixture, navLink } from "./helpers";

test("usernames saved on /settings pre-fill /import; depth is clamped", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(await navLink(page, "Main", "Settings")).toHaveAttribute("aria-current", "page");
  // no AUTH_SECRET or store in the test server: the account section says so instead of offering a sign-in
  await expect(page.getByRole("region", { name: "Account", exact: true })).toContainText("Accounts are not set up on this server yet");
  expect((await page.request.get("/api/auth/session")).ok()).toBe(true);
  expect((await page.request.get("/api/sync")).status()).toBe(503);
  const prefs = page.getByRole("region", { name: "Accounts and analysis" });
  await expect(prefs.getByLabel("Analysis depth")).toHaveValue("14");
  await prefs.getByLabel("Lichess username").fill("DrNykterstein");
  await prefs.getByLabel("Chess.com username").fill("hikaru");
  await expect(prefs.getByRole("status")).toHaveText("Settings saved."); // stored as typed: no save button
  // a level that moves the depth shows the new one in the field and says so
  await page.getByRole("radio", { name: "Strong player" }).check();
  await expect(prefs.getByLabel("Analysis depth")).toHaveValue("18");
  await expect(prefs.getByRole("status")).toHaveText("Analysis depth is now 18, the one your level uses.");
  // a depth out of range becomes the nearest allowed one, and the line says so
  const depth = prefs.getByLabel("Analysis depth");
  await depth.fill("99");
  await depth.blur();
  await expect(depth).toHaveValue("20");
  await expect(prefs.getByRole("status")).toHaveText("Analysis depth is 20: it takes a whole number from 10 to 20.");
  // a name Chess.com can't have is flagged and not saved
  const cc = prefs.getByLabel("Chess.com username");
  await cc.fill("bad name with spaces!!");
  await cc.blur();
  await expect(cc).toHaveAttribute("aria-invalid", "true");
  await expect(prefs.getByRole("alert")).toHaveText("A Chess.com username is 3 to 25 letters, digits, _ or -. This one is not saved.");

  await page.goto("/import");
  await expect(page.getByLabel("Lichess username")).toHaveValue("DrNykterstein");
  await expect(page.getByLabel("Chess.com username")).toHaveValue("hikaru");
});

// The choice is saved to IndexedDB after the click; a reload before that would read the old value back.
const storedTheme = (page: import("@playwright/test").Page) => page.evaluate(() => new Promise<unknown>((res) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => {
    const get = open.result.transaction("settings").objectStore("settings").get("theme");
    get.onsuccess = () => { res(get.result?.value); open.result.close(); };
  };
}));

test("colour theme: dark is applied before paint after a reload, without hydration errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" || /hydrat/i.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/settings");
  const theme = page.getByRole("group", { name: "Colour theme" });
  await expect(theme.getByLabel("Same as this device")).toBeChecked();
  await theme.getByLabel("Dark").check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => storedTheme(page)).toBe("dark");

  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--paper").trim())).toBe("#0c1226");
  await page.waitForLoadState("networkidle");
  await expect(theme.getByLabel("Dark")).toBeChecked();

  await theme.getByLabel("Light").check();
  await expect.poll(() => storedTheme(page)).toBe("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--paper").trim())).toMatch(/^#(fff|ffffff)$/); // each build writes white its own way

  await page.waitForLoadState("networkidle");
  await theme.getByLabel("Same as this device").check();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/);
  expect(errors).toEqual([]);
});

test("board colours and coordinates are applied before paint after a reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/settings");
  const sqDark = () => page.evaluate(() => getComputedStyle(document.querySelector("html")!).getPropertyValue("--sq-dark").trim());
  const book = await sqDark();
  const board = page.getByRole("group", { name: "Board" });
  await expect(board.getByLabel("Book", { exact: true })).toBeChecked();
  await board.getByLabel("Slate").check();
  await page.getByLabel("Show coordinates").uncheck();
  await expect(page.locator("html")).toHaveAttribute("data-board", "slate");
  // The stored copy wins on load, so wait for both writes before reloading.
  await expect.poll(() => page.evaluate(() => new Promise((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("settings"), s = tx.objectStore("settings"), out: unknown[] = [];
      for (const k of ["board", "coords"]) s.get(k).onsuccess = (e) => out.push((e.target as IDBRequest).result?.value);
      tx.oncomplete = () => { open.result.close(); res(out); };
    };
  }))).toEqual(["slate", false]);

  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await page.evaluate(() => [document.documentElement.dataset.board, document.documentElement.dataset.coords])).toEqual(["slate", "off"]);
  expect(await sqDark()).not.toBe(book);
  await page.waitForLoadState("networkidle");
  await expect(board.getByLabel("Slate")).toBeChecked();
  await expect(page.getByLabel("Show coordinates")).not.toBeChecked();

  // The home page's board picks the colours up and hides its coordinates.
  await page.goto("/more");
  await expect(page.locator(".c-board cg-board piece").first()).toBeVisible();
  // the board paints its dark colour underneath and lays the light squares over it (app/globals.css)
  expect(await page.locator(".c-board cg-board").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(93, 109, 126)");
  await expect(page.locator(".c-board .cg-wrap coords").first()).toBeHidden();
});

test("backup: download, then restore into an empty browser", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await importFixture(page);
  await page.goto("/settings");
  await page.getByLabel("Lichess API token").fill("lip_secret_token");
  await page.getByRole("button", { name: "Save token" }).click();
  await expect(page.getByRole("region", { name: "Lichess token" }).getByRole("status")).toHaveText("Token saved.");

  const backup = page.getByRole("region", { name: "Backup" });
  const [download] = await Promise.all([page.waitForEvent("download"), backup.getByRole("button", { name: "Download a backup" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^takeback-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = await download.path();
  const text = readFileSync(file, "utf8");
  const json = JSON.parse(text);
  expect(json.app).toBe("blindspot");
  expect(json.tables.games).toHaveLength(2);
  expect(text).not.toContain("lichessToken");
  expect(text).not.toContain("lip_secret_token");

  // A fresh context is a cleared browser.
  const fresh = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: "block" });
  const other = await fresh.newPage();
  await other.goto("/games");
  await expect(other.locator("tbody tr:has(td)")).toHaveCount(0);
  await other.goto("/settings");
  const restore = other.getByRole("region", { name: "Backup" });

  // Not a backup: rejected, nothing to confirm.
  await restore.getByLabel("Restore from a backup").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"app":"other"}') });
  await expect(restore.getByRole("status")).toHaveText("This file isn't a Takeback backup. Nothing was changed.");

  await restore.getByLabel("Restore from a backup").setInputFiles(file);
  const table = restore.getByRole("table", { name: "What the restore replaces" });
  await expect(table.getByRole("row", { name: /^Games 0 2$/ })).toBeVisible();
  await restore.getByRole("button", { name: "Replace my data" }).click();
  await expect(restore.getByRole("status")).toHaveText("Backup restored.");
  await other.goto("/games");
  await expect(other.locator("tbody tr:has(td)")).toHaveCount(2);
  await fresh.close();
});

test("/about lists the method, sources and licences, linked from the footer", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "About" }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole("heading", { level: 1, name: "About Takeback" })).toBeVisible();
  const licences = page.getByRole("region", { name: "Licences" });
  for (const s of ["GPL-3.0", "source code", "Stockfish", "chessground", "CC0"]) await expect(licences).toContainText(s);
  await expect(page.getByRole("region", { name: "Data sources" })).toContainText("Wikipedia");
  // where your data goes: one row per place, the hosting named, the synced copy plainly not end-to-end encrypted
  const where = page.getByRole("region", { name: "Where your data goes" });
  await expect(where).toContainText("not end-to-end encrypted");
  const table = where.getByRole("table", { name: "What goes where, who can read it, and for how long" });
  await expect(table.getByRole("rowheader")).toHaveCount(11);
  await expect(table.getByRole("row", { name: /your synced copy/ })).toContainText("Until you delete it in Settings");
  await expect(table.getByRole("row", { name: /sign-in key/ })).toContainText("At most 90 days");
  await expect(table).toContainText("Upstash Redis");
  await expect(table).toContainText("daily totals");
  await page.goto("/ru/about");
  await expect(page.getByRole("heading", { level: 1, name: "О проекте" })).toBeVisible();
});

test("settings and import link to where your data goes; home warns about 10+ games never backed up", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("main").getByRole("link", { name: "where your data goes" })).toHaveAttribute("href", "/about#where-h");
  await page.goto("/import");
  await expect(page.getByRole("main").getByRole("link", { name: "where your data goes" })).toHaveAttribute("href", "/about#where-h");
  await expect(page.getByTestId("data-notice")).toHaveCount(0); // home and plan only
  // ten games, no backup or sync: the line on the home page names the fix
  await page.evaluate(() => new Promise<void>((res) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("games", "readwrite");
      for (let i = 0; i < 10; i++) tx.objectStore("games").put({ id: `pgn:${i}`, source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: i, pgn: "1. e4 *", importedAt: 0, analysis: "done" });
      tx.oncomplete = () => { open.result.close(); res(); };
    };
  }));
  await page.goto("/");
  const notice = page.getByTestId("data-notice");
  await expect(notice).toContainText("Your 10 games have had no backup or sync for over two weeks. Download a backup"); // imported long ago
  await expect(notice.getByRole("link", { name: "Download a backup" })).toHaveAttribute("href", "/settings#backup-h");
  // "Not now" hides the reminder for a week, across visits
  await notice.getByRole("button", { name: "Not now" }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByTestId("data-notice")).toHaveCount(0);
  // a failed sync says why instead, and can't be put off
  await page.evaluate(() => localStorage.setItem("blindspot:syncResult", JSON.stringify({ at: new Date().toISOString(), error: "signin" })));
  await page.goto("/plan");
  await expect(page.getByTestId("data-notice")).toContainText("your sign-in ended");
  await expect(page.getByTestId("data-notice").getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/api/auth/lichess?back=%2Fplan");
  await expect(page.getByTestId("data-notice").getByRole("button")).toHaveCount(0); // no "Not now"
});

test("a token that can't be saved shows a plain message, no IndexedDB detail", async ({ page }) => {
  await page.goto("/settings");
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException("IDB detail: quota exceeded on store settings", "QuotaExceededError"); };
  });
  await page.getByLabel("Lichess API token").fill("lip_x");
  await page.getByRole("button", { name: "Save token" }).click();
  await expect(page.getByRole("region", { name: "Lichess token" }).getByRole("status")).toHaveText("Couldn't update the token. Please try again.");
});

test("deleting this device's data asks the account first, and promises only what it has", async ({ page }) => {
  await page.route("**/api/auth/session", (r) => r.fulfill({ json: { available: true, user: { id: "tester", name: "tester" } } }));
  let server: string | null = null, up = false;
  await page.route("**/api/sync", (r) => {
    if (!up) return r.fulfill({ status: 503 });
    if (r.request().method() === "PUT") { server = r.request().postData(); return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ contentType: "application/json", body: server ?? "null" });
  });
  await page.goto("/settings");
  await expect(page.getByTestId("wipe-copy")).toContainText("before deleting anything, this syncs and checks");
  const ask = async () => {
    const [text] = await Promise.all([
      page.waitForEvent("dialog").then(async (d) => { const m = d.message(); await d.dismiss(); return m; }),
      page.getByRole("button", { name: "Delete all data on this device" }).click(),
    ]);
    return text;
  };
  expect(await ask()).toContain("It isn’t certain that your account has a copy");
  up = true;
  expect(await ask()).toContain("the next sync brings it back here");
  await expect(page.getByTestId("wipe-copy")).toContainText("before deleting anything"); // the promise was for that moment only
  // three games of 2 MB that don't pack: one fits in the account's copy
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("games", "readwrite");
      for (const n of [1, 2, 3]) {
        let pgn = "";
        while (pgn.length < 2e6) pgn += btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(30_000))));
        tx.objectStore("games").put({ id: `g${n}`, source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: n, pgn, importedAt: 1, analysis: "done" });
      }
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }));
  expect(await ask()).toContain("2 games exist only on this device");
  await expect(page.getByTestId("wipe-copy")).toContainText("2 games exist only on this device");
});

/** Presses the red button and answers its question; the clock runs on `wait` ms, if it is held. */
async function wipeAsks(page: Page, accept = false, wait = 0) {
  let asked = "";
  page.once("dialog", (d) => { asked = d.message(); void (accept ? d.accept() : d.dismiss()); });
  await page.getByRole("button", { name: "Delete all data on this device" }).click();
  if (wait) await page.clock.runFor(wait);
  await expect.poll(() => asked).not.toBe("");
  return asked;
}

test("deleting this device's data: until it is known whether you are signed in, no copy is taken for granted", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/auth/session", () => {}); // never answered
  await page.goto("/settings");
  expect(await wipeAsks(page, false, 11_000)).toContain("It isn’t certain that your account has a copy");
});

test("deleting this device's data ends even when a sync never gets an answer", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/auth/session", (r) => r.fulfill({ json: { available: true, user: { id: "tester", name: "tester" } } }));
  await page.route("**/api/sync", () => {});
  await page.goto("/settings");
  await expect(page.getByTestId("wipe-copy")).toContainText("before deleting anything");
  await page.evaluate(() => localStorage.setItem("blindspot:mine", "1"));
  expect(await wipeAsks(page, true, 31_000)).toContain("It isn’t certain that your account has a copy");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("blindspot:mine")).catch(() => "loading")).toBeNull();
});

test("deleting this device's data: signed out after a sync, or offline, says it isn't certain; never synced, no account is mentioned", async ({ page }) => {
  await page.route("**/api/auth/session", (r) => r.fulfill({ json: { available: true, user: null } }));
  await page.goto("/settings");
  expect(await wipeAsks(page)).not.toContain("account");
  await page.evaluate(() => localStorage.setItem("blindspot:lastSync", new Date().toISOString()));
  expect(await wipeAsks(page)).toContain("It isn’t certain that your account has a copy");
  await page.evaluate(() => localStorage.removeItem("blindspot:lastSync"));
  await page.unroute("**/api/auth/session");
  await page.route("**/api/auth/session", (r) => r.abort());
  expect(await wipeAsks(page)).toContain("It isn’t certain that your account has a copy");
});
