import { test, expect } from "@playwright/test";

test("an unknown page is the school's 404, with the nav", async ({ page }) => {
  const res = await page.goto("/nope");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found." })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Back to the home page" })).toHaveAttribute("href", "/");
  const deep = await page.goto("/puzzles/nope/deeper");
  expect(deep?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found." })).toBeVisible();
});

test("the 404 follows the URL's locale", async ({ page }) => {
  const res = await page.goto("/ru/nope");
  expect(res?.status()).toBe(404);
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.getByRole("heading", { name: "Страница не найдена." })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "На главную" })).toHaveAttribute("href", "/ru");
});

test("API routes and data files keep a plain 404", async ({ request }) => {
  for (const path of ["/api/nope", "/puzzles/nope.json"]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(404);
    expect(await res.text(), path).not.toContain('aria-label="Main"');
  }
});
