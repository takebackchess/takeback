import { test, expect } from "@playwright/test";

test("/ru/masters: Russian sections, the guess game and links under /ru", async ({ page }) => {
  await page.goto("/ru/masters");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Мастера");
  await expect(page.getByTestId("masters-token-note")).toContainText("Для ходов мастеров токен не нужен.");
  await expect(page.getByTestId("masters-token-note").getByRole("link", { name: "настройках" })).toHaveAttribute("href", "/ru/settings#token-h");
  await page.getByRole("link", { name: "Выбрать партию" }).click();
  await expect(page).toHaveURL(/\/ru\/masters\/guess$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Угадай ход мастера");
  await page.getByRole("list", { name: "Классические партии" }).getByRole("button").first().click();
  await expect(page.getByText(/Счёт: 0 \/ 0 \(0 ходов\)/)).toBeVisible();
  await expect(page.getByText(/Что сыграл /)).toBeVisible();
});

test("a game lesson in Russian: its words, and its moves with Russian letters for a screen reader", async ({ page }) => {
  await page.goto("/ru/masters");
  await page.getByRole("link", { name: "Начать с оперной партии Морфи" }).click();
  await expect(page).toHaveURL(/\/ru\/masters\/lessons\/opera$/);
  await page.getByRole("button", { name: "Начать урок" }).click();
  await expect(page.getByTestId("lesson-say")).toContainText("Конь выходит и нападает на пешку e5.");
  for (const step of [2, 3]) {
    await page.getByRole("button", { name: "Дальше" }).click();
    await expect(page.getByTestId("lesson-at")).toContainText(`Шаг ${step} из 14`);
  }
  await expect(page.getByTestId("lesson-say").locator(".sr-only")).toContainText("Фxf7#");
});

test("/es/masters is Spanish, its links under /es", async ({ page }) => {
  await page.goto("/es/masters");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Maestros");
  await expect(page.getByRole("link", { name: "Elige una partida" })).toHaveAttribute("href", "/es/masters/guess");
});

test("alternate links name each language's copy of the page", async ({ page }) => {
  await page.goto("/de/masters");
  await expect(page.locator('link[rel="alternate"][hreflang="ru"]')).toHaveAttribute("href", /^https:\/\/[^/]+\/ru\/masters$/);
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute("href", /^https:\/\/[^/]+\/masters$/);
});
