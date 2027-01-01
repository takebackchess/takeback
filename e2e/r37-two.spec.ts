import { readFileSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";
import { chromium, expect, test, type Page } from "@playwright/test";

// Today's session on a phone held sideways (316), and the short note that says why nothing was saved (317).
type Tuple = [string, string, string, number, string, string];
const MIX = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "puzzles", "mix", "1500.json"), "utf8")) as Tuple[];

/** A mistake of yours, two missed puzzles, and a repertoire of one line: every kind of item with a board you answer on. */
async function seed(page: Page) {
  await page.goto("/puzzles/repertoire");
  const form = page.getByRole("form", { name: "Import a prepared repertoire" });
  await form.getByLabel("PGN", { exact: true }).fill("1. d4 d5 2. c4 *");
  await form.getByLabel("Name").fill("Mine");
  await form.getByRole("button", { name: "Import repertoire" }).click();
  await expect(page.getByTestId("rep-due")).toBeVisible();
  await page.evaluate((rows) => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot"), fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2";
    open.onsuccess = () => {
      const tx = open.result.transaction(["games", "moves", "mistakes", "settings"], "readwrite");
      tx.objectStore("games").put({ id: "b1", source: "pgn", white: "a", black: "b", userColor: "black", result: "*", date: Date.now(), pgn: "", importedAt: 0, analysis: "done" });
      tx.objectStore("moves").put({ gameId: "b1", ply: 4, fen, san: "f6", uci: "f7f6", score: { cp: 550 }, winBefore: 39, winAfter: 12, bestUci: "b8c6", cls: "blunder" });
      tx.objectStore("mistakes").put({ id: "b1:4", gameId: "b1", ply: 4, fen, playedUci: "f7f6", bestUci: "b8c6", tags: ["conversion"], winDrop: 27, phase: "opening", cls: "blunder" });
      for (const r of rows) tx.objectStore("settings").put(r);
      tx.oncomplete = () => { open.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
  }), MIX.slice(0, 2).map(([id, fen, moves, rating, themes], i) => ({ key: `missed:${id}`, value: { due: Date.now() - 864e5 + i, state: 2, reps: 1, puzzle: { id, fen, moves: moves.split(" "), rating, themes: themes.split(" ") } } })));
}

const board = (page: Page) => page.locator("[data-puzzle-id]:visible");
const inView = (page: Page) => expect.poll(async () => {
  const h = page.viewportSize()!.height, b = await board(page).locator("cg-board").boundingBox(), q = await page.getByTestId("puzzle-status").or(page.getByTestId("rep-ask")).filter({ visible: true }).first().boundingBox(), move = await page.getByLabel("Your move").boundingBox();
  return !!b && !!q && !!move && b.y >= -1 && b.y + b.height <= h && q.y >= -1 && q.x >= b.x + b.width && move.y + move.height <= h;
}).toBe(true);

for (const [width, height] of [[844, 390], [740, 340], [667, 375]])
  for (const reducedMotion of ["reduce", "no-preference"] as const)
    test(`held sideways, each item of Today's session starts with its whole board (316) ${width}x${height} motion ${reducedMotion}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await page.setViewportSize({ width, height });
      await seed(page);
      await page.goto("/due");
      await page.getByRole("button", { name: "Start", exact: true }).click();
      const kinds = new Set<string>();
      for (let i = 0; i < 4; i++) {
        await expect(page.getByLabel("Your move")).toBeEnabled();
        await inView(page);
        const id = (await board(page).getAttribute("data-puzzle-id"))!;
        kinds.add(await page.locator(".head-compact > .font-bold").innerText());
        if (i === 0) { // while it is being solved the page stays where you put it
          await page.evaluate(() => scrollTo(0, 60));
          await page.getByTestId("due-sure").click();
          const y = await page.evaluate(() => scrollY);
          await page.waitForTimeout(400);
          expect(await page.evaluate(() => scrollY)).toBe(y);
        }
        if (i === 3) break;
        if (i === 1) {
          await page.getByRole("button", { name: /^Show (the )?(solution|answer)/ }).first().click();
          await page.getByRole("button", { name: /^Next( puzzle)?$/ }).first().click();
        } else await page.getByRole("button", { name: "Skip", exact: true }).click();
        await expect(board(page)).not.toHaveAttribute("data-puzzle-id", id);
      }
      expect([...kinds].length).toBe(3); // a mistake, missed puzzles and a repertoire move were all asked
    });

test("upright and on a laptop, Skip leaves the page where it is (316)", async ({ page }) => {
  await seed(page);
  for (const [width, height] of [[390, 780], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/due");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect(page.getByLabel("Your move")).toBeEnabled();
    await page.evaluate(() => scrollTo(0, 0));
    const id = (await board(page).getAttribute("data-puzzle-id"))!;
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await expect(board(page)).not.toHaveAttribute("data-puzzle-id", id);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  }
});

const WHY = { "": "Not saved: storage full", "/de": "Nicht gesichert: kein Platz", "/es": "No guardado: sin espacio", "/ru": "Не сохранено: нет места" };
const breakSaving = (page: Page, name: string) => page.evaluate((n) => {
  const no = () => { throw new DOMException("no", n); };
  IDBObjectStore.prototype.put = no; IDBObjectStore.prototype.add = no;
}, name);
const showSolution = (page: Page) => page.locator("[data-puzzle-id]").getByRole("button", { name: /^(Show (the )?solution|Lösung|Ver|Mostrar|Показать)/ }).first().click();

for (const [size, width, height] of [[16, 844, 390], [16, 740, 340], [16, 667, 375], [24, 390, 780], [32, 390, 780], [32, 360, 640]] as const)
  test(`the short note says the storage is full, in four languages (317) ${width}x${height} ${size / 16 * 100}%`, async ({ baseURL }) => {
    const browser = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${size}`] });
    try {
        for (const [lang, text] of Object.entries(WHY)) {
          const page = await browser.newPage({ baseURL, viewport: { width, height }, reducedMotion: "reduce" });
          await page.goto(`${lang}/puzzles/rated`);
          await expect(page.locator("[data-puzzle-id] cg-board piece").first()).toBeVisible();
          await breakSaving(page, "QuotaExceededError");
          await showSolution(page);
          const note = page.locator(".save-failed [role=alert]"), short = note.locator("[aria-hidden]"), at = `${lang} ${width}x${height}`;
          await expect(short, at).toHaveText(text);
          const m = await note.evaluate((e) => {
            const p = e.querySelector("[aria-hidden]")!, line = parseFloat(getComputedStyle(p).lineHeight);
            const a = e.getBoundingClientRect(), b = document.querySelector("[data-puzzle-id] cg-board")!.getBoundingClientRect();
            const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)), h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
            return { lines: Math.round(p.getBoundingClientRect().height / line), board: w * h / (b.width * b.height), wide: p.scrollWidth <= p.clientWidth };
          });
          expect.soft(m.lines, `${at} lines`).toBeLessThanOrEqual(size === 16 ? 1 : size === 24 ? 2 : 3); // letters as large as the text asks for (319)
          expect.soft(m.board, `${at} of the board`).toBeLessThanOrEqual(size === 16 ? 0 : 0.12);
          expect.soft(m.wide, `${at} no word sticks out`).toBe(true);
          await page.close();
        }
    } finally { await browser.close(); }
  });

test("saving that fails for another reason is not called full storage (317)", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/puzzles/rated");
  await expect(page.locator("[data-puzzle-id] cg-board piece").first()).toBeVisible();
  await breakSaving(page, "UnknownError");
  await showSolution(page);
  await expect(page.locator(".save-failed [aria-hidden]")).toHaveText("Not saved.");
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't save this" })).toHaveCount(1); // whole, for a screen reader
});

// 318: after the answer the solution's arrows, its moves and the verdict stand clear of the note, on the first puzzle, on one asked
// below the note, and in Today's session, whose board starts at the top of the screen
for (const where of ["first", "next", "due"] as const)
  for (const how of ["shown", "wrong"] as const) for (const [width, height] of [[667, 375], [740, 340], [844, 390]])
    test(`held sideways, the note lies on neither the arrows nor the verdict (318) ${where} ${how} ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      if (where === "due") await seed(page);
        for (const lang of ["", "/de"]) { // German has the widest note
          await page.goto(`${lang}${where === "due" ? "/due" : "/puzzles/rated"}`);
          if (where === "due") await page.locator("main button").filter({ hasText: /^(Start|Начать)/ }).first().click();
          await expect(page.locator("[data-puzzle-id] form input").first()).toBeEnabled();
          await breakSaving(page, "QuotaExceededError");
          const note = page.locator(".save-failed [role=alert]"), row = page.locator("[data-puzzle-id]"), at = `${lang} ${width}x${height}`;
          if (where === "next") {
            const id = (await row.getAttribute("data-puzzle-id"))!;
            await showSolution(page);
            await expect(note).toBeVisible();
            await page.keyboard.press("n");
            await expect(row).not.toHaveAttribute("data-puzzle-id", id);
            await expect(page.locator("[data-puzzle-id] form input").first()).toBeEnabled();
            await note.evaluate((n) => n.setAttribute("data-old", "")); // the next failure puts a new note in its place
          }
          if (how === "shown") await showSolution(page);
          else {
            const id = (await row.getAttribute("data-puzzle-id"))!;
            const [, fen, line] = MIX.find((x) => x[0] === id) ?? await page.evaluate(async (x) => {
              for (const n of [300, 400, 500, 800, 1000]) {
                const r = await fetch(`/puzzles/mix/${n}.json`), t = r.ok && ((await r.json()) as string[][]).find((p) => p[0] === x);
                if (t) return t;
              }
              throw new Error(`no line for ${x}`);
            }, id);
            const [first, best] = (line as string).split(" "), game = new Chess(fen as string);
            game.move({ from: first.slice(0, 2), to: first.slice(2, 4), promotion: first[4] });
            const move = game.moves({ verbose: true }).find((m) => m.lan.slice(0, 4) !== best.slice(0, 4) && !m.san.includes("#"))!;
            const box = page.locator("[data-puzzle-id] form input").first();
            await box.fill(move.lan);
            await box.press("Enter");
          }
          await expect(note, at).toBeVisible();
          await expect(note, at).not.toHaveAttribute("data-old");
          await expect(page.locator(".board-side .c-over").first(), at).toBeVisible();
          const read = [page.getByTestId("puzzle-status"), page.locator("[data-puzzle-id] cg-board"), ...how === "shown" ? [page.getByTestId("puzzle-solution"), page.getByTestId("puzzle-solution").getByRole("button").first(), page.getByTestId("puzzle-solution").getByRole("button").last()] : []];
          for (const [i, x] of read.entries()) {
            const a = (await note.boundingBox())!, b = (await x.boundingBox())!;
            expect.soft(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `${at} thing ${i}`).toBe(false);
          }
          if (how === "shown") { // and a press reaches them
            await page.getByTestId("puzzle-solution").getByRole("button").first().click({ timeout: 3000 });
            await page.getByTestId("puzzle-solution").getByRole("button").last().click({ timeout: 3000 });
          }
        }
    });
