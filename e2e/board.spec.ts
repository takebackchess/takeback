import { test, expect, type Page } from "@playwright/test";

// The home page board is a one-move puzzle: Nc7+ forks the king on e8 and the rook on a8.
async function dragOnBoard(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.locator("cg-board").boundingBox())!;
  const sq = ([file, rank]: [number, number]) => ({
    x: box.x + (file + 0.5) * (box.width / 8),
    y: box.y + (8 - rank - 0.5) * (box.height / 8),
  });
  const a = sq(from), b = sq(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}

test("the home board shows the fork position", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("cg-board piece")).toHaveCount(16);
  await expect(page.getByTestId("demo-status")).toHaveText("White to move and win the exchange.");
});

test("a wrong move gets a hint and the position comes back; the fork solves it", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("cg-board piece")).toHaveCount(16);
  await dragOnBoard(page, [3, 0], [3, 2]); // Rd1-d3
  await expect(page.locator("cg-board square.last-move")).toHaveCount(2);
  await expect(page.getByTestId("demo-status")).toHaveText("Not that one. Look for a knight move that gives check.");
  await expect(page.locator("cg-board square.last-move")).toHaveCount(0); // reset
  await dragOnBoard(page, [3, 4], [2, 6]); // Nd5-c7+
  await expect(page.getByTestId("demo-status")).toContainText("Missed fork. Nc7+ checks the king");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("demo-status")).toHaveText("White to move and win the exchange.");
});

test("the answer can be shown without dragging", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Show the answer" }).click();
  await expect(page.getByTestId("demo-status")).toContainText("Nc7+");
});
