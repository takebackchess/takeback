import { test, expect } from "@playwright/test";

test("engine finds mate in one", async ({ page }) => {
  await page.goto("/about");
  await page.getByLabel("FEN").fill("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
  await page.getByRole("button", { name: "Best move" }).click();
  await expect(page.getByTestId("engine-result")).toContainText("a1a8", { timeout: 30_000 });
  await expect(page.getByTestId("engine-build")).toHaveText(/threads|single/);
});

test("invalid FEN shows an error and no engine", async ({ page }) => {
  await page.goto("/about");
  await page.getByLabel("FEN").fill("8/8/8/8/8/8/8/8 w - - 0 1");
  await page.getByRole("button", { name: "Best move" }).click();
  await expect(page.getByTestId("engine-error")).toContainText("Invalid FEN");
  await expect(page.getByTestId("engine-build")).toHaveCount(0);
});

test("public/engine files are served", async ({ request }) => {
  for (const f of ["stockfish-19-lite.js", "stockfish-19-lite-single.wasm"]) {
    expect((await request.get(`/engine/${f}`)).ok()).toBe(true);
  }
});
