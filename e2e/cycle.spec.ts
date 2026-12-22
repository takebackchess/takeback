import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

const DIR = path.join(__dirname, "fixtures", "puzzles");
type Tuple = [string, string, string, number, string, string];
const MIX = JSON.parse(readFileSync(path.join(DIR, "mix/1500.json"), "utf8")) as Tuple[]; // 3 puzzles, so a set of 25 holds 3

async function servePuzzles(page: Page) {
  const serve = (route: import("@playwright/test").Route) =>
    route.fulfill({ path: path.join(DIR, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
  await page.route("**/puzzles/**/*.json", serve);
  await page.route("**/puzzles/index.json", serve);
}

async function solve(page: Page) {
  const status = page.getByTestId("puzzle-status");
  await expect(status).toContainText("Your turn");
  const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
  const moves = MIX.find((t) => t[0] === id)![2].split(" ");
  const input = page.getByLabel("Your move");
  for (let i = 1; i < moves.length; i += 2) {
    await input.fill(moves[i]);
    await input.press("Enter");
    await expect(status).toContainText(i + 2 < moves.length ? "Correct." : "Solved.");
  }
  await page.getByRole("button", { name: "Next puzzle" }).click();
}

const attempts = (page: Page) => page.evaluate(() => new Promise<number>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const n = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").count();
    n.onsuccess = () => { res(n.result); open.result.close(); };
  };
}));

test("repeat a set: draw a set, finish a cycle, see the target, and keep the place in the next cycle across a reload", async ({ page }) => {
  test.setTimeout(120_000);
  await servePuzzles(page);
  await page.goto("/puzzles/cycle");
  await expect(page.getByRole("heading", { level: 1, name: "Repeat a set" })).toBeVisible();
  await page.waitForLoadState("networkidle"); // hydrated before typing
  await expect(page.getByRole("radio", { name: "25" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Start the set" }).click();

  await expect(page.getByTestId("cycle-short")).toHaveText("Only 3 puzzles were found at your rating.");
  const progress = page.getByTestId("cycle-progress");
  for (let i = 1; i <= 3; i++) {
    await expect(progress).toContainText(`Cycle 1: puzzle ${i} of 3`);
    await solve(page);
  }
  await expect(page.getByTestId("cycle-done")).toContainText("Cycle 1 done in");
  await expect(page.getByTestId("cycle-done")).toContainText("3 of 3 solved first try.");
  await expect(page.getByTestId("cycle-target")).toContainText(/^Target: .+, half your time in cycle 1\.$/);
  await expect(page.getByTestId("cycle-log").locator("tbody tr:has(td)")).toHaveCount(1);
  expect(await attempts(page)).toBe(0); // cycle puzzles are practice: no attempts, no rating change

  await page.getByRole("button", { name: "Start cycle 2" }).click();
  await expect(progress).toContainText("Cycle 2: puzzle 1 of 3");
  await solve(page);
  await expect(progress).toContainText("Cycle 2: puzzle 2 of 3");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Repeat a set" })).toBeVisible();
  await expect(progress).toContainText("Cycle 2: puzzle 2 of 3");
  await expect(page.getByTestId("cycle-log").locator("tbody tr:has(td)")).toHaveCount(1);

  // "Start a new set", then keeping the current one, leaves the puzzle on the board as it was
  const board = page.locator("[data-puzzle-id]");
  const id = await board.getAttribute("data-puzzle-id");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Start a new set" }).click();
  await page.getByRole("button", { name: "Keep the current set" }).click();
  await expect(progress).toContainText("Cycle 2: puzzle 2 of 3");
  await expect(board).toHaveAttribute("data-puzzle-id", id!);
});

test("repeat a set in two tabs: the tab that is behind doesn't put the other one back", async ({ page, context }) => {
  test.setTimeout(120_000);
  await servePuzzles(page);
  await page.goto("/puzzles/cycle");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Start the set" }).click();
  await expect(page.getByTestId("cycle-progress")).toContainText("puzzle 1 of 3");
  const other = await context.newPage();
  await other.goto("/puzzles/cycle");
  await expect(other.getByTestId("cycle-progress")).toContainText("puzzle 1 of 3");
  await solve(page);
  await solve(page);
  await expect(page.getByTestId("cycle-progress")).toContainText("puzzle 3 of 3");
  await solve(other); // the first puzzle, already solved in the other tab: it goes on from where that one is
  await expect(other.getByTestId("cycle-progress")).toContainText("puzzle 3 of 3");
  await page.reload();
  await expect(page.getByTestId("cycle-progress")).toContainText("puzzle 3 of 3");
});
