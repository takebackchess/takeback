import { test, expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";

// A stand-in for the Lichess tablebase: every move of yours keeps the win, and the defence plays a scripted line.
const REPLIES = ["d8c7", "c7c6"];
async function stubTablebase(page: Page) {
  const asked: string[] = [];
  await page.route("https://tablebase.lichess.ovh/**", (route) => {
    const fen = new URL(route.request().url()).searchParams.get("fen") ?? "";
    asked.push(fen);
    const c = new Chess(fen);
    const legal = c.moves({ verbose: true }).map((m) => ({ uci: m.from + m.to + (m.promotion ?? ""), san: m.san }));
    const yours = c.turn() === "w";
    const first = legal.find((m) => REPLIES.includes(m.uci));
    const moves = yours ? legal.map((m) => ({ ...m, category: "loss" })) : [first!, ...legal.filter((m) => m !== first)].map((m) => ({ ...m, category: "win" }));
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ category: yours ? "win" : "loss", dtz: 5, dtm: null, checkmate: false, moves }) });
  });
  return asked;
}

const cards = (page: Page) => page.evaluate(() => new Promise<string[]>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const all = open.result.transaction("settings").objectStore("settings").getAllKeys();
    all.onsuccess = () => { res((all.result as string[]).filter((k) => k.startsWith("endgame:"))); open.result.close(); };
  };
}));

test("endgame syllabus: play a key-squares position to a win against the tablebase; it is scheduled", async ({ page }) => {
  const asked = await stubTablebase(page);
  await page.goto("/puzzles/endgames");
  await expect(page.getByRole("heading", { level: 1, name: "Endgame syllabus" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Rook endings" })).toBeVisible();
  // the next new position at the top; chapters fold, only the one holding it open
  await expect(page.getByTestId("endgame-next-opp-1")).toContainText("The opposition");
  await expect(page.getByTestId("endgame-chapter-kp-opposition")).toHaveAttribute("open", "");
  const chapter = page.getByTestId("endgame-chapter-kp-key-squares");
  await expect(chapter).not.toHaveAttribute("open", "");
  await chapter.locator("summary").click();
  const row = page.getByTestId("endgame-key-1");
  await expect(row).toContainText("New");
  await expect(row).toContainText("Position 1: White to play and win"); // numbered within its group
  await expect(row).not.toContainText("Push with tempo"); // the idea gives the solution away: hidden until played
  await row.getByRole("button", { name: /Start/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Key squares" })).toBeFocused();
  await expect(page.getByTestId("endgame-task")).toHaveText("White to play and win");

  const input = page.getByLabel("Your move");
  const moves = page.getByRole("list", { name: "Moves" });
  for (const [mine, theirs] of [["d7", "Kc7"], ["Ke7", "Kc6"]]) {
    await expect(input).not.toHaveAttribute("aria-disabled", "true");
    await input.fill(mine);
    await input.press("Enter");
    await expect(page.locator('[data-sign="right"]').first()).toBeVisible(); // it keeps the win: green
    await expect(moves).toContainText(theirs);
    await expect(page.locator("[data-sign]")).toHaveCount(0); // the reply is only the last move: yellow
    await expect(page.locator("cg-board square.last-move")).toHaveCount(2);
  }
  await expect(input).not.toHaveAttribute("aria-disabled", "true");
  await input.fill("d8=Q");
  await input.press("Enter");
  const result = page.getByTestId("endgame-result");
  await expect(result).toHaveText("Passed");
  await expect(page.getByRole("group", { name: "Passed" })).toBeFocused();
  await expect(page.getByLabel("Your move")).toHaveCount(0); // the move box goes once it is over
  await expect(page.getByTestId("endgame-band").getByText("Converted: the rest is routine.")).toBeVisible();
  await expect(page.getByTestId("endgame-say")).toContainText(/^Your move: .+\. Passed\. Converted: the rest is routine\.$/);
  await expect(moves.getByRole("listitem").first()).toHaveText("1. d7 Kc7"); // numbered, a full move an item
  await expect(page.getByRole("button", { name: "Give up" })).toHaveCount(0); // the position is over
  const next = page.getByRole("button", { name: "Next position" });
  await expect(next).toBeVisible();
  expect(asked.length).toBeGreaterThan(0);
  await expect.poll(() => cards(page)).toEqual(["endgame:key-1"]);

  // the next one due, else the next new one in the syllabus: the opposition comes first
  await next.click();
  await expect(page.getByRole("heading", { level: 2, name: "The opposition" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Give up" })).toBeVisible();
  await page.getByRole("button", { name: "All positions" }).click();
  await expect(page.getByTestId("endgame-key-1")).toContainText("Learning, next in 3 days"); // never twice in one day (415)
  await expect(page.getByTestId("endgame-key-1")).toContainText("Push with tempo"); // played: the idea shows
});

// A drawn stand-in: every move keeps the draw, and the attacker has one scripted move a turn (so it asks nothing more).
async function stubDraw(page: Page, script: string[]) {
  await page.route("https://tablebase.lichess.ovh/**", (route) => {
    const c = new Chess(new URL(route.request().url()).searchParams.get("fen") ?? "");
    const legal = c.moves({ verbose: true }).map((m) => ({ uci: m.from + m.to + (m.promotion ?? ""), san: m.san, category: "draw" }));
    const moves = c.turn() === "w" ? legal.filter((m) => script.includes(m.uci)) : legal;
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ category: "draw", dtz: 0, dtm: 0, checkmate: false, moves }) });
  });
}

test("endgame syllabus on a phone: the move box on the first screen; a trade into rook against rook ends the hold", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await stubDraw(page, ["h1h2"]);
  await page.goto("/puzzles/endgames?id=rbr-1"); // rook and bishop against rook: hold for 25 moves
  await expect(page.getByTestId("endgame-task")).toHaveText("Black to play and draw");
  const input = page.getByLabel("Your move");
  await expect(input).not.toHaveAttribute("aria-disabled", "true");
  // the band (task, progress, actions) sits under the board, the move box under it, all inside 812 px
  const board = (await page.locator("cg-board").boundingBox())!;
  const band = (await page.getByTestId("endgame-band").boundingBox())!;
  const giveUp = (await page.getByRole("button", { name: "Give up" }).boundingBox())!;
  const box = (await input.boundingBox())!;
  expect(band.y).toBeGreaterThan(board.y + board.height);
  expect(giveUp.y).toBeLessThan(box.y);
  expect(box.y + box.height).toBeLessThanOrEqual(812);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByText("The attacker is the Lichess tablebase")).toBeVisible(); // not "the defence" in a draw

  await input.fill("Rc7");
  await input.press("Enter");
  await expect(page.getByRole("list", { name: "Moves" })).toContainText("Rh2");
  await expect(page.getByTestId("endgame-progress")).toHaveText("Move 1 of 25");
  await input.fill("Rxc4"); // rook against rook: nothing left to hold
  await input.press("Enter");
  await expect(page.getByTestId("endgame-result")).toHaveText("Passed");
  await expect(page.getByTestId("endgame-band").getByText("Held: the rest is a dead draw.")).toBeVisible();
  await expect(page.getByTestId("endgame-progress")).toHaveCount(0);
  const again = (await page.getByRole("button", { name: "Play again" }).boundingBox())!;
  expect(again.y + again.height).toBeLessThanOrEqual(812);
});

test("endgame syllabus: an unreachable tablebase says so, records nothing, and can be retried", async ({ page }) => {
  let fail = true;
  await stubTablebase(page);
  // registered last, so it runs first: the request fails until "Try again", then reaches the stub
  await page.route("https://tablebase.lichess.ovh/**", (route) => (fail ? route.abort() : route.fallback()));
  await page.goto("/puzzles/endgames");
  await page.getByTestId("endgame-chapter-kp-key-squares").locator("summary").click(); // chapters start folded
  await page.getByTestId("endgame-key-1").getByRole("button", { name: /Start/ }).click();
  const alert = page.getByRole("alert").filter({ hasText: "The tablebase didn't answer. Nothing was recorded." });
  await expect(alert).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByLabel("Your move")).not.toHaveAttribute("aria-disabled", "true");
  expect(await cards(page)).toEqual([]);
});
