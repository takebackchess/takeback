import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";

// Playing a move must leave the page where it is: no jump down to a result, a button or the move box.
const DIR = path.join(__dirname, "fixtures", "puzzles");
const MIX = JSON.parse(readFileSync(path.join(DIR, "mix/1500.json"), "utf8")) as [string, string, string][];

async function servePuzzles(page: Page) {
  const serve = (route: import("@playwright/test").Route) =>
    route.fulfill({ path: path.join(DIR, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
  await page.route("**/puzzles/**/*.json", serve);
  await page.route("**/puzzles/index.json", serve);
}

const boardTop = (page: Page) => page.evaluate(() => Math.round(document.querySelector("cg-board")!.getBoundingClientRect().top));

/** Clicks `uci` on the board with the mouse, as Playwright's own clicks on elements would scroll the page themselves. */
async function play(page: Page, uci: string) {
  const black = await page.locator(".cg-wrap.orientation-black").count();
  const b = (await page.locator("cg-board").boundingBox())!;
  for (const sq of [uci.slice(0, 2), uci.slice(2, 4)]) {
    const f = sq.charCodeAt(0) - 97, r = Number(sq[1]) - 1;
    await page.mouse.click(b.x + ((black ? 7 - f : f) + 0.5) * (b.width / 8), b.y + ((black ? r : 7 - r) + 0.5) * (b.height / 8));
  }
}

for (const size of [{ width: 1280, height: 720 }, { width: 375, height: 667 }]) {
  test(`a puzzle's moves, right or wrong, leave the page where it is (${size.width}px)`, async ({ page }) => {
    await servePuzzles(page);
    await page.setViewportSize(size);
    await page.goto("/puzzles/rated");
    const status = page.getByTestId("puzzle-status");
    await expect(status).toContainText("Your turn");
    const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
    const moves = MIX.find((t) => t[0] === id)![2].split(" ");
    await page.evaluate(() => document.querySelector("cg-board")!.scrollIntoView({ block: "center" }));
    const mine = (await page.locator(".cg-wrap.orientation-black").count()) ? "Black to move" : "White to move";
    const top = await boardTop(page);
    for (let i = 1; i < moves.length; i += 2) {
      await play(page, moves[i]);
      await expect(status).toContainText(i + 2 < moves.length ? "Correct." : "Solved.");
      if (i + 2 < moves.length) await expect(page.getByTestId("puzzle-position")).toContainText(mine); // the reply lands a moment after your move
    }
    await page.waitForTimeout(600); // focus and panels settle
    expect(await boardTop(page)).toBe(top);
  });

  test(`the miss that ends a streak leaves the board where it is (${size.width}px)`, async ({ page }) => {
    await servePuzzles(page);
    await page.setViewportSize(size);
    await page.goto("/puzzles/streak");
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
    await page.evaluate(() => document.querySelector("cg-board")!.scrollIntoView({ block: "center" }));
    const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
    const [, fen, line] = MIX.find((t) => t[0] === id)!;
    const [opening, best] = line.split(" ");
    const c = new Chess(fen);
    c.move(opening);
    const wrong = c.moves({ verbose: true }).find((m) => m.lan !== best && !m.promotion && !m.san.endsWith("#"))!;
    const top = await boardTop(page);
    await play(page, wrong.lan);
    await expect(page.getByTestId("run-result")).toBeAttached();
    await page.waitForTimeout(600);
    expect(await boardTop(page)).toBe(top);
    await expect(page.getByRole("button", { name: "Run again" })).toBeVisible();
  });

  test(`a repertoire drill's move leaves the page where it is (${size.width}px)`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/puzzles/repertoire");
    const form = page.getByRole("form", { name: "Import a prepared repertoire" });
    await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. c4 e6 3. Nc3 *");
    await form.getByLabel("Name").fill("White: 1.d4");
    await form.getByRole("button", { name: "Import repertoire" }).click();
    await page.getByRole("tab", { name: "Drill" }).click();
    await expect(page.locator("cg-board")).toBeVisible();
    await page.evaluate(() => document.querySelector("cg-board")!.scrollIntoView({ block: "center" }));
    const top = await boardTop(page);
    await play(page, "d2d4");
    await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
    await page.waitForTimeout(600);
    expect(await boardTop(page)).toBe(top);
  });
}
