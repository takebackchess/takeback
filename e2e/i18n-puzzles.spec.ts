import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { navLink } from "./helpers";

const DIR = path.join(__dirname, "fixtures", "puzzles");
const MEMORY = path.join(__dirname, "fixtures", "memory", "real.json");
type Tuple = [string, string, string, number, string, string];
const MIX = JSON.parse(readFileSync(path.join(DIR, "mix/1500.json"), "utf8")) as Tuple[];

async function servePuzzles(page: Page) {
  const serve = (route: import("@playwright/test").Route) =>
    route.fulfill({ path: path.join(DIR, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
  await page.route("**/puzzles/**/*.json", serve);
  await page.route("**/puzzles/index.json", serve);
}

test("RU: puzzles are Russian, a rated puzzle solves, links stay under /ru", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/ru/puzzles");
  await expect(page.getByRole("heading", { level: 1, name: "Задачи" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Вилка/ })).toBeChecked();
  await page.locator("#quick > summary").click();
  await expect(page.getByRole("link", { name: "Серия" })).toHaveAttribute("href", "/ru/puzzles/streak");

  await page.getByRole("link", { name: "Решить эту позицию" }).click();
  await expect(page).toHaveURL(/\/ru\/puzzles\/rated$/);
  await expect(page.getByRole("heading", { name: "Рейтинговые задачи" })).toBeVisible();
  const status = page.getByTestId("puzzle-status");
  await expect(status).toContainText("Ваш ход");
  await expect(page.getByTestId("puzzle-position")).toContainText(/^Белые: Кр[a-h][1-8].* Ход (белых|чёрных)\.$/);

  const id = (await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id"))!;
  const moves = MIX.find((t) => t[0] === id)![2].split(" ");
  for (let i = 1; i < moves.length; i += 2) {
    const input = page.getByLabel("Ваш ход");
    await input.fill(moves[i]);
    await input.press("Enter");
    await expect(status).toContainText(i + 2 < moves.length ? "Верно." : "Решено.");
  }
  await expect(page.getByRole("button", { name: "Следующая задача" })).toBeVisible();

  await page.goto("/ru/puzzles/streak");
  await expect(page).toHaveTitle(/^Серия задач/);
  await expect(page.getByRole("heading", { level: 1, name: "Серия задач" })).toBeVisible();
  await expect(page.getByText("Забегов пока нет")).toBeVisible();

  await (await navLink(page, "Главное меню", "Память")).click();
  await expect(page).toHaveURL(/\/ru\/memory$/);
  await expect(page.getByRole("heading", { name: "Тренажёр памяти" })).toBeVisible();
});

test("RU: memory run reports in Russian", async ({ page }) => {
  await page.route("**/memory/real.json", (route) => route.fulfill({ path: MEMORY }));
  await page.goto("/ru/memory");
  await page.getByRole("radio", { name: "Случайные позиции" }).check();
  await page.getByLabel("Фигуры", { exact: true }).fill("4");
  await page.getByRole("radio", { name: "Без ограничения" }).check();
  await page.getByRole("button", { name: "Начать" }).click();
  await expect(page.getByRole("status")).toContainText("Запоминайте позицию.");
  await page.getByRole("button", { name: "Готово" }).click();
  await page.getByRole("button", { name: "Проверить" }).click();
  await expect(page.getByTestId("memory-accuracy")).toHaveText("Точность: 0%");
  await expect(page.getByText(/^Пропущено: /)).toBeVisible();
});

test("ES: puzzles, memory and offline are Spanish and under /es", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/es/puzzles");
  await expect(page.getByRole("heading", { level: 1, name: "Problemas" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Resolver esta posición" })).toHaveAttribute("href", "/es/puzzles/rated");

  await page.goto("/es/puzzles/storm");
  await expect(page).toHaveTitle(/^Tormenta de problemas/);
  await expect(page.getByRole("heading", { level: 1, name: "Tormenta de problemas" })).toBeVisible();
  await expect(page.getByText("Aún no hay carreras.")).toBeVisible();

  await page.goto("/es/memory");
  await expect(page.getByRole("heading", { name: "Entrenador de memoria" })).toBeVisible();

  await page.goto("/es/offline");
  await expect(page.getByRole("heading", { name: "Sin conexión", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ir a los problemas" })).toHaveAttribute("href", "/es/puzzles");
});
