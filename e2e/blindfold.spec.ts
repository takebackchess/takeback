import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Chess, type Square } from "chess.js";

const DIR = path.join(__dirname, "fixtures", "puzzles");
type Tuple = [string, string, string, number, string, string];
const MIX = JSON.parse(readFileSync(path.join(DIR, "mix/1500.json"), "utf8")) as Tuple[];

async function servePuzzles(page: Page) {
  const serve = (route: import("@playwright/test").Route) =>
    route.fulfill({ path: path.join(DIR, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
  await page.route("**/puzzles/**/*.json", serve);
  await page.route("**/puzzles/index.json", serve);
}

// Adds pass rows under the given stored ids, a second apart (the page must have opened the DB once).
async function seedPasses(page: Page, levels: number[]) {
  await page.goto("/blindfold");
  // Under load, a raw open() that beats Dexie's would create an empty database, and transaction() would throw inside
  // onsuccess, so evaluate never settled: wait for the read (the current stage is marked once the data is in).
  await expect(page.locator('[aria-current="step"]')).toBeVisible();
  await page.evaluate((levels) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      if (!open.result.objectStoreNames.contains("blindfoldRuns")) return rej(new Error("blindspot DB not created yet"));
      const tx = open.result.transaction("blindfoldRuns", "readwrite");
      levels.forEach((level, i) => tx.objectStore("blindfoldRuns").add({ level, result: "pass", score: 20, peeks: 0, at: 1000 * (i + 1) }));
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), levels);
}

// The lesson is in the served page, so a click can come before the page listens: click until the lesson has gone.
const startPractice = (page: Page) => expect(async () => {
  await page.getByRole("button", { name: "Start practice" }).click({ timeout: 2000 });
  await expect(page.getByTestId("lesson-step")).toHaveCount(0, { timeout: 2000 });
}).toPass();

// Answers a question of stage 1 from its words, or from the ring drawn on the board.
async function answerBoard(page: Page) {
  const kind = await page.getByTestId("drill").getAttribute("data-kind");
  const sq = /[a-h][1-8]/.exec((await page.getByTestId("blindfold-question").textContent())!)?.[0];
  if (kind === "find") return page.getByTestId("drill-board").getByRole("button", { name: sq!, exact: true }).click();
  let name: string;
  if (kind === "colour") name = ("abcdefgh".indexOf(sq![0]) + Number(sq![1])) % 2 ? "Dark" : "Light"; // a1: 0 + 1, dark
  else {
    const ring = page.getByTestId("drill-board").locator("rect").first();
    const [x, y] = [Number(await ring.getAttribute("x")), Number(await ring.getAttribute("y"))];
    name = "abcdefgh"[Math.floor(x)] + (8 - Math.floor(y));
  }
  await page.getByRole("button", { name, exact: true }).click();
}

// Replays the SAN moves, following each piece from its start square.
function movesAnswer(moves: string[], q: string): string {
  const m = /Where is the (white|black) (\w+)/.exec(q)!;
  const colour = m[1] === "white" ? "w" : "b";
  const type = { pawn: "p", knight: "n", bishop: "b", rook: "r", queen: "q", king: "k" }[m[2]]!;
  const c = new Chess();
  const where = new Map<string, string>(); // start square -> current square
  const moved = new Set<string>();
  for (const row of c.board()) for (const p of row) if (p) where.set(p.square, p.square);
  const idAt = (sq: string) => [...where].find(([, s]) => s === sq)?.[0];
  for (const san of moves) {
    const mv = c.move(san);
    const cap = mv.flags.includes("e") ? mv.to[0] + mv.from[1] : mv.to;
    const victim = mv.captured && idAt(cap);
    if (victim) where.delete(victim);
    const id = idAt(mv.from)!;
    where.set(id, mv.to);
    moved.add(id);
    if (mv.flags.includes("k") || mv.flags.includes("q")) {
      const k = mv.flags.includes("k");
      const rook = idAt((k ? "h" : "a") + mv.from[1])!;
      where.set(rook, (k ? "f" : "d") + mv.from[1]);
      moved.add(rook);
    }
  }
  const hits = [...moved].filter((id) => where.has(id)).map((id) => where.get(id)!)
    .filter((sq) => { const p = c.get(sq as Square); return p && p.color === colour && p.type === type; });
  return hits[0];
}

test("a new player starts at stage 1, and every stage is open", async ({ page }) => {
  await page.goto("/blindfold");
  await expect(page.locator('[aria-current="step"]')).toContainText("The empty board");
  await expect(page.getByRole("link", { name: "Start with stage 1" })).toHaveAttribute("href", "/blindfold/board");
  await expect(page.locator("main ol").getByRole("link")).toHaveCount(9);
  await page.getByRole("link", { name: "A whole game" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Stage 9: A whole game" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start practice" })).toBeVisible();
});

test("passes from the first five levels still count", async ({ page }) => {
  await seedPasses(page, [1, 2]);
  await page.goto("/blindfold");
  await expect(page.getByRole("link", { name: "Continue with stage 6" })).toBeVisible(); // after the moves stage, once level 2
  await expect(page.getByRole("listitem").filter({ hasText: "The empty board" })).toContainText("Rounds: 1, passed: 1");
  await page.goto("/blindfold/2"); // its old address
  await expect(page.getByRole("heading", { level: 1, name: "Stage 5: Follow the moves" })).toBeVisible();
});

test("stage 1: the lesson, then a round in which the board fades", async ({ page }) => {
  await page.goto("/blindfold/board");
  const words = page.getByTestId("lesson-step");
  await expect(words).toContainText("four quarters");
  await expect(async () => {
    await page.getByRole("button", { name: "Next picture" }).click();
    await expect(words).toContainText("landmarks", { timeout: 500 });
  }).toPass();
  await startPractice(page);
  const board = page.getByTestId("drill-board");
  for (const [i, aid] of [3, 3, 2, 2, 1, 1, 0, 0, 0, 0].entries()) {
    await expect(page.getByText(`Question ${i + 1} of 10. Right: ${i}`)).toBeVisible();
    await expect(board).toHaveAttribute("data-aid", String(aid));
    await expect(page.getByTestId("blindfold-question")).toBeFocused();
    await answerBoard(page);
    await expect(page.getByTestId("drill-feedback")).toHaveText("Right.");
    await expect(page.getByTestId("drill-feedback")).toBeFocused();
    await expect(board).toHaveAttribute("data-aid", "3"); // the answer is checked against the full board
    await page.getByRole("button", { name: i === 9 ? "Finish" : "Next question" }).click();
  }
  await expect(page.getByTestId("blindfold-result")).toHaveText("Passed: 10/10");
  await expect(page.getByText("With an empty frame: 4 of 4 right.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Next: Lines and diagonals" })).toBeVisible();
  // the run is written asynchronously: wait for its row before leaving the page
  await expect.poll(() => page.evaluate(() => new Promise<number>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const count = open.result.transaction("blindfoldRuns").objectStore("blindfoldRuns").count();
      count.onsuccess = () => { res(count.result); open.result.close(); };
    };
  }))).toBe(1);
  await page.goto("/blindfold");
  await expect(page.getByRole("link", { name: "Continue with stage 2" })).toBeVisible();
});

test("stage 1: a miss shows the square, and the keyboard reaches every square", async ({ page }) => {
  await page.goto("/blindfold/board");
  await startPractice(page);
  const sq = (await page.getByTestId("blindfold-question").textContent())!.match(/[a-h][1-8]/)![0]; // the first is always "Point to …"
  const cells = page.getByTestId("drill-board");
  await cells.getByRole("button", { name: "a1", exact: true }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(cells.getByRole("button", { name: "a2", exact: true })).toBeFocused();
  await page.keyboard.press("End");
  await expect(cells.getByRole("button", { name: "h2", exact: true })).toBeFocused();
  if (sq === "h2") await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("drill-feedback")).toHaveText(`Not right. Answer: ${sq}.`);
});

test("stage 5: step through an opening, then say where a piece is", async ({ page }) => {
  await page.goto("/blindfold/moves");
  await startPractice(page);
  const q = page.getByTestId("blindfold-question");
  const list = page.getByRole("list", { name: "Moves" });
  await expect(page.getByRole("main").getByRole("heading", { level: 2, name: "Follow the moves at your own pace" })).toBeFocused(); // what to do is heard at once (371)
  await page.getByRole("button", { name: "First move" }).click();
  while (await page.getByRole("button", { name: "Next move" }).count()) await page.getByRole("button", { name: "Next move" }).click();
  const items = await list.getByRole("listitem").allTextContents();
  await page.getByRole("button", { name: "Go to the question" }).click();
  await expect(q).toBeFocused();
  await expect(list).toHaveCount(0); // hidden while the question is asked
  const field = page.getByLabel("Or type it");
  await field.fill("z9");
  await field.press("Enter");
  await expect(page.getByText("Type a square like e4.")).toBeVisible();
  await field.fill(movesAnswer(items.map((t) => t.replace(/^\d+\.\s*/, "")), (await q.textContent())!));
  await field.press("Enter");
  await expect(page.getByTestId("drill-feedback")).toHaveText("Right.");
});

test("stage 6: a mate in one from the list of pieces", async ({ page }) => {
  await page.goto("/blindfold/mate");
  await startPractice(page);
  const text = (await page.getByTestId("drill").textContent())!;
  const c = new Chess();
  c.clear();
  for (const [colour, part] of [["w", /White: ([^.]*)\./], ["b", /Black: ([^.]*)\./]] as const)
    for (const [, letter, sq] of part.exec(text)![1].matchAll(/([KQRBN]?)([a-h][1-8])/g)) c.put({ color: colour, type: (letter || "p").toLowerCase() as "p" }, sq as Square);
  const mate = new Chess(c.fen()).moves().find((m) => m.endsWith("#"))!;
  await page.getByLabel("Your move").fill(mate);
  await page.getByLabel("Your move").press("Enter");
  await expect(page.getByTestId("drill-feedback")).toHaveText("Right.");
});

test("stage 7: look, hide, peek once, then solve by typing", async ({ page }) => {
  await servePuzzles(page);
  await page.goto("/blindfold/puzzles");
  await startPractice(page);
  const root = page.locator("[data-puzzle-id]");
  const id = (await root.getAttribute("data-puzzle-id"))!;
  const moves = MIX.find((t) => t[0] === id)![2].split(" ");
  const announce = page.getByTestId("blindfold-announce");
  await expect(announce).toContainText("White:");
  await page.getByRole("button", { name: "Hide the board" }).click();
  // the description is gone from every status line
  await expect(announce).toHaveText("Board hidden. Puzzle 1: your move.");
  const described = page.getByRole("status").filter({ hasText: "White:" });
  await expect(described).toHaveCount(0);
  await expect(page.getByLabel("Your move")).toBeFocused();
  await page.getByRole("button", { name: "Peek (2 s)" }).click();
  await expect(page.getByTestId("blindfold-peeks")).toHaveText("Peeks: 1");
  await expect(described).toHaveCount(1);
  await expect(described).toHaveCount(0, { timeout: 5000 });
  const input = page.getByLabel("Your move");
  for (let i = 1; i < moves.length; i += 2) {
    await input.fill(moves[i]);
    await input.press("Enter");
    if (i + 2 < moves.length) {
      await expect(page.getByTestId("blindfold-announce")).toContainText("Correct.");
      await expect(page.getByTestId("blindfold-reply")).toContainText(/You: .+Opponent: /); // seen, not only announced
    }
  }
  await expect(page.getByTestId("blindfold-outcome")).toHaveText("Solved.");
  await expect(announce).toHaveText("Solved. Puzzle 1 of 10.");
  await expect(page.getByTestId("blindfold-outcome")).toBeFocused();
  await expect(page.getByRole("button", { name: "Next puzzle" })).toBeVisible(); // Enter did not skip the puzzle
  await expect(page.getByRole("button", { name: "Peek (2 s)" })).toHaveCount(0); // the board itself is back
  await expect(page.locator("cg-board piece").first()).toBeVisible();
  await expect(page.getByTestId("blindfold-peeks")).toHaveText("Peeks: 1");
});

for (const [width, height] of [[1366, 650], [375, 812]] as const) {
  test(`stage 9: the reply is read, moves go in on the one board, and it all fits ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/blindfold/play?level=5");
    await startPractice(page);
    await expect(page.getByRole("radio", { name: /^Sprout/ })).toBeChecked(); // the lesson: begin with the weakest bot
    await page.getByRole("button", { name: "Start", exact: true }).click();
    const board = page.getByRole("group", { name: "Move entry grid" });
    const square = (sq: string) => board.getByRole("button", { name: sq, exact: true });
    const reply = page.getByTestId("blindfold-reply");
    await square("e2").click();
    await square("e4").click();
    await expect(reply).toContainText("You: e4");
    await expect(reply).toContainText(/Sprout: \S+/);
    const input = page.getByLabel("Your move");
    for (const part of [board, reply, input]) await expect(part).toBeInViewport({ ratio: 1 });
    await expect(page.locator("cg-board")).toHaveCount(0); // no second board

    await square("e1").click(); // refused, and said so where everyone can see it
    await square("e8").click();
    await expect(page.getByText("Not a legal move: 'e1e8'")).toBeVisible();
    await input.fill("Nf3");
    await input.press("Enter");
    await expect(reply).toContainText("You: Nf3");
    await expect(page.getByText("Not a legal move")).toHaveCount(0);

    await page.getByRole("button", { name: "Peek (2 s)" }).click();
    await expect(page.locator("cg-board piece").first()).toBeVisible();
    await expect(board).toBeVisible({ timeout: 5000 }); // back after two seconds
    await expect(reply).toContainText(/Sprout: \S+/); // your move again
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Resign" }).click();
    await expect(page.getByTestId("blindfold-result")).toContainText("Peeks: 1");
  });
}

// A bot that answers from a list, so the white a-pawn walks to b7 and may take on a8.
const PROMOTION = { white: ["a4", "axb5", "bxa6", "axb7"], bot: ["b7b5", "a7a6", "c8b7", "h7h6", "h6h5"] };
async function toPromotion(page: Page) {
  await page.addInitScript((replies) => {
    window.Worker = class extends EventTarget {
      onmessage: ((e: MessageEvent) => void) | null = null;
      postMessage({ id }: { id: number }) { setTimeout(() => this.onmessage?.(new MessageEvent("message", { data: { id, uci: replies.shift() } })), 20); }
      terminate() {}
    } as unknown as typeof Worker;
  }, PROMOTION.bot);
  await page.goto("/blindfold/play?level=5");
  await startPractice(page);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  for (const [i, san] of PROMOTION.white.entries()) {
    await page.getByLabel("Your move").fill(san);
    await page.getByLabel("Your move").press("Enter");
    await expect(page.getByTestId("blindfold-reply")).toContainText(["b5", "a6", "Bb7", "h6"][i]);
  }
}

for (const [width, height] of [[1366, 700], [375, 812]] as const) {
  test(`stage 9: promotion by click and by typing, without giving the position away ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await toPromotion(page);
    const board = page.getByRole("group", { name: "Move entry grid" });
    const square = (sq: string) => board.getByRole("button", { name: sq, exact: true });
    const choice = page.getByRole("group", { name: "Promote to" });
    const reply = page.getByTestId("blindfold-reply");

    // the pawn's own way to b8 is blocked: an ordinary refusal, no question that would tell there is a pawn
    await square("b7").click();
    await square("b8").click();
    await expect(page.getByText("Not a legal move: 'b7b8'")).toBeVisible();
    await expect(choice).toHaveCount(0);

    await square("b7").click();
    await square("a8").click();
    await expect(choice.getByRole("button", { name: "Queen" })).toBeFocused();
    for (const b of await choice.getByRole("button").all()) await expect(b).toBeInViewport({ ratio: 1 });
    await expect(page.locator("cg-board, piece")).toHaveCount(0); // words over the empty board, no pieces
    await page.keyboard.press("Escape");
    await expect(choice).toHaveCount(0);

    // typed without its piece: asked for, not refused and never a silent knight
    const input = page.getByLabel("Your move");
    for (const typed of ["bxa8", "b7a8"]) {
      await input.fill(typed);
      await input.press("Enter");
      await expect(page.getByText("Which piece? For example bxa8=Q.")).toBeVisible();
    }
    if (width === 375) {
      await input.fill("bxa8=R");
      await input.press("Enter");
      await expect(reply).toContainText("You: bxa8=R");
    } else {
      await square("b7").click();
      await square("a8").click();
      await choice.getByRole("button", { name: "Knight" }).click();
      await expect(reply).toContainText("You: bxa8=N");
      await expect(input).toHaveValue(""); // what was typed before went with its position
    }
    await expect(reply).toContainText("Sprout: h5");
  });
}

test("stage 8: what you chose to see stays for the second ending", async ({ page }) => {
  // the first ending of seed 185: white Kd8, Qb4 against Ka6. Kc7 mates next move, whatever black answers
  await page.addInitScript(() => { Math.random = () => 185.5 / 2 ** 32; });
  await page.goto("/blindfold/play?level=4");
  await startPractice(page);
  const hide = page.getByRole("button", { name: "Hide the board" });
  const showMoves = page.getByRole("checkbox", { name: "Show moves" });
  const input = page.getByLabel("Your move");
  await hide.click();
  await showMoves.check();
  await page.getByRole("radio", { name: "Last move" }).check();
  const c = new Chess("3K4/8/k7/8/1Q6/8/8/8 w - - 0 1");
  await input.fill(c.move("Kc7").san);
  await input.press("Enter");
  const said = page.getByTestId("blindfold-reply").getByText(/^Stockfish: /);
  await expect(said).toBeVisible({ timeout: 20_000 }); // the engine loads first
  c.move((await said.textContent())!.slice("Stockfish: ".length));
  await input.fill(c.moves().find((m) => m.endsWith("#"))!);
  await input.press("Enter");
  await page.getByRole("button", { name: "Next endgame" }).click();
  await hide.click();
  await expect(page.getByRole("heading", { name: "Endgame 2 of 2: King and rook" })).toBeVisible();
  await expect(showMoves).toBeChecked();
  await expect(page.getByRole("radio", { name: "Last move" })).toBeChecked();
});
