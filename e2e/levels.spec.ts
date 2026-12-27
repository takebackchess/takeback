import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

test("on /settings no level is marked until one is picked, and Club can be picked", async ({ page }) => {
  await page.goto("/settings");
  const level = page.getByRole("group", { name: "Your level" });
  await expect(level.getByRole("radio")).toHaveCount(3);
  await expect(level.getByRole("radio", { checked: true })).toHaveCount(0);
  await level.getByRole("radio", { name: "Club or online player" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(level.getByRole("radio", { name: "Club or online player" })).toBeChecked();
});

test("the level picked on the page behind Everything else drives the steps, shows on /settings and survives a reload", async ({ page }) => {
  await page.goto("/more");
  const start = page.getByRole("region", { name: "Where to start" }), hero = start.getByRole("radiogroup", { name: "How do you play?" });
  const steps = start.getByTestId("start-steps").getByRole("link");
  // nothing chosen yet: the lowest level is on show, before and after prefs load
  await expect(hero.getByRole("radio", { name: "Just starting" })).toBeChecked();
  await expect(steps).toHaveCount(2);
  await hero.getByRole("radio", { name: "Club or online" }).click();
  await expect(steps.first()).toHaveText("Review your biggest mistakes");

  await hero.getByRole("radio", { name: "Just starting" }).click();
  await expect(steps).toHaveText(["Solve your first puzzles", "Do the memory drill with 4 pieces"]);
  await expect(steps.first()).toHaveAttribute("href", "/puzzles");
  await expect(steps.last()).toHaveAttribute("href", "/memory?pieces=4");
  // the choice is saved asynchronously: leaving before the write lands would lose it
  await expect.poll(() => page.evaluate(() => new Promise((done) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const get = open.result.transaction("settings").objectStore("settings").get("level");
      get.onsuccess = () => { done(get.result?.value); open.result.close(); };
    };
  }))).toBe("new");

  await page.goto("/settings");
  const level = page.getByRole("group", { name: "Your level" });
  await expect(level.getByRole("radio", { name: "New to chess" })).toBeChecked();
  await page.reload();
  await expect(level.getByRole("radio", { name: "New to chess" })).toBeChecked();

  // A change on /settings reaches the still-mounted page without a reload.
  await level.getByRole("radio", { name: "Strong player" }).check();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  await page.getByRole("link", { name: "Takeback" }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("link", { name: "Everything else" }).first().click();
  await expect(page.getByRole("region", { name: "Where to start" }).getByTestId("start-steps").getByRole("link").last()).toHaveText("Fix the holes in your repertoire");
});

test("coach tips and jokes switch off and stay off", async ({ page }) => {
  await page.goto("/settings");
  const tips = page.getByRole("checkbox", { name: "Coach tips" });
  const jokes = page.getByRole("checkbox", { name: "Jokes" });
  await expect(tips).toBeChecked();
  await expect(jokes).toBeChecked();
  await tips.uncheck();
  await jokes.uncheck();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(tips).not.toBeChecked();
  await expect(jokes).not.toBeChecked();
});

test("a beginner with no games gets an easy puzzle at once, then Today with the first week, not the landing page", async ({ page }) => {
  const dir = path.join(__dirname, "fixtures", "puzzles");
  await page.route("**/puzzles/**/*.json", (r) => r.fulfill({ path: path.join(dir, new URL(r.request().url()).pathname.replace(/^\/puzzles\//, "")) }));
  await page.goto("/more");
  await page.getByRole("link", { name: "Never played online? Start here" }).click();
  await expect(page.locator(".o-home[data-ready]")).toBeVisible(); // Otto's comic; the puzzles know a beginner is here
  await page.goto("/puzzles/rated");
  await expect(page.getByText("300", { exact: true }).first()).toBeVisible(); // where a beginner's puzzles begin
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn", { timeout: 30_000 });
  const id = await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id");
  const line = (JSON.parse(readFileSync(path.join(dir, "mix", "1500.json"), "utf8")) as string[][]).find((x) => x[0] === id)![2].split(" ");
  for (let i = 1; i < line.length; i += 2) {
    await page.getByLabel("Your move").fill(line[i]);
    await page.getByLabel("Your move").press("Enter");
    if (i + 2 < line.length) await expect(page.getByTestId("puzzle-status")).toContainText("Correct.");
  }
  await expect.poll(() => page.evaluate(() => new Promise((done) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const n = open.result.transaction("puzzleAttempts").objectStore("puzzleAttempts").count();
      n.onsuccess = () => { done(n.result); open.result.close(); };
    };
  }))).toBe(1);
  await page.getByRole("link", { name: "Takeback" }).first().click();
  await expect(page.locator("#session-h")).toBeVisible();
  await expect(page.locator(".o-home")).toHaveCount(0);
  await expect(page.getByText("Puzzles so far: 1, solved: 1.")).toBeVisible();
  await expect(page.getByTestId("week-step")).toHaveText("Take one lesson");
});
