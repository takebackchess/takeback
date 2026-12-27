import { test, expect, type Page } from "@playwright/test";

const ANA = { available: true, user: { id: "ana", name: "Ana" } };
const session = (page: Page, json: object) => page.route("**/api/auth/session", (r) => r.request().method() === "DELETE" ? r.fulfill({ status: 204 }) : r.fulfill({ json }));

test("damaged dates in the browser's storage leave Settings, and the backup in it, working (185)", async ({ page }) => {
  await session(page, ANA);
  await page.addInitScript(() => {
    for (const k of ["lastBackup", "lastSync"]) localStorage.setItem(`blindspot:${k}`, "garbage");
    localStorage.setItem("blindspot:syncOff", "1"); // no sync puts a good date over it
  });
  await page.goto("/settings");
  await expect(page.getByTestId("backup-safety")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sync now" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download a backup" })).toBeEnabled();
});

for (const signedIn of [true, false]) test(`a restore ${signedIn ? "says before it what the next sync brings back" : "says nothing of syncing to a player without an account"} (110)`, async ({ page }) => {
  await session(page, signedIn ? ANA : { available: true, user: null });
  await page.route("**/api/sync", (r) => r.fulfill({ json: r.request().method() === "GET" ? null : { ok: true } }));
  await page.goto("/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download a backup" }).click()]);
  await page.getByLabel("Restore from a backup").setInputFiles(await download.path());
  await expect(page.getByRole("button", { name: "Replace my data" })).toBeVisible();
  await expect(page.getByTestId("restore-synced")).toHaveCount(signedIn ? 1 : 0);
  if (signedIn) await expect(page.getByTestId("restore-synced")).toContainText("the next sync brings back the games and answers this file does not have");
});

test("two open Settings tabs keep each other's name and speeds (162)", async ({ page, context }) => {
  await page.goto("/settings");
  const other = await context.newPage();
  await other.goto("/settings");
  for (const p of [page, other]) await expect(p.getByLabel("Blitz")).toBeChecked();
  await page.getByLabel("Lichess username").fill("anaplays");
  await page.getByLabel("Bullet").check();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await other.getByLabel("Chess.com username").fill("bobplays");
  await other.getByLabel("Classical").uncheck();
  await expect(other.getByLabel("Bullet")).toBeChecked(); // the other tab's change shows once this one stores
  await expect(other.getByText("Settings saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Lichess username")).toHaveValue("anaplays");
  await expect(page.getByLabel("Chess.com username")).toHaveValue("bobplays");
  await expect(page.getByLabel("Bullet")).toBeChecked();
  await expect(page.getByLabel("Classical")).not.toBeChecked();
});

test("signing out on purpose is not reported as a sign-in that ended (173)", async ({ page }) => {
  let user: object | null = ANA.user;
  await page.clock.install();
  await page.route("**/api/auth/session", (r) => {
    if (r.request().method() === "DELETE") { user = null; return r.fulfill({ status: 204 }); }
    return r.fulfill({ json: { available: true, user } });
  });
  let syncs = 0;
  await page.route("**/api/sync", (r) => { if (r.request().method() === "GET") syncs++; return user ? r.fulfill({ json: r.request().method() === "GET" ? null : { ok: true } }) : r.fulfill({ status: 401 }); });
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.clock.runFor(4000);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("blindspot:syncResult"))).toContain("used");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in with Lichess" })).toBeVisible();
  const before = syncs;
  await page.clock.runFor(11 * 60_000);
  expect(syncs).toBe(before);
  expect(await page.evaluate(() => localStorage.getItem("blindspot:syncResult"))).toBeNull();
});

test("opened without a network, the app syncs once it is back, with no reload (113)", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/auth/session", (r) => r.abort());
  let syncs = 0;
  await page.route("**/api/sync", (r) => { syncs++; return r.fulfill({ json: r.request().method() === "GET" ? null : { ok: true } }); });
  await page.goto("/settings");
  await page.clock.runFor(5000);
  expect(syncs).toBe(0);
  await page.unroute("**/api/auth/session");
  await session(page, ANA);
  await page.clock.runFor(61_000);
  await expect.poll(() => syncs).toBeGreaterThan(0);
});
