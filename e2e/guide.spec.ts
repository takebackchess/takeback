import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { importFixture, navLink } from "./helpers";

// marks the two fixture games as analysed, without waiting for the engine: no mistakes are stored, so nothing is due
const markDone = (page: Page) => page.evaluate(() => new Promise<void>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => {
    const tx = open.result.transaction("games", "readwrite");
    const cur = tx.objectStore("games").openCursor();
    cur.onsuccess = () => { const c = cur.result; if (c) { c.update({ ...c.value, analysis: "done" }); c.continue(); } };
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  };
}));

test("/guide draws the loop with Otto where a new player is, then the week's steps, with the detail folded", async ({ page }) => {
  await page.goto("/guide");
  await expect(page.getByRole("heading", { level: 1, name: "Guide" })).toBeVisible();
  const loop = page.getByTestId("guide-loop");
  await expect(loop.getByRole("listitem")).toHaveCount(4);
  await expect(loop.locator('li[aria-current="step"]')).toContainText("Your games");
  await expect(loop.getByTestId("guide-here")).toHaveText("You are here");
  const week = page.getByTestId("week-list");
  await expect(week.getByRole("listitem")).toHaveCount(10);
  await expect(week.locator("li[data-done]")).toHaveCount(0);
  await expect(week.getByRole("link", { name: "Try it Take one lesson" })).toHaveAttribute("href", "/learn");
  // a question opens on its answer, and every page is still listed
  const answer = page.getByText("That it is time to ask you a position again.");
  await expect(answer).toBeHidden();
  await page.getByText("What does Due mean?").click();
  await expect(answer).toBeVisible();
  await page.locator("#due summary").click();
  await page.locator("#due").getByRole("link", { name: "Due today", exact: true }).click();
  await expect(page).toHaveURL(/\/due$/);
});

test("the Index and the landing page lead to the guide", async ({ page }) => {
  await page.goto("/more");
  await expect(page.getByRole("link", { name: "Guide: how it works, in pictures" })).toHaveAttribute("href", "/guide");
  await (await navLink(page, "Main", "Guide")).click();
  await expect(page).toHaveURL(/\/guide$/);
  await page.goto("/de/guide#train");
  await expect(page.locator("#train summary")).toContainText("Trainieren");
});

test("a step greets you on its page, ticks itself and offers the next one", async ({ page }) => {
  await page.goto("/guide");
  await page.getByRole("link", { name: "Try it See how you think" }).click();
  await expect(page).toHaveURL(/\/profile\/thinking$/);
  const note = page.getByTestId("guide-arrival");
  await expect(note).toContainText("Start with one question");
  await note.getByRole("link", { name: "Next: Bring in your games" }).click(); // the first one still open
  await expect(page).toHaveURL(/\/import$/);
  await expect(note).toContainText("Type your name from Lichess or Chess.com");
  await note.getByRole("button", { name: "Got it" }).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Lichess username")).toBeVisible();
  await expect(note).toHaveCount(0);
  await page.goto("/guide");
  await expect(page.getByTestId("week-list").locator("li[data-done]")).toContainText("See how you think");
});

test("Today gives a returning player the first week's next step until it is hidden", async ({ page }) => {
  await importFixture(page);
  await markDone(page);
  await page.goto("/");
  const week = page.getByTestId("first-week"), step = week.getByTestId("week-step");
  await expect(week.getByRole("heading", { level: 2 })).toHaveText("Your first week, day 1 of 7");
  await expect(step).toHaveText("Look at one of your games"); // the games are in
  await expect(week.locator('li[aria-current="step"]')).toHaveText("1");
  await expect(week.getByRole("link", { name: "See the whole week" })).toHaveAttribute("href", "/guide");
  // a step can be passed over, and stays so
  await week.getByRole("button", { name: "Skip this one" }).click();
  await expect(step).toHaveText("Answer what came back");
  await page.reload();
  await expect(step).toHaveText("Answer what came back");
  // hiding it holds across a reload, and the Guide page keeps its own list
  await week.getByRole("button", { name: "Hide the first week" }).click();
  await expect(week).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#session-h")).toBeVisible();
  await expect(week).toHaveCount(0);
  await page.goto("/guide");
  await expect(page.getByTestId("week-list").locator("li[data-done]")).toHaveCount(1);
});

test("Due today says why positions come back, with the schedule one step in", async ({ page }) => {
  await page.goto("/due");
  await expect(page.getByTestId("otto-says")).toContainText("just before you would forget them");
  const how = page.getByTestId("due-how");
  await expect(how.getByRole("img")).toBeHidden();
  await how.getByText("How it works").click();
  await expect(how.getByRole("img")).toBeVisible();
  await expect(how).toContainText("3 days, 11 days, 7 weeks, 5 months");
  await expect(how.getByRole("link", { name: "review of 317 experiments" })).toHaveAttribute("href", /doi\.org/);
});

test("on a board the step is one slim line that goes at the first move, and focus mode ticks its step", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  const dir = path.join(__dirname, "fixtures", "puzzles");
  await page.route(/\/puzzles\/.*\.json$/, (route) => route.fulfill({ path: path.join(dir, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) }));
  await page.goto("/guide");
  await page.getByRole("link", { name: "Try it Only the board" }).click();
  await expect(page).toHaveURL(/\/puzzles\/rated$/);
  const note = page.getByTestId("guide-arrival"), board = page.locator("cg-board");
  await expect(note).toContainText("The page clears while you solve");
  await expect(note.locator("svg")).toHaveCount(0);
  expect((await note.boundingBox())!.height).toBeLessThanOrEqual(44);
  await expect(page.getByTestId("puzzle-status")).toContainText("Your turn", { timeout: 30_000 });
  const before = (await board.boundingBox())!;
  expect(before.y + before.height).toBeLessThan(700);
  await page.keyboard.press("z");
  await expect(note).toHaveCount(0);
  await page.getByTestId("solo-all").click();
  await expect(note).toContainText("The page clears");
  // the first move puts the words away and leaves the board where it was
  const id = await page.locator("[data-puzzle-id]").getAttribute("data-puzzle-id");
  const puzzle = (JSON.parse(readFileSync(path.join(dir, "mix", "1500.json"), "utf8")) as string[][]).find((x) => x[0] === id)!;
  await page.getByLabel("Your move").fill(puzzle[2].split(" ")[1]);
  await page.getByLabel("Your move").press("Enter");
  await expect(note).toHaveText("");
  expect((await board.boundingBox())!.y).toBeCloseTo(before.y, 0);
  await page.goto("/guide");
  await expect(page.getByTestId("week-list").locator("li[data-done]")).toContainText("Only the board");
});

test("on a game's review the step is one slim line and the step buttons stay on the first screen", async ({ page }) => {
  test.setTimeout(300_000); // a real analysis: the review needs its evaluations
  await page.setViewportSize({ width: 1366, height: 700 });
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 240_000 });
  await page.goto("/guide");
  await page.locator("#try-review").click();
  await expect(page).toHaveURL(/\/games$/);
  await page.locator('a[href*="/games/"]:visible').first().click();
  const note = page.getByTestId("guide-arrival");
  await expect(note).toContainText("Look at each deciding moment yourself");
  await expect(note.locator("svg")).toHaveCount(0);
  expect((await note.boundingBox())!.height).toBeLessThanOrEqual(44);
  await expect(page.getByTestId("review-steps")).toBeInViewport({ ratio: 1 });
});

test("on a phone a step's page opens at its top, with the note in view", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await importFixture(page);
  await markDone(page);
  await page.goto("/de/guide");
  await page.locator("#try-thinking").click();
  await expect(page).toHaveURL(/\/de\/profile\/thinking$/);
  await expect(page.getByTestId("guide-arrival")).toBeInViewport();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});
