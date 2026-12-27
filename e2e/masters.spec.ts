import { test, expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { importFixture } from "./helpers";

// The e2e suite never calls the real explorer: /api/explorer is served from fixtures keyed by FEN.
const key = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
const after = (...sans: string[]) => { const c = new Chess(); sans.forEach((s) => c.move(s)); return c.fen(); };
const AFTER_D4 = {
  total: 900_000,
  moves: [
    { uci: "g8f6", san: "Nf6", games: 600_000, white: 220_000, draws: 260_000, black: 120_000 },
    { uci: "d7d5", san: "d5", games: 250_000, white: 90_000, draws: 110_000, black: 50_000 },
    { uci: "e7e6", san: "e6", games: 50_000, white: 20_000, draws: 20_000, black: 10_000 },
  ],
  topGames: [
    { id: "aaaaaaaa", white: "Kasparov, G.", black: "Karpov, A.", year: 1985, winner: "white" },
    { id: "bbbbbbbb", white: "Carlsen, M.", black: "Anand, V.", year: 2013, winner: null },
  ],
};

async function serveExplorer(page: Page, unauthorized = new Set<string>()) {
  const seen: string[] = [];
  await page.route("**/api/explorer**", (route) => {
    const fen = new URL(route.request().url()).searchParams.get("fen")!;
    seen.push(fen);
    if (unauthorized.has(key(fen)) && route.request().headers()["x-lichess-token"]) return route.fulfill({ status: 401, json: { error: "unauthorized" } });
    if (key(fen) === key(after("d4"))) return route.fulfill({ json: { fen, ...AFTER_D4 } });
    return route.fulfill({ json: { fen, total: 0, moves: [], topGames: [] } });
  });
  return seen;
}

test("token settings: save, masked, remove", async ({ page }) => {
  await page.goto("/masters");
  await expect(page.getByRole("heading", { level: 1, name: "Masters" })).toBeVisible();
  await expect(page.getByTestId("masters-token-note")).toContainText("Master moves need no token");
  await page.getByTestId("masters-token-note").getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings#token-h$/);
  const input = page.getByLabel("Lichess API token");
  await expect(input).toHaveAttribute("type", "password");
  await expect(page.getByRole("link", { name: /Create a token/ })).toHaveAttribute("href", "https://lichess.org/account/oauth/token/create");
  await expect(page.getByText("No scopes needed")).toBeVisible();
  await input.fill("test-token");
  await page.getByRole("button", { name: "Save token" }).click();
  await expect(page.getByRole("region", { name: "Lichess token" }).getByRole("status")).toHaveText("Token saved.");
  await page.reload();
  await expect(page.getByLabel("Lichess API token")).toHaveValue("test-token");
  await page.getByRole("button", { name: "Remove token" }).click();
  await expect(page.getByRole("region", { name: "Lichess token" }).getByRole("status")).toHaveText("Token removed.");
  await expect(page.getByLabel("Lichess API token")).toHaveValue("");
  await page.reload();
  await expect(page.getByLabel("Lichess API token")).toHaveValue("");
});

test("masters in review: no token, with a token, rejected token", async ({ page }) => {
  test.setTimeout(420_000);
  const seen = await serveExplorer(page, new Set([key(after("d4", "Nf6"))]));
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });
  const review = `/games/${encodeURIComponent("lichess:HqjDTU4A")}`;
  const panel = page.getByRole("region", { name: "Masters in this position" });

  // No token and not signed in: the masters' database needs none, so the moves show.
  await page.goto(review);
  await page.getByTestId("move").first().click();
  await expect(panel.getByRole("table").first()).toBeVisible();

  await page.goto("/settings#token-h");
  await page.getByLabel("Lichess API token").fill("test-token");
  await page.getByRole("button", { name: "Save token" }).click();
  await expect(page.getByRole("region", { name: "Lichess token" }).getByRole("status")).toHaveText("Token saved.");

  // With a token, at ply 1 (after 1. d4): the game went on with 1... Nf6.
  await page.goto(review);
  await page.getByTestId("move").first().click();
  const table = panel.getByRole("table").first(); // the masters' moves; the model games are a second table
  await expect(table).toBeVisible();
  const played = table.locator('tr[aria-current="true"]');
  await expect(played).toHaveCount(1);
  await expect(played).toContainText("Nf6");
  await expect(played).toContainText("(played)");
  await expect(played).toContainText("37%"); // white 220k of 600k
  const games = panel.getByRole("link", { name: /Kasparov, G\.–Karpov, A\., 1985/ });
  await expect(games).toHaveAttribute("href", "https://lichess.org/aaaaaaaa");
  await expect(panel.getByRole("table", { name: "Model games" }).getByRole("link")).toHaveCount(2);

  // Ply 3 (after 2. c4): no master games in the fixture.
  await page.getByTestId("move").nth(2).click();
  await expect(panel).toContainText("Masters have left this position.");

  // Ply 2 (after 1... Nf6): Lichess rejects the token.
  await page.getByTestId("move").nth(1).click();
  await expect(panel).toContainText("Lichess rejected the token. Check or replace it.");

  // Back to ply 1: served from the cache.
  const before = seen.length;
  await page.getByTestId("move").first().click();
  await expect(table).toBeVisible();
  expect(seen.length).toBe(before);

  // "Use online sources" switched off: the table goes, and no position is asked about
  await page.evaluate(() => new Promise<void>((res) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("settings", "readwrite");
      tx.objectStore("settings").put({ key: "engine", value: { cloud: false } });
      tx.oncomplete = () => res();
    };
  }));
  const asked = seen.length;
  await page.goto(`${review}?ply=5`);
  await expect(page.getByTestId("move").first()).toBeVisible();
  await page.waitForTimeout(1500); // past the lookup's delay
  await expect(panel).toHaveCount(0);
  expect(seen).toHaveLength(asked);
});

test("opening gaps: your first move out of master theory", async ({ page }) => {
  test.setTimeout(420_000);
  const mv = (uci: string, san: string, games: number) => ({ uci, san, games, white: games / 2, draws: games / 4, black: games / 4 });
  const BOOK: Record<string, object> = {
    [key(after())]: { total: 2_000_000, moves: [mv("e2e4", "e4", 1_000_000), mv("d2d4", "d4", 900_000)], topGames: [] },
    [key(after("d4"))]: AFTER_D4,
    // 1. d4 Nf6: c4 and Nc3 are left out, so you (White, game 1) leave book with 2. c4 and in game 2 your opponent leaves first with 2. Nc3.
    [key(after("d4", "Nf6"))]: { total: 400_000, moves: [mv("g1f3", "Nf3", 200_000), mv("c1g5", "Bg5", 100_000), mv("c1f4", "Bf4", 50_000)], topGames: [] },
  };
  const seen: string[] = [];
  await page.route("**/api/explorer**", (route) => {
    const fen = new URL(route.request().url()).searchParams.get("fen")!;
    seen.push(fen);
    return route.fulfill({ json: { fen, total: 0, moves: [], topGames: [], ...BOOK[key(fen)] } });
  });
  await importFixture(page);
  await expect(page.locator('tbody tr[data-analysis="done"]')).toHaveCount(2, { timeout: 300_000 });

  // not signed in and no token: the masters' database needs none
  await page.goto("/masters");
  const gaps = page.getByRole("region", { name: "Opening gaps" });
  // it goes on after the page is left (one lookup a second, so it can't be done yet)
  await expect(gaps).toContainText("This goes on in the background");
  await page.getByRole("navigation").getByRole("link", { name: "Plan" }).first().click();
  await expect(page).toHaveURL(/\/plan$/);
  const left = seen.length;
  await expect.poll(() => seen.length, { timeout: 15_000 }).toBeGreaterThan(left);
  await page.goBack();

  await expect(gaps).toContainText("Checked 2 of 2 games. Your opponent left book first in 1 game.");
  const rows = gaps.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3 }) });
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByRole("heading")).toHaveText("1. d4 Nf6 2. ?");
  await expect(rows.first()).toContainText("You played c4");
  await expect(rows.first()).toContainText("Masters played Nf3, Bg5, Bf4");
  await expect(rows.first()).toContainText("1 game, your score 1 of 1");
  await expect(rows.first().getByRole("link", { name: "Review the game vs night-king96" })).toHaveAttribute("href", `/games/${encodeURIComponent("lichess:HqjDTU4A")}?ply=3`);

  // A second visit shows what is kept: nothing is looked up again.
  const before = seen.length;
  await page.reload();
  await expect(gaps).toContainText("Checked 2 of 2 games.");
  await expect(gaps).not.toContainText("goes on in the background");
  await expect(rows).toHaveCount(1);
  await page.waitForTimeout(2500); // longer than the pace between two lookups
  expect(seen.length).toBe(before);
});

const LESSON = (id: string, lang?: string) => JSON.parse(readFileSync(path.join(__dirname, "..", "public", "masters", "lessons", `${id}${lang ? `.${lang}` : ""}.json`), "utf8"));
const CLASSICS = JSON.parse(readFileSync(path.join(__dirname, "..", "public", "masters", "classics.json"), "utf8")).games;

test("guess the master's move: score a guess, finish early, best on /masters", async ({ page }) => {
  const g = CLASSICS[0];
  const master = g.moves[10]; // the first guess is at move 6; the opening is played for you
  await page.goto("/masters/guess");
  await expect(page.getByRole("heading", { level: 1, name: "Guess the master's move" })).toBeVisible();
  await page.getByRole("button", { name: `Play ${g.white} – ${g.black}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${g.white} – ${g.black}` })).toBeVisible();
  await expect(page.getByTestId("guess-score")).toHaveText("Score: 0 / 0 (0 moves)");

  const input = page.getByLabel("Your move");
  await input.fill("Ke8"); // not legal for the side to move
  await input.press("Enter");
  await expect(page.getByText("Not a legal move: 'Ke8'")).toBeVisible();

  await input.fill(master);
  await input.press("Enter");
  await expect(page.getByTestId("guess-score")).toHaveText("Score: 10 / 10 (1 move)");
  await expect(page.getByText("10 / 10", { exact: true })).toBeVisible();
  // on to the first move with a note
  for (const san of [12, 14, 16, 18].map((ply) => g.moves[ply])) {
    await input.fill(san);
    await input.press("Enter");
  }
  await expect(page.getByText(LESSON("opera", "en").notes[19])).toBeVisible();

  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByTestId("guess-result")).toHaveText("Score: 50 / 50 (5 moves)");

  await page.getByRole("button", { name: "Choose another game" }).click();
  await expect(page.getByRole("list", { name: "Classic games" }).getByRole("listitem").first()).toContainText("Your best: 50 / 50");
  await page.goto("/masters");
  await expect(page.getByRole("region", { name: "Guess the master's move" }).getByRole("table")).toContainText("50 / 50");
});

test("guess the master's move: a different move is scored by the engine", async ({ page }) => {
  test.setTimeout(120_000);
  const g = CLASSICS[0];
  const c = new Chess();
  g.moves.slice(0, 10).forEach((m: string) => c.move(m));
  const other = c.moves().find((m) => m !== g.moves[10])!;
  await page.goto("/masters/guess");
  await page.getByRole("button", { name: `Play ${g.white} – ${g.black}` }).click();
  await page.getByLabel("Your move").fill(other);
  await page.getByLabel("Your move").press("Enter");
  await expect(page.getByTestId("guess-score")).toHaveText(/^Score: ([0-9]|10) \/ 10 \(1 move\)$/, { timeout: 90_000 });
  await expect(page.getByText(`You: ${other}`)).toBeVisible();
});

test("a game lesson from start to end: moves to find, a wrong try, a hint, stop and go on, done", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { steps } = LESSON("opera"), moves: string[] = CLASSICS[0].moves;
  await page.goto("/masters");
  await page.getByRole("link", { name: "Start with Morphy's opera game" }).click();
  await expect(page).toHaveURL(/\/masters\/lessons\/opera$/);
  await expect(page.getByRole("heading", { level: 1, name: "Morphy's opera game" })).toBeVisible();
  await page.getByRole("button", { name: "Start the lesson" }).click();

  const at = page.getByTestId("lesson-at"), say = page.getByTestId("lesson-say"), input = page.getByLabel("Or type your move");
  const play = async (san: string) => { await input.fill(san); await input.press("Enter"); };
  let tasks = 0;
  for (const [i, s] of steps.entries()) {
    await expect(at).toContainText(`Step ${i + 1} of ${steps.length}`);
    if (s.task) {
      await expect(page.getByTestId("lesson-ask")).toBeVisible();
      if (++tasks === 1) {
        await play(s.task.tries[0].move);
        await expect(say).toContainText("Two pawns are not enough for a bishop.");
        await page.getByRole("button", { name: "Try again" }).click();
        await page.getByRole("button", { name: "Hint" }).click();
        await expect(say).toContainText("From which square does the queen see both?");
      }
      if (tasks === 3) { // a wrong move the lesson knows: a miss, though no hint was taken
        const wrong = s.task.tries.find((x: { good?: true }) => !x.good)!.move;
        await play(wrong);
        await expect(say).toContainText(`Not ${wrong}`);
        await page.getByRole("button", { name: "Try again" }).click();
      }
      if (tasks === 2) await page.getByRole("button", { name: "Show me" }).click();
      else await play(moves[s.to - 1]);
      await expect(say).toContainText(tasks === 2 ? "The move is" : "Right:");
    }
    if (i === 4) {
      // stop here; the list says where you are, and the lesson opens there again
      // (once the step is saved: a page load right after the click can come before it)
      await expect.poll(() => page.evaluate(() => new Promise<number>((res) => {
        const open = indexedDB.open("blindspot");
        open.onsuccess = () => {
          const get = open.result.transaction("settings").objectStore("settings").get("gameLesson:opera");
          get.onsuccess = () => { open.result.close(); res(get.result?.value.at); };
        };
      }))).toBe(5);
      await page.goto("/masters");
      await expect(page.getByTestId("lesson-state").first()).toHaveText(`Step 5 of ${steps.length}`);
      await page.getByRole("link", { name: "Go on with: Morphy's opera game" }).click();
      await expect(at).toContainText(`Step 5 of ${steps.length}`);
      // its moves play through; then the arrow keys step back, and forward to the next step
      const now = page.getByTestId("lesson-moves").locator('[aria-current="step"]');
      await expect(now).toHaveText("c6");
      await page.keyboard.press("ArrowLeft");
      await expect(now).not.toHaveText("c6");
      await page.keyboard.press("ArrowRight");
      await expect(now).toHaveText("c6");
      await page.keyboard.press("ArrowRight");
      continue;
    }
    await page.getByRole("button", { name: i === steps.length - 1 ? "Finish" : "Next", exact: true }).click();
  }
  await expect(page.getByTestId("lesson-takeaways").getByRole("listitem")).toHaveCount(3);
  await expect(page.getByTestId("lesson-result")).toHaveText(`Found at the first try: ${tasks - 3} of ${tasks} moves`);
  await expect(page.getByRole("link", { name: "Next lesson: The king's walk" })).toHaveAttribute("href", "/masters/lessons/lasker-thomas");
  await page.getByRole("link", { name: "Guess the whole game" }).click();
  await expect(page.getByTestId("guess-score")).toBeVisible(); // the game itself, not the list to choose from
  await page.goto("/masters");
  await expect(page.getByTestId("lesson-state").first()).toHaveText("Done");
  await expect(page.getByRole("link", { name: "Next lesson: The king's walk" })).toBeVisible();
});

test("a lesson left while the engine looks at your move asks again when you come back", async ({ page }) => {
  // the engine's file never arrives, so its answer is always still to come
  await page.route(/stockfish.*\.(js|wasm)/i, () => {});
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/masters");
  await page.getByRole("link", { name: "Start with Morphy's opera game" }).click();
  await page.getByRole("button", { name: "Start the lesson" }).click();
  const input = page.getByLabel("Or type your move"), waiting = page.getByText("Looking for the answer to your move");
  const first = LESSON("opera").steps.findIndex((s: { task?: unknown }) => s.task);
  for (let i = 0; i < first; i++) {
    await expect(page.getByTestId("lesson-at")).toContainText(`Step ${i + 1} of`);
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await input.fill("a3");
  await input.press("Enter");
  await expect(waiting).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/masters$/);
  await page.goForward();
  await expect(page.getByTestId("lesson-ask")).toBeVisible();
  await expect(waiting).toBeHidden();
  await expect(input).toBeEnabled();
  await input.fill(CLASSICS[0].moves[LESSON("opera").steps[first].to - 1]);
  await input.press("Enter");
  await expect(page.getByTestId("lesson-say")).toContainText("Right:");
});

test("an address that names no lesson is not found", async ({ page }) => {
  await page.goto("/masters/lessons/nope");
  await expect(page).toHaveTitle(/not found/i);
  await expect(page.getByTestId("lesson-at")).toHaveCount(0);
});
