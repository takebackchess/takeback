import { test, expect, type Page } from "@playwright/test";
import { importFixture } from "./helpers";

const typeMove = async (page: Page, uci: string) => { await page.getByLabel("Your move").fill(uci); await page.getByLabel("Your move").press("Enter"); };
// one mistake of the fixture's game made an opening error, so the review offers to repair it
const openingError = (page: Page) => page.evaluate(() => new Promise<void>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => {
    const store = open.result.transaction("mistakes", "readwrite").objectStore("mistakes");
    const get = store.get("lichess:HqjDTU4A:55");
    get.onsuccess = () => { const put = store.put({ ...get.result, tags: ["opening_error"] }); put.onsuccess = () => res(); put.onerror = () => rej(put.error); };
    get.onerror = () => rej(get.error);
  };
}));

test("repertoire: a move waits for the engine with the focus kept, and leaving the page meanwhile gives the position back", async ({ page }) => {
  let held = true;
  await page.route("**/engine/**", async (route) => { while (held) await new Promise((r) => setTimeout(r, 100)); await route.continue().catch(() => {}); });
  await page.goto("/puzzles/repertoire");
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. c4 *");
  await form.getByLabel("Name").fill("White: 1.d4");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(page.getByTestId("rep-book-status")).toBeVisible();
  await page.getByRole("tab", { name: "Drill" }).click();
  const status = page.getByTestId("puzzle-status"), box = page.getByLabel("Your move");
  await expect(status).toContainText("Your repertoire move?");
  await typeMove(page, "g1f3");
  await expect(status).toContainText("Checking");
  await expect(box).toBeFocused();
  await page.getByRole("navigation").getByRole("link", { name: "Games", exact: true }).first().click();
  await expect(page).toHaveURL(/\/games$/);
  held = false; // the engine answers while the page is away
  await page.waitForTimeout(6000);
  await page.goBack();
  await expect(status).toContainText("Your repertoire move?");
  await expect(box).toBeEditable();
  await typeMove(page, "d2d4");
  await expect(status).toContainText("Solved.");
});

test("a line left in the middle, or after a miss, comes back as it was", async ({ page }) => {
  await page.goto("/puzzles/repertoire");
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. c4 *");
  await form.getByLabel("Name").fill("White: 1.d4");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(page.getByTestId("rep-book-status")).toBeVisible();
  await page.getByRole("tab", { name: "Drill" }).click();
  await page.getByRole("button", { name: "Play through a line" }).click();
  const status = page.getByTestId("puzzle-status"), box = page.getByRole("textbox", { name: "Your move" });
  const away = async () => {
    await page.getByRole("navigation").getByRole("link", { name: "Games", exact: true }).first().click();
    await expect(page).toHaveURL(/\/games$/);
    await page.goBack();
    await expect(status).toBeVisible();
    await page.waitForTimeout(1500); // longer than an opening move takes to play
  };
  await typeMove(page, "d2d4");
  await expect(status).toContainText("Black played d5.");
  await away();
  await expect(status).toContainText("Black played d5.");
  await typeMove(page, "g2g4");
  await expect(status).toContainText("Not in your file (g4)", { timeout: 20_000 });
  await away();
  await expect(status).toContainText("Not in your file (g4)");
  await expect(box).toBeDisabled();
});

test("review: the opening repair waits for the better move, and asking for it keeps the focus and says it", async ({ page }) => {
  test.setTimeout(420_000);
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  await openingError(page);
  await page.goto(`/games/${encodeURIComponent("lichess:HqjDTU4A")}?ply=54`);
  const repair = page.getByTestId("opening-repair");
  await expect(repair).toContainText("The opening went wrong at 28.Nd2.");
  await expect(repair).not.toContainText("The analysis of this game gives");
  await expect(repair.getByRole("button")).toHaveCount(1); // the jump to the move
  await page.getByTestId("mistake-panel").getByRole("button", { name: "Show the better move" }).click();
  await expect(page.getByTestId("review")).toBeFocused();
  await expect(page.getByTestId("move-announce")).toContainText("28. Nd2: Best was Kd2");
  await expect(repair).toContainText("The analysis of this game gives");
});

test("a promotion typed without its piece asks which, and is no miss", async ({ page }) => {
  await page.goto("/puzzles/repertoire");
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.getByLabel("PGN", { exact: true }).fill("1. a4 b5 2. axb5 a6 3. bxa6 Bb7 4. axb7 h6 5. bxa8=Q *");
  await form.getByLabel("Name").fill("White: 1.a4");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(page.getByTestId("rep-book-status")).toBeVisible();
  await page.getByRole("tab", { name: "Drill" }).click();
  await page.getByRole("button", { name: "Play through a line" }).click();
  const status = page.getByTestId("puzzle-status");
  for (const [move, reply] of [["a4", "b5"], ["axb5", "a6"], ["bxa6", "Bb7"], ["axb7", "h6"]]) {
    await typeMove(page, move);
    await expect(status).toContainText(`Black played ${reply}`);
  }
  for (const move of ["bxa8", "b7a8"]) {
    await typeMove(page, move);
    await expect(status).toHaveText("Which piece? For example bxa8=Q.");
  }
  await typeMove(page, "bxa8=q");
  await expect(status).toContainText("Solved.");
});
