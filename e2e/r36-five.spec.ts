import { readFileSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";
import { expect, test, type Page } from "@playwright/test";

const DIR = path.join(__dirname, "fixtures", "puzzles");
const MIX = JSON.parse(readFileSync(path.join(DIR, "mix/1500.json"), "utf8")) as [string, string, string][];

/** One analysed game of yours with the black pieces: 1.e4 e5 2.Nf3 f6, a clear mistake. Scores are stored from White's side. */
const seed = (page: Page) => page.evaluate(() => new Promise<void>((res, rej) => {
  const open = indexedDB.open("blindspot");
  open.onsuccess = () => {
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2", tx = open.result.transaction(["games", "moves", "mistakes"], "readwrite");
    tx.objectStore("games").put({ id: "b1", source: "pgn", white: "a", black: "b", userColor: "black", result: "*", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
    tx.objectStore("moves").put({ gameId: "b1", ply: 3, fen: "x", san: "Nf3", uci: "g1f3", score: { cp: 120 } });
    tx.objectStore("moves").put({ gameId: "b1", ply: 4, fen, san: "f6", uci: "f7f6", score: { cp: 550 }, winBefore: 39, winAfter: 12, bestUci: "b8c6", cls: "blunder" });
    tx.objectStore("mistakes").put({ id: "b1:4", gameId: "b1", ply: 4, fen, playedUci: "f7f6", bestUci: "b8c6", tags: ["conversion"], winDrop: 27, phase: "opening", cls: "blunder" });
    tx.oncomplete = () => { open.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}));

for (const [lang, bad, good] of [["", "−5.5 for you", "−1.2 for you"], ["/de", "−5.5 für dich", "−1.2 für dich"], ["/es", "−5.5 para ti", "−1.2 para ti"], ["/ru", "−5.5 за вас", "−1.2 за вас"]])
  test(`with the black pieces a score counts from your side, and says so (311)${lang}`, async ({ page }) => {
    await page.goto(`${lang}/puzzles/compare`);
    await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0);
    await seed(page);
    await page.reload();
    const moves = page.getByTestId("compare-moves").getByRole("button");
    await expect(moves).toHaveCount(2);
    await moves.first().click();
    const rows = page.getByTestId("compare-reveal").getByRole("listitem");
    await expect(rows.filter({ hasText: "f6" })).toContainText(new RegExp(`${bad}, .*12`));
    await expect(rows.filter({ hasText: "c6" })).toContainText(new RegExp(`${good}, .*39`));
  });

for (const [mode, width, height] of [["streak", 390, 780], ["streak", 844, 390], ["storm", 390, 780], ["race", 844, 390], ["storm", 1366, 768]] as const)
  test(`a run that is not saved says so on the screen, and is no new best (312) ${mode} ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route(/\/puzzles\/(.*\/)?[^/]+\.json/, (r) => r.fulfill({ path: path.join(DIR, new URL(r.request().url()).pathname.replace(/^\/puzzles\//, "")) }));
    if (mode !== "streak") await page.clock.install();
    await page.goto(`/puzzles/${mode}`);
    await page.getByRole("button", { name: "Start" }).click();
    const board = page.locator("[data-puzzle-id]"), box = page.getByLabel("Your move");
    await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
    const id = (await board.getAttribute("data-puzzle-id"))!, line = MIX.find((p) => p[0] === id)![2].split(" ");
    await page.evaluate(() => { IDBObjectStore.prototype.add = IDBObjectStore.prototype.put = () => { throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); }; });
    for (let i = 1; i < line.length; i += 2) { await box.fill(line[i]); await box.press("Enter"); }
    await expect(page.getByTestId("run-score")).toHaveText("1");
    if (mode === "streak") { // any other legal move ends it
      await expect(board).not.toHaveAttribute("data-puzzle-id", id);
      await expect(page.getByTestId("puzzle-status")).toContainText("Your turn");
      const second = await board.getAttribute("data-puzzle-id"), [, fen, moves] = MIX.find((p) => p[0] === second)!, [first, best] = moves.split(" "), game = new Chess(fen);
      game.move({ from: first.slice(0, 2), to: first.slice(2, 4) });
      await box.fill(game.moves({ verbose: true }).find((m) => m.lan.slice(0, 4) !== best.slice(0, 4))!.lan);
      await box.press("Enter");
    } else await page.clock.fastForward(250_000);
    await expect(page.getByTestId("run-verdict")).toBeVisible();
    const said = page.getByRole("alert").filter({ hasText: "Couldn't save this: " });
    await expect(said).toHaveCount(1);
    const b = (await said.boundingBox())!;
    expect(b.y >= 0 && b.y + b.height <= height && b.x >= 0 && b.x + b.width <= width, "on the screen").toBe(true);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/run-${mode}-${width}.png` });
    await expect(page.locator("body")).not.toContainText("QuotaExceededError");
    await expect(page.getByTestId("run-tally")).toContainText("No best yet.");
    await expect(page.getByText(/New best/)).toHaveCount(0);
    const again = (await page.getByRole("button", { name: "Run again" }).boundingBox())!;
    expect(b.x < again.x + again.width && again.x < b.x + b.width && b.y < again.y + again.height && again.y < b.y + b.height, "over Run again").toBe(false);
  });

test("resigning a play-out and a blindfold game asks first; a no keeps the game and the focus (313)", async ({ page }) => {
  const ask = async (result: string) => {
    const resign = page.getByRole("button", { name: "Resign" });
    for (const how of ["touch", "keyboard"]) {
      let asked = "";
      page.once("dialog", (d) => { asked = d.message(); void d.dismiss(); });
      if (how === "touch") await resign.click(); else { await resign.focus(); await page.keyboard.press("Enter"); }
      expect(asked).toBe("Resign this game?");
      await expect(resign).toBeFocused();
      await expect(page.getByTestId(result)).toHaveCount(0);
    }
    page.once("dialog", (d) => d.accept());
    await resign.click();
    await expect(page.getByTestId(result)).toBeVisible();
  };
  await page.goto("/puzzles/playout?fen=" + encodeURIComponent("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1") + "&side=w");
  await ask("playout-result");
  await page.goto("/blindfold/play?level=5");
  await expect(async () => {
    await page.getByRole("button", { name: "Start practice" }).click({ timeout: 2000 });
    await expect(page.getByTestId("lesson-step")).toHaveCount(0, { timeout: 2000 });
  }).toPass();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await ask("blindfold-result");
});
