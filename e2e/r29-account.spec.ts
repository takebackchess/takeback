import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

type Tuple = [string, string, string, number, string, string];
const MIX = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "puzzles", "mix", "1500.json"), "utf8")) as Tuple[];

/** An analysed game, and missed puzzles due at the given times. */
async function seed(page: Page, dues: Date[]) {
  await page.evaluate((rows) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "settings"], "readwrite");
      tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: 0, pgn: "", importedAt: 0, analysis: "done" });
      for (const r of rows) tx.objectStore("settings").put(r);
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), dues.map((due, i) => {
    const [id, fen, moves, rating, themes] = MIX[i];
    return { key: `missed:${id}`, value: { due: due.getTime(), state: 2, reps: 1, puzzle: { id, fen, moves: moves.split(" "), rating, themes: themes.split(" ") } } };
  }));
}

async function solve(page: Page, i: number) {
  await expect(page.locator("[data-puzzle-id]")).toHaveAttribute("data-puzzle-id", MIX[i][0]);
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn", { timeout: 30_000 });
  const line = MIX[i][2].split(" ");
  for (let k = 1; k < line.length; k += 2) {
    await page.getByLabel("Your move").fill(line[k]);
    await page.getByLabel("Your move").press("Enter");
    if (k + 2 < line.length) await expect(page.getByTestId("puzzle-status")).toContainText("Correct.");
  }
  await expect(page.getByRole("button", { name: "Next puzzle" })).toBeVisible();
}

test("114: a tab left open overnight books the next evening on its own day", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-10T19:00:00") });
  await page.goto("/plan");
  await expect(page.getByTestId("plan-memory")).toBeVisible(); // the database exists now
  await seed(page, [new Date("2026-12-10T12:00:00"), new Date("2026-12-10T13:00:00")]);
  await page.goto("/");
  await page.getByRole("button", { name: "Draw panel 1" }).click();
  await solve(page, 0);
  await page.clock.setFixedTime(new Date("2026-12-11T19:00:00"));
  await page.clock.resume();
  await page.getByRole("button", { name: "Next puzzle" }).click();
  await solve(page, 1);
  const kept = await page.evaluate(() => [localStorage.getItem("blindspot:session"), localStorage.getItem("blindspot:week")].map((x) => JSON.parse(x ?? "null")));
  expect([kept[0].day, kept[0].done.length]).toEqual(["2026-12-11", 1]);
  expect(kept[1].map((r: { day: string; rounds: unknown[] }) => [r.day, r.rounds.length])).toEqual([["2026-12-10", 1], ["2026-12-11", 1]]);
});

test("115: deleting this device's data offers to sign out, so the next visit does not fetch it back", async ({ page }) => {
  let signedIn = true;
  await page.route("**/api/auth/session", (r) => {
    if (r.request().method() === "DELETE") { signedIn = false; return r.fulfill({ status: 204 }); }
    return r.fulfill({ json: { available: true, user: signedIn ? { id: "tester", name: "tester" } : null } });
  });
  await page.route("**/api/sync", (r) => r.fulfill(r.request().method() === "PUT" ? { json: { ok: true } } : { contentType: "application/json", body: "null" }));
  await page.goto("/settings");
  await expect(page.getByTestId("wipe-copy")).toContainText("before deleting anything");
  await page.evaluate(() => localStorage.setItem("blindspot:mine", "1"));
  const asked: string[] = [];
  page.on("dialog", (d) => { asked.push(d.message()); void d.accept(); });
  await page.getByRole("button", { name: "Delete all data on this device" }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("blindspot:mine")).catch(() => "loading")).toBeNull();
  expect(asked).toHaveLength(2);
  expect(asked[1]).toContain("Sign out on this device too?");
  await expect(page.getByRole("link", { name: "Sign in with Lichess" })).toBeVisible();
});

test("175: feedback sent from a share link does not carry the link", async ({ page }) => {
  let sent = "";
  await page.route("**/api/feedback", (r) => { sent = r.request().postData() ?? ""; return r.fulfill({ json: { ok: true } }); });
  await page.goto("/shared/aB3xYz9012345678901234");
  await page.getByRole("link", { name: "Send feedback" }).click();
  await expect(page).toHaveURL(/\/feedback/);
  expect(page.url()).not.toContain("aB3xYz");
  await page.getByLabel("Your message").fill("hello");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent. Thank you." })).toBeVisible();
  expect(JSON.parse(sent).path).toBe("/shared/…");
});
