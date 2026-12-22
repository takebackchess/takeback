import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { navLink, LICHESS_GAMES } from "./helpers";

const FIXTURE = path.join(__dirname, "fixtures", "lichess-games.ndjson");

test("RU: home, import and games stay Russian and under /ru", async ({ page }) => {
  await page.route(LICHESS_GAMES, (route) =>
    route.fulfill({ status: 200, contentType: "application/x-ndjson", body: readFileSync(FIXTURE, "utf8") }),
  );
  await page.goto("/ru");
  await expect(page.getByRole("heading", { name: "Тренируйтесь на своих партиях и проверяйте результат." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Что вы тренируете" })).toBeVisible();
  await expect(page.getByRole("main").getByText("Партии остаются у вас.", { exact: false })).toBeVisible();

  await page.getByRole("main").getByRole("link", { name: "Загрузить свои партии" }).click();
  await expect(page).toHaveURL(/\/ru\/import$/);
  await expect(page.getByRole("heading", { name: "Загрузка партий" })).toBeVisible();
  await page.getByLabel("Имя пользователя на Lichess").fill("DrNykterstein");
  await page.getByRole("button", { name: "Загрузить с Lichess" }).click();
  await expect(page.getByTestId("import-status")).toContainText("Загружено 2 партии");

  await (await navLink(page, "Главное меню", "Партии")).click();
  await expect(page).toHaveURL(/\/ru\/games$/);
  await expect(page.getByRole("heading", { name: "Партии" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Соперник" })).toBeVisible();
  // Client navigation keeps the import page mounted but hidden (Activity), so scope to the visible table.
  const rows = page.getByRole("table", { name: "Партии" }).locator("tbody tr:has(td)");
  await expect(rows).toHaveCount(2);
  await expect(rows.first().getByRole("link")).toHaveAttribute("href", /^\/ru\/games\//);

  await (await navLink(page, "Главное меню", "План")).click();
  await expect(page).toHaveURL(/\/ru\/plan$/);
  await expect(page.getByRole("heading", { name: "Сегодня", exact: true })).toBeVisible();
  await expect(page.getByTestId("plan-memory").getByRole("link")).toHaveAttribute("href", "/ru/memory");
});

test("ES: plan, profile and import are Spanish and under /es", async ({ page }) => {
  await page.goto("/es/plan");
  await expect(page.getByRole("heading", { name: "Hoy", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Importar tus partidas" })).toHaveAttribute("href", "/es/import");

  await page.goto("/es/profile");
  // the h1 is a fact once loaded (no games here); the page's name is its title
  await expect(page).toHaveTitle("Perfil de debilidades — Takeback");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aún no hay partidas analizadas.");
  await page.getByRole("link", { name: "Importar tus partidas" }).click();
  await expect(page).toHaveURL(/\/es\/import$/);
  await expect(page.getByRole("heading", { name: "Importar partidas" })).toBeVisible();

  await page.goto("/es");
  await expect(page.getByRole("heading", { name: "Entrena con tus propias partidas y comprueba si se nota." })).toBeVisible();
});
