import { expect, test, type Page } from "@playwright/test";

// Places where someone new, or someone who can't see the board, was stuck or read a wrong sentence (358, 363–373).
const seed = async (page: Page, rows: Record<string, unknown[]>) => {
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === "blindspot" && d.version! > 1))).toBe(true);
  await page.evaluate((rows) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction(Object.keys(rows), "readwrite");
      for (const [store, all] of Object.entries(rows)) all.forEach((r) => tx.objectStore(store).put(r));
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), rows);
};
const missed = { key: "missed:p0", value: { due: 1, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 1, reps: 1, lapses: 0, state: 2, last_review: 0,
  puzzle: { id: "p0", fen: "6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1", moves: ["g8h8", "d1d8"], rating: 800, themes: ["backRankMate"] } } };
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); };

test("Otto's finished page and the short Index lead to what came back from the puzzles (363)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/otto");
  await expect(page.locator(".o-home[data-ready]")).toBeVisible();
  const book = { key: "ottoBook", value: { days: [{ at: today(), missed: [] }], back: [], at: today() } };
  await seed(page, { settings: [book] });
  await page.reload();
  await expect(page.getByTestId("otto-page")).toBeVisible();
  await expect(page.getByTestId("otto-back")).toBeVisible();
  await expect(page.getByTestId("otto-due")).toHaveCount(0);
  await seed(page, { settings: [missed] });
  await page.reload();
  await expect(page.getByTestId("otto-due").getByRole("link")).toHaveAttribute("href", "/due");
  await expect(page.getByTestId("otto-back")).toHaveCount(0); // "nothing comes back" would be wrong
  await page.locator("nav.site-nav").getByRole("button", { name: "Index" }).click();
  await expect(page.locator("#nav-index").getByRole("link", { name: "Due today" })).toHaveAttribute("href", "/due");
});

test("a round that is done never says nothing is due while more waits (367)", async ({ page }) => {
  await page.goto("/import");
  await seed(page, { settings: [missed, { key: "ottoSkipped", value: true }] });
  await page.evaluate((day) => localStorage.setItem("blindspot:session", JSON.stringify({ day, done: [], ended: true })), today());
  await page.goto("/");
  await expect(page.locator("#session-h")).toHaveText("There is more to repeat.");
});

test("a king typed in Spanish is not answered as a rook (444)", async ({ page }) => {
  await page.goto("/es/import");
  await seed(page, { settings: [missed] });
  await page.goto("/es/due");
  await page.getByRole("main").getByRole("button", { name: "Empezar" }).click();
  const status = page.getByRole("main").getByTestId("puzzle-status"), box = page.getByRole("main").getByLabel("Tu jugada");
  await box.fill("Rd4"); // the rey can't get there; Black has no rook
  await box.press("Enter");
  await expect(status).toContainText("Jugada ilegal: 'Rd4'");
  await expect(status.locator(".fig")).toHaveClass(/fig-K/);
});

test("our example in a lesson says why its move works (366)", async ({ page }) => {
  await page.goto("/learn/pawn_break");
  await expect(page.getByText("An example of ours, not from your games.")).toBeVisible();
  await expect(page.getByTestId("lesson-example-why")).toHaveCount(0); // not before the answer
  await page.getByLabel("Your move").fill("e5");
  await page.getByLabel("Your move").press("Enter");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("lesson-example-why")).toBeVisible();
});

test("a ringed square is also said in words, without its name (369)", async ({ page }) => {
  await page.goto("/blindfold/board");
  await expect(async () => {
    await page.getByRole("button", { name: "Start practice" }).click({ timeout: 2000 });
    await expect(page.getByTestId("lesson-step")).toHaveCount(0, { timeout: 2000 });
  }).toPass();
  const drill = page.getByTestId("drill"), question = page.getByTestId("blindfold-question");
  for (let i = 1; i <= 10; i++) {
    await expect(page.getByText(`Question ${i} of 10.`)).toBeVisible();
    if ((await drill.getAttribute("data-kind")) === "name") {
      const said = (await question.textContent())!, [, file, rank] = /file (\d) from the left and rank (\d) from the bottom/.exec(said)!;
      expect(said).not.toMatch(/[a-h][1-8]/);
      const ring = page.getByTestId("drill-board").locator("rect").first();
      expect([+file, +rank]).toEqual([Math.floor(+(await ring.getAttribute("x"))!) + 1, 8 - Math.floor(+(await ring.getAttribute("y"))!)]);
      return;
    }
    await page.getByRole("button", { name: "Show the answer" }).or(drill.getByRole("button")).first().click();
    await page.getByRole("button", { name: /Next/ }).click();
  }
  throw new Error("no ringed square in ten questions");
});

for (const [name, path, start, id] of [["an endgame", "/puzzles/endgames", null, "endgame-position"], ["a master's game", "/masters/guess", /^Play /, "guess-position"]] as const)
  test(`the position of ${name} is there to be read (358, 370)`, async ({ page }) => {
    await page.goto(path);
    if (start) await page.getByRole("button", { name: start }).first().click();
    else await page.getByTestId("endgame-next-opp-1").getByRole("button").or(page.getByTestId("endgame-next-opp-1")).last().click();
    await expect(page.getByTestId(id)).toContainText(/White: K[a-h][1-8].* Black: K[a-h][1-8]/);
  });

test("the empty Games, Profile and Import pages also lead to a bot (452)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  for (const path of ["/games", "/profile", "/import"]) {
    await page.goto(path);
    const bot = page.getByRole("main").getByRole("link", { name: "Play a bot" });
    await expect(bot).toHaveAttribute("href", "/openings/play");
    await expect(bot).not.toHaveClass(/btn-go/); // the quieter one
  }
});

test("the short Index has the plan and the profile (454)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/import");
  await seed(page, { settings: [{ key: "level", value: "new" }] });
  await page.reload();
  await page.locator("#nav-btn-menu").click();
  const index = page.locator("#nav-index");
  await expect(index.getByRole("link", { name: "Plan", exact: true })).toHaveAttribute("href", "/plan");
  await expect(index.getByRole("link", { name: "Profile", exact: true })).toHaveAttribute("href", "/profile");
});

test("the overview counts a plan session once, next to Today's rounds (462)", async ({ page }) => {
  await page.goto("/import");
  await seed(page, { settings: [{ key: `plan:time:${today()}:test`, value: 15 * 60_000 }],
    games: [{ id: "lichess:g1", source: "lichess", pgn: "1. e4 e5 *", date: Date.now(), white: "Me", black: "Other", result: "1-0", userColor: "white", speed: "rapid", importedAt: 0, analysis: "done" }] });
  await page.goto("/overview");
  await expect(page.getByTestId("overview-title")).toHaveText("This week: 1 session, 15 min.");
  await expect(page.getByTestId("overview-week").locator('tr[aria-current="date"]')).toContainText("15 min");
  await page.evaluate((day) => localStorage.setItem("blindspot:week", JSON.stringify([{ day, rounds: [{ pts: 1, ms: 9000 }] }])), today());
  await page.reload();
  await expect(page.getByTestId("overview-title")).toHaveText("This week: 1 session, 1 of 1.");
});
