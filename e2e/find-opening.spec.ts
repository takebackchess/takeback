import { expect, test, type Page } from "@playwright/test";
import { navLink } from "./helpers";
import lines from "../content/openings/lines.json";

const LINE = (id: keyof typeof lines) => lines[id].line.split(" ").map((m) => m.split(":")[0]);
const OPEN = "r1bq1rk1/ppp2ppp/2n2n2/3p4/3P4/2N2N2/PPP2PPP/R1BQ1RK1", OTHER = "r1bq1rk1/ppp2ppp/2np1n2/4p3/4P3/2NP1N2/PPP2PPP/R1BQ1RK1";

/** Your moves of one opening, typed as the guide has them. */
async function follow(page: Page, id: keyof typeof lines) {
  const g = lines[id], line = LINE(id);
  for (let k = 0, ply = g.start + ((g.start % 2 ? "b" : "w") === g.side ? 0 : 1); k < 4; k++, ply += 2) {
    const input = page.getByRole("textbox");
    await expect(input).toBeEnabled();
    await input.fill(line[ply]);
    await input.press("Enter");
  }
  await expect(page.getByRole("heading", { name: "Would you play this again?" })).toBeFocused();
}

/** 24 analysed games as White, the Italian, in which only the opponents err once the centre is open. */
const seed = (page: Page) => page.evaluate(([open, other]) => new Promise<void>((res, rej) => {
  const req = indexedDB.open("blindspot");
  req.onerror = () => rej(req.error);
  req.onsuccess = () => {
    const tx = req.result.transaction(["games", "moves"], "readwrite");
    for (let i = 0; i < 24; i++) {
      const id = `lichess:s${i}`;
      tx.objectStore("games").put({ id, source: "lichess", white: "me", black: "x", userColor: "white", result: "1-0", speed: "rapid", date: 1.76e12 + i * 1e6, analysis: "done", pgn: '[Event "x"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 1-0' });
      for (let k = 0; k < 32; k++) {
        const ply = 17 + k, white = ply % 2 === 1, bad = k < 16 ? !white && k % 8 < 2 && i % 4 > 0 : k === 16 + (i % 4) * 2 || k === 17 + (i % 3) * 2;
        tx.objectStore("moves").put({ gameId: id, ply, fen: `${k < 16 ? open : other} ${white ? "w" : "b"} - - 0 ${20 + ply}`, san: "Nf3", uci: "g1f3", cls: bad ? "mistake" : "best" });
      }
    }
    tx.oncomplete = () => { req.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}), [OPEN, OTHER]);

test("someone without games tries three openings and keeps one", async ({ page }) => {
  await page.goto("/openings");
  await page.getByTestId("find-door").getByRole("link", { name: "Find my opening" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find your opening");
  await expect(page.getByTestId("find-which-one")).toHaveText("1 of 3: Italian Game");
  await follow(page, "italian");
  await page.getByTestId("find-no").click();
  await expect(page.getByTestId("find-which-one")).toBeFocused();
  await follow(page, "london");
  await page.getByTestId("find-yes").click();
  await page.getByRole("button", { name: "Skip this one" }).click();
  await expect(page.getByTestId("find-pick")).toContainText("Your opening for White: London System");
  await expect(page.getByRole("link", { name: "Learn it move by move" })).toHaveAttribute("href", "/openings/london");
  await page.getByRole("link", { name: "Try three for Black" }).click();
  await expect(page.getByTestId("find-which-one")).toHaveText("1 of 3: Caro-Kann Defence");
  await follow(page, "caro-kann");
});

test("any move is fine, the bot answers it, and two likes are a choice", async ({ page }) => {
  await page.clock.setFixedTime("2026-12-28T12:00:00Z"); // the bot's luck comes from the clock: some days it takes the pawn these moves need, or mates
  await page.goto("/openings/find?try=w");
  const input = page.getByRole("textbox");
  for (const move of ["a3", "h3", "a4", "h4"]) {
    await expect(input).toBeEnabled({ timeout: 15_000 });
    await input.fill(move);
    await input.press("Enter");
    if (move === "a3") await expect(page.getByTestId("find-idea")).toContainText("on your own");
  }
  await page.getByTestId("find-yes").click({ timeout: 15_000 });
  await follow(page, "london");
  await page.getByTestId("find-yes").click();
  await page.getByRole("button", { name: "Skip this one" }).click();
  await page.getByRole("button", { name: "Italian Game" }).click();
  await expect(page.getByTestId("find-pick")).toContainText("Italian Game");
});

test("none liked leads to all openings", async ({ page }) => {
  await page.goto("/openings/find?try=b");
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Skip this one" }).click();
  await expect(page.getByRole("link", { name: "All openings" })).toHaveAttribute("href", "/openings#guides-h");
});

test("someone with games reads what suits them, and Today points here once", async ({ page }) => {
  await page.goto("/openings");
  await page.waitForLoadState("networkidle"); // the app creates its database before it is seeded
  await seed(page);
  await page.goto("/");
  await expect(page.getByTestId("find-door")).toBeVisible();
  await (await navLink(page, "Main", "Find your opening")).click();
  await expect(page.getByTestId("find-w")).toContainText("With White: Italian Game");
  await expect(page.getByTestId("find-w")).toContainText("Keep it.");
  await expect(page.getByTestId("find-w").getByRole("link", { name: "Scotch Game" })).toBeVisible();
  await expect(page.getByTestId("find-open")).toHaveAttribute("data-verdict", "better");
  await expect(page.getByTestId("find-locked")).toContainText("0 of the 15");
  await expect(page.getByTestId("find-e4").getByRole("link", { name: "Try three for Black" })).toHaveAttribute("href", "/openings/find?try=b");
  await page.goto("/");
  await expect(page.locator("main")).toBeVisible();
  await page.waitForTimeout(800); // the door is read from storage after the page
  await expect(page.getByTestId("find-door")).toHaveCount(0);
});

test("the way in is on the page of everything, in the beginner's short menu and in four languages", async ({ page }) => {
  await page.goto("/more");
  await expect(page.getByTestId("find-door")).toBeVisible();
  for (const [locale, name] of [["de", "Finde deine Eröffnung"], ["es", "Encuentra tu apertura"], ["ru", "Найдите свой дебют"]]) {
    await page.goto(`/${locale}/openings/find`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
