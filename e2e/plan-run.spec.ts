import { test, expect, type Page } from "@playwright/test";

const ended = (page: Page) => page.getByTestId("run-end");

/** One position: think for `seconds`, look at the solution, go on. */
async function position(page: Page, seconds: number) {
  const step = page.getByTestId("run-step");
  await expect(step.getByRole("button").first()).toBeVisible();
  await page.clock.runFor(seconds * 1000);
  const show = step.getByRole("button", { name: /^(Show solution|I'm ready)$/ }).first();
  const memory = (await show.textContent()) === "I'm ready";
  await show.click();
  if (memory) await step.getByRole("button", { name: "Submit" }).click();
  await step.getByRole("button", { name: /^(Next puzzle|Next|Continue|See how it went)$/ }).first().click();
  await page.clock.runFor(1000);
}

async function start(page: Page, minutes: number) {
  await page.clock.install({ time: new Date("2027-01-12T10:00:00") });
  await page.goto("/plan");
  await page.getByTestId("plan-pick").getByRole("radio", { name: `${minutes} min`, exact: true }).check();
  await page.getByTestId("plan-start").click();
  await expect(page).toHaveURL(/\/plan\/run$/);
}

// 408, 410, 411: the time chosen is the time it takes, whatever the player's speed, and no round is added unasked
for (const [minutes, seconds, positions] of [[5, 30, 10], [15, 90, 10]] as const)
  test(`a session of ${minutes} minutes at ${seconds} seconds a position ends after ${minutes} minutes`, async ({ page }) => {
    test.setTimeout(180_000);
    await start(page, minutes);
    let n = 0;
    while (!(await ended(page).isVisible())) {
      await position(page, seconds);
      expect(++n, "ends within one position of the chosen time").toBeLessThanOrEqual(positions + 1);
      await expect(page.getByTestId("run-step").or(ended(page)).first()).toBeVisible();
    }
    expect(n).toBeGreaterThanOrEqual(positions - 1);
    // what was done, with no praise; the day is on the week
    await expect(ended(page).getByRole("heading", { level: 1 })).toHaveText(new RegExp(`^(${minutes}|${minutes + 1}|${minutes + 2}) minutes\\. 0 of \\d+ found\\.$`));
    await expect(ended(page)).not.toContainText(/well done|great|streak/i);
    await expect(page.getByRole("button", { name: "5 more minutes" })).toBeVisible();
    await expect(page.getByRole("main").getByTestId("plan-week").locator('[aria-current="date"]')).toHaveText(/^Today\s*\d+ min$/);
    await ended(page).getByRole("link", { name: "Finish" }).or(ended(page).getByRole("button", { name: "Finish" })).click();
    await expect(page).toHaveURL(/\/plan$/); // the day is done there, and no more homework opens (453)
    await expect(page.getByRole("main").locator('[data-testid="plan-week"] li:has([aria-current="date"])')).toHaveAttribute("data-day", "done");
    await expect(page.getByTestId("plan-start")).toHaveText(`Start ${minutes} minutes`); // the choice is remembered
  });

test("a session waits while the player is away and goes on where it was", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, 5);
  await position(page, 40);
  await position(page, 40);
  const clock = page.getByTestId("run-clock");
  await expect(clock).toContainText("1 of 5 min");
  await page.goto("/plan");
  await page.clock.runFor(10 * 60_000); // ten minutes elsewhere
  // another length picked: the session under way is offered still, next to a new one
  await page.getByTestId("plan-pick").getByRole("radio", { name: "15 min", exact: true }).check();
  await expect(page.getByTestId("plan-start")).toHaveText("Start 15 minutes");
  await expect(page.getByTestId("plan-go-on")).toHaveText("Go on: 1 of 5 min");
  await page.getByTestId("plan-go-on").click();
  await expect(clock).toContainText("1 of 5 min");
  await expect(page.getByTestId("run-step")).toBeVisible();
  // "Stop here" ends it early and says the time it really took
  await clock.getByRole("button", { name: "Stop here" }).click();
  await expect(ended(page).getByRole("heading", { level: 1 })).toHaveText("1 minute. 0 of 2 found.");
  // stopped early is not lost: the plan page still offers the rest of it
  await page.goto("/plan");
  await page.getByTestId("plan-go-on").click();
  await expect(clock).toContainText("1 of 5 min");
  await expect(page.getByTestId("run-step")).toBeVisible();
});

test("the clock stands when nobody is there, says so, and goes on at a movement", async ({ page }) => {
  await start(page, 15);
  const clock = page.getByTestId("run-clock");
  await expect(page.getByTestId("run-step").getByRole("button").first()).toBeVisible();
  await page.clock.runFor(8 * 60_000);
  await expect(clock).toContainText("5 of 15 min");
  await expect(clock).toContainText("The clock is paused.");
  await page.mouse.move(200, 200);
  await page.mouse.move(210, 210);
  await expect(clock).not.toContainText("The clock is paused.");
  await page.clock.runFor(60_000);
  await expect(clock).toContainText("6 of 15 min");
});

// 431: the messages used to push the board down by more than a square, so a tap went to the wrong one
for (const [name, width, height, lang] of [["phone", 390, 844, ""], ["small phone", 320, 640, "/de"], ["computer", 1366, 768, ""]] as const)
  test(`nothing moves when the clock pauses or runs out: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install({ time: new Date("2027-01-12T10:00:00") });
    await page.goto(`${lang}/plan`);
    await page.getByTestId("plan-pick").getByRole("radio").nth(1).check(); // 15 minutes
    await page.getByTestId("plan-start").click();
    const clock = page.getByTestId("run-clock"), says = clock.locator('[role="status"]');
    await expect(page.getByTestId("run-step").getByRole("button").first()).toBeVisible();
    await page.clock.runFor(5000);
    const at = () => Promise.all([page.getByTestId("run-step"), clock.getByRole("button")].map((l) => l.boundingBox()));
    const before = await at();
    await expect(says).toBeEmpty();
    await page.clock.runFor(6 * 60_000);
    await expect(says).not.toBeEmpty(); // paused
    expect(await at()).toEqual(before);
    await page.mouse.move(5, 200);
    await page.mouse.move(9, 210);
    await expect(says).toBeEmpty();
    expect(await at()).toEqual(before);
    for (let i = 0; i < 3; i++) {
      await page.clock.runFor(4 * 60_000);
      await page.mouse.move(5, 200 + i);
    }
    await expect(says).not.toBeEmpty(); // over
    expect(await at()).toEqual(before);
    expect(await says.evaluate((e) => e.scrollHeight <= e.parentElement!.clientHeight)).toBe(true);
  });

// 434: Focus takes the page away, never the session's time or the way out of it
for (const [name, size] of Object.entries({ phone: { width: 390, height: 844 }, computer: { width: 1366, height: 768 } })) {
  test(`Focus keeps the session's time and "Stop here": ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await start(page, 15);
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Only the board", exact: true }).click();
    await expect(page.locator("nav.site-nav, .site-nav").first()).toBeHidden();
    const clock = page.getByTestId("run-clock"), stop = clock.getByRole("button", { name: "Stop here" });
    await expect(clock).toBeInViewport({ ratio: 1 });
    // the board stands whole on the screen beside it
    const board = (await main.locator("cg-board").first().boundingBox())!, box = (await clock.boundingBox())!;
    expect(board.y).toBeGreaterThanOrEqual(box.y + box.height);
    expect(board.y + board.height).toBeLessThanOrEqual(size.height);
    await stop.click();
    await expect(ended(page)).toBeVisible();
  });
}
