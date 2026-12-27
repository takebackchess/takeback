import { test, expect } from "@playwright/test";
import { navLink } from "./helpers";

test("/ru is Russian", async ({ page }) => {
  await page.goto("/ru/more");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  const puzzles = await navLink(page, "Главное меню", "Задачи");
  await expect(puzzles).toHaveAttribute("href", "/ru/puzzles");
  await puzzles.click();
  await expect(page).toHaveURL(/\/ru\/puzzles$/);
  // the dropdown closes on navigation: open it again to see the current page marked
  await expect(await navLink(page, "Главное меню", "Задачи")).toHaveAttribute("aria-current", "page");
});

test("/es is Spanish", async ({ page }) => {
  await page.goto("/es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
});

test("English stays unprefixed", async ({ page }) => {
  await page.goto("/puzzles");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  const puzzles = await navLink(page, "Main", "Puzzles");
  await expect(puzzles).toHaveAttribute("href", "/puzzles");
  await expect(puzzles).toHaveAttribute("aria-current", "page");
  await page.goto("/en/puzzles");
  await expect(page).toHaveURL(/localhost:\d+\/puzzles$/);
  await page.goto("/en");
  await expect(page).toHaveURL(/localhost:\d+\/$/);
});

test("Settings lists the languages and switches between them", async ({ page }) => {
  await page.goto("/settings");
  const langs = page.locator("section[aria-labelledby=lang-h]").getByRole("link");
  await expect(langs).toHaveText(["English", "Русский", "Deutsch", "Español"]);
  await langs.filter({ hasText: "Español" }).click();
  await expect(page).toHaveURL(/\/es\/settings$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await langs.filter({ hasText: "English" }).click();
  await expect(page).toHaveURL(/localhost:\d+\/settings$/);
});

test("the bare site URL opens in the language picked in Settings", async ({ page }) => {
  await page.goto("/settings");
  await page.locator("section[aria-labelledby=lang-h]").getByRole("link", { name: "Deutsch" }).click();
  await expect(page).toHaveURL(/\/de\/settings$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/de$/);
  await page.goto("/puzzles"); // any other English URL stays English: a shared link opens as sent
  await expect(page).toHaveURL(/localhost:\d+\/puzzles$/);
  await page.goto("/ru"); // a prefixed URL never moves
  await expect(page).toHaveURL(/\/ru$/);
});

test.describe("a Russian browser", () => {
  test.use({ locale: "ru-RU" });
  test("gets the bare site URL in Russian, until English is picked", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/ru$/);
    await page.goto("/ru/settings");
    await page.locator("section[aria-labelledby=lang-h]").getByRole("link", { name: "English" }).click();
    await expect(page).toHaveURL(/localhost:\d+\/settings$/);
    await page.goto("/");
    await expect(page).toHaveURL(/localhost:\d+\/$/);
  });
});

test("the proxy leaves api, worker, manifest, icons and data alone", async ({ request }) => {
  // a bad FEN: the route answers 400 JSON itself, without asking Lichess
  const api = await request.get("/api/explorer?fen=nonsense");
  expect(api.status()).toBe(400);
  expect(api.headers()["content-type"]).toContain("application/json");
  for (const [url, type] of [
    ["/sw.js", "javascript"],
    ["/manifest.webmanifest", "manifest+json"],
    ["/icon/192", "image/png"],
    ["/puzzles/index.json", "json"],
    ["/puzzles/fork/1500.json", "json"],
  ]) {
    const res = await request.get(url);
    expect(res.status(), url).toBe(200);
    expect(res.headers()["content-type"], url).toContain(type);
  }
});

test("every nav label fits its cell at 360 px in every language", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const prefix of ["", "/ru", "/de", "/es"]) {
    await page.goto(prefix + "/about");
    const over = await page.locator("nav ul > li").evaluateAll((lis) =>
      lis.filter((li) => li.firstElementChild!.getBoundingClientRect().width > li.getBoundingClientRect().width + 0.5).map((li) => li.textContent));
    expect(over, prefix || "/").toEqual([]);
  }
});
