import { readFileSync } from "fs";
import path from "path";
import { expect, test, type Page } from "@playwright/test";
import { Chess } from "chess.js";

// What a first visit from a short ran into (330-337): words instead of notation, fair points, and always a way on.
const DIR = path.join(__dirname, "fixtures", "puzzles");
const MIX = JSON.parse(readFileSync(path.join(DIR, "mix", "1500.json"), "utf8")) as string[][];

async function beginner(page: Page, lang = "") {
  await page.route("**/puzzles/**/*.json", (r) => r.fulfill({ path: path.join(DIR, new URL(r.request().url()).pathname.replace(/^\/puzzles\//, "")) }));
  await page.goto(`${lang}/more`);
  await page.locator('main a[href$="/otto"]:visible').first().click();
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  await page.goto(`${lang}/puzzles/rated`);
  await expect(page.locator("[data-puzzle-id] cg-board")).toBeVisible();
  await expect(page.getByTestId("puzzle-status")).not.toBeEmpty();
}
const shift = async (page: Page) => Number((await page.getByTestId("puzzle-rating").innerText()).match(/\(([+-]\d+)\)/)![1]);

for (const [lang, back, words] of [
  ["", "This one comes back, tomorrow or later.", /took your|checkmate|threatened|a better one|you lose|next move/],
  ["/de", "Diese Aufgabe kommt wieder, morgen oder später.", /geschlagen|Matt|einen besseren|verlierst du/],
  ["/es", "Este problema volverá, mañana o más adelante.", /ha capturado|mate|Hay una mejor|pierdes/],
  ["/ru", "Эта задача вернётся, завтра или позже.", /забирает|мат|Есть ход лучше|теряете/i],
] as const) test(`a beginner's first miss: said in words, small in points, and it comes back${lang}`, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await beginner(page, lang);
  const id = await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id");
  const [, fen, line] = MIX.find((x) => x[0] === id)!;
  const c = new Chess(fen), [first, best] = line.split(" ");
  c.move({ from: first.slice(0, 2), to: first.slice(2, 4) });
  const wrong = c.moves({ verbose: true }).find((m) => m.from + m.to !== best.slice(0, 4) && !m.promotion)!;
  const box = page.locator(`#move-${id}`), status = page.getByTestId("puzzle-status");
  await expect(box).toHaveAttribute("placeholder", "e2e4");
  await box.fill(wrong.from + wrong.to);
  await box.press("Enter");
  await expect(status).toContainText(words, { timeout: 30_000 });
  await expect(status).not.toContainText(/[a-h][1-8]/); // no notation (334)
  await expect(page.getByTestId("comes-back")).toHaveText(back);
  const lost = await shift(page);
  expect(lost).toBeLessThanOrEqual(0); // the test puzzle is far above them: nothing to lose
  expect(lost).toBeGreaterThanOrEqual(-20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("shown the solution, a beginner also reads that the puzzle comes back", async ({ page }) => {
  await beginner(page);
  await page.getByTestId("give-up").click();
  await expect(page.getByTestId("comes-back")).toBeVisible();
});

test("the comic: the answer shown has its reason, and every one leads on to the puzzles", async ({ page }) => {
  await page.goto("/more");
  const says = page.getByTestId("comic-says"), stage = page.getByTestId("comic-last");
  for (let i = 0; i < 3; i++) {
    await stage.getByRole("button", { name: "Show the answer" }).click();
    await expect(says).toContainText(" was the move.");
    await expect(says).not.toContainText("That was the move the game needed.");
    const on = stage.getByRole("link", { name: "Go to the puzzles" });
    await expect(on).toHaveAttribute("href", /\/puzzles\/rated$/);
    if (i === 2) { await on.click(); await expect(page).toHaveURL(/\/puzzles\/rated$/); }
    else await stage.getByRole("button", { name: "Next comic" }).click();
  }
});

test("someone who plays but gives no name has a way to the puzzles", async ({ page }) => {
  await page.goto("/more");
  await expect(page.getByRole("link", { name: "Puzzles without a name" })).toHaveAttribute("href", /\/puzzles\/rated$/);
});
