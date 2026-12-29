import { test, expect } from "@playwright/test";
import { TAGS, TAGS_VERSION } from "../lib/analysis/tags";

test("/learn explains every mistake tag, with stable ids, and the footer links to it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Chess words" }).click();
  await expect(page).toHaveURL(/\/learn#glossary$/);
  await expect(page.getByRole("heading", { level: 1, name: "Lessons and chess words" })).toBeVisible();
  for (const tag of TAGS) await expect(page.locator(`[id="${tag}"] dt`)).toHaveCount(1);
  await expect(page.locator("#hung_piece dt")).toHaveText("Hung piece");
  await expect(page.locator("#centipawn dt")).toHaveText("Centipawn");

  await page.goto("/de/learn#missed_fork");
  await expect(page.locator("#missed_fork dt")).toHaveText("Verpasste Gabel");
});

test("/learn gives a strong player the strong texts", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("group", { name: "Your level" }).getByRole("radio", { name: "Strong player" }).check();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  await page.goto("/learn");
  await expect(page.locator("#opening_error dd").first()).toContainText("move order");
  await expect(page.locator("#endgame_technique dd").first()).toContainText("rook ending");
  await expect(page.locator("#allowed_counterplay dd").first()).toContainText("prophylaxis");
  await expect(page.locator("#defence dd").last()).toContainText("most stubborn defence");
  await expect(page.locator("#hung_piece dd").first()).not.toContainText("for free");
});

test("/learn lists sixteen lessons in five groups", async ({ page }) => {
  await page.goto("/learn");
  const lessons = page.getByTestId("lessons");
  await expect(lessons.getByRole("heading", { level: 3 })).toHaveText(["Tactics", "Mate", "Your opponent's ideas", "Technique", "Positional play"]);
  await expect(lessons.getByRole("listitem")).toHaveCount(16);
  await expect(lessons.getByRole("link", { name: "Start the lesson: Pawn breaks" })).toHaveAttribute("href", "/learn/pawn_break");
  // each one is a drawn cover, and the drawing opens the lesson too
  await expect(lessons.locator(".c-cover .c-in svg")).toHaveCount(16);
  await lessons.getByRole("listitem").filter({ hasText: "Pawn breaks" }).click({ position: { x: 60, y: 60 } });
  await expect(page).toHaveURL(/\/learn\/pawn_break$/);
});

// no engine and no puzzle file: with no games the lesson has nothing of the player's to build from
test("a lesson built from your own games alone says what it needs when there are too few", async ({ page }) => {
  await page.goto("/learn/pawn_break");
  // it opens with a board all the same: one position of ours to try, then the text with its line (350)
  await expect(page.getByText("An example of ours, not from your games.")).toBeVisible();
  await page.getByLabel("Your move").fill("e5");
  await page.getByLabel("Your move").press("Enter");
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  await page.getByRole("button", { name: "Continue" }).click();
  const few = page.getByTestId("lesson-few");
  await expect(few.locator("cg-board")).toBeVisible();
  await expect(few.getByRole("heading", { level: 1, name: "Pawn breaks" })).toBeVisible();
  await expect(few.getByTestId("lesson-questions").getByRole("listitem")).toHaveCount(3);
  await expect(few.getByTestId("lesson-rule")).toContainText("look for the pawn break first");
  await expect(few.getByRole("status")).toHaveText("The full lesson is made from your own games. It needs 3 positions like this one; so far 0 can be used.");
  await expect(few.getByRole("link", { name: "All lessons" })).toHaveAttribute("href", "/learn");
  await expect(few.getByRole("link", { name: "Positional exercises" })).toHaveCount(0); // made from your games as well: nothing there yet
  await expect(few.getByRole("link", { name: "Import your games" })).toHaveAttribute("href", "/import");
});

// the button that leads on is a screen below the board on a phone, and the page used to stay down there
test("on a phone each next step of a lesson opens with its board and heading in view", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/learn/missed_pin");
  await page.getByRole("button", { name: "Show solution" }).click();
  const heading = page.locator("#lesson-h"), inView = (sel: string) => page.locator(sel).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= document.querySelector(".site-nav")!.getBoundingClientRect().bottom - 1 && r.bottom <= innerHeight;
  });
  for (const title of ["Pins", "A solved example"]) {
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(heading).toHaveText(title);
    await expect.poll(() => inView("cg-board")).toBe(true);
    expect(await inView("#lesson-h")).toBe(true);
    expect(await page.evaluate(() => !!document.activeElement?.closest("section[aria-labelledby=lesson-h]"))).toBe(true);
  }
});

// b4 wins a piece and keeps White at +2.7; Bxc5 gives +4.1. And a lesson kept from before its labels were corrected
test("a good move that is not the strongest is no miss, and a lesson whose position lost its label starts anew", async ({ page }) => {
  await page.goto("/learn");
  await expect(page.getByTestId("lessons")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const label = (tags: string[]) => page.evaluate(({ tags, v }) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "mistakes"], "readwrite");
      tx.objectStore("games").put({ id: "seed", source: "pgn", white: "a", black: "b", userColor: "white", result: "*", date: Date.now(), pgn: "", importedAt: 0, analysis: "done", tagsVersion: v });
      tx.objectStore("mistakes").put({ id: "seed:21", gameId: "seed", ply: 21, fen: "2rq1rk1/pppb1ppp/3p4/n1bPp3/8/N1PPBN2/PP3PPP/R2Q1RK1 w - - 1 11",
        playedUci: "d1d2", bestUci: "e3c5", tags, winDrop: 40, phase: "middlegame", cls: "blunder" });
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), { tags, v: TAGS_VERSION });
  await label(["missed_pin"]);
  await page.goto("/learn/missed_pin");
  const lesson = page.locator("section[aria-labelledby=lesson-h]"), box = page.getByLabel("Your move"), status = page.getByTestId("puzzle-status");
  await expect(lesson).toContainText("A position from one of your games.");
  await box.fill("b4");
  await box.press("Enter");
  await expect(status).toContainText("After b4 you are still winning, but there is a stronger move. Try again.", { timeout: 40_000 });
  await box.fill("Bxc5");
  await box.press("Enter");
  await expect(lesson).toContainText("Found");
  await label(["hung_piece"]);
  await page.reload();
  await expect(page.getByTestId("lesson-steps").locator("[aria-current=step]")).toContainText("Try");
  await expect(lesson).toContainText("You have no missed position on this yet, so here is a puzzle.");
});
