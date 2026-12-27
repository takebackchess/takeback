import { Chess } from "chess.js";
import { chromium, expect, test } from "@playwright/test";

// Upright with large text, full storage: the note finds a place that leaves the arrows, the buttons and the board free (320), and
// its letters grow with the text (319). components/puzzle/SaveFailed.tsx, place().
for (const [size, width, height] of [[24, 390, 780], [32, 390, 780], [32, 360, 640]] as const)
  for (const how of ["shown", "wrong", "solved"] as const)
    for (const lang of ["", "/de", "/es", "/ru"])
      test(`large text: the note spares what you press (319, 320) ${size / 16 * 100}% ${width}x${height} ${how} ${lang || "/en"}`, async ({ baseURL }) => {
        const browser = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${size}`] });
        try {
          const page = await browser.newPage({ baseURL, viewport: { width, height }, reducedMotion: "reduce" });
          await page.goto(`${lang}/puzzles/rated`);
          const row = page.locator("[data-puzzle-id]"), box = row.locator("form input").first(), note = page.locator(".save-failed [role=alert]");
          await expect(row.locator("cg-board piece").first()).toBeVisible();
          await page.evaluate(() => {
            const no = () => { throw new DOMException("full", "QuotaExceededError"); };
            IDBObjectStore.prototype.put = no; IDBObjectStore.prototype.add = no;
          });
          if (how === "shown") await row.getByTestId("give-up").click();
          else {
            const [fen, line] = await page.evaluate(async (id) => {
              for (const n of [300, 400, 500, 800, 1000]) {
                const r = await fetch(`/puzzles/mix/${n}.json`), t = r.ok && ((await r.json()) as string[][]).find((p) => p[0] === id);
                if (t) return [t[1], t[2]];
              }
              throw new Error(`no line for ${id}`);
            }, await row.getAttribute("data-puzzle-id"));
            const moves = line.split(" "), game = new Chess(fen);
            game.move({ from: moves[0].slice(0, 2), to: moves[0].slice(2, 4), promotion: moves[0][4] });
            const wrong = game.moves({ verbose: true }).find((m) => m.lan.slice(0, 4) !== moves[1].slice(0, 4) && !m.san.includes("#"))!.lan;
            for (const move of how === "wrong" ? [wrong] : moves.filter((_, i) => i % 2)) {
              await expect(box).toBeEnabled();
              await box.fill(move);
              await box.press("Enter");
              if (how === "solved") await page.waitForTimeout(900); // the other side answers
            }
          }
          await expect(note).toBeVisible();
          await expect(page.locator(".board-side .c-over").first()).toBeVisible();
          await expect.poll(() => note.evaluate((e) => {
            const n = e.getBoundingClientRect();
            return [...document.querySelectorAll("#main :is(.solution-steps button, .c-over button, form :is(input, button):enabled, cg-board)")]
              .filter((x) => { const r = x.getBoundingClientRect(); return r.width && r.top < n.bottom - 1 && n.top < r.bottom - 1 && r.left < n.right && n.left < r.right; })
              .map((x) => x.textContent!.slice(0, 20) || x.tagName);
          })).toEqual([]);
          const m = await note.evaluate((e) => {
            const p = e.querySelector("[aria-hidden]")!, r = e.getBoundingClientRect();
            return { font: parseFloat(getComputedStyle(p).fontSize), wide: p.scrollWidth - p.clientWidth, high: Math.max(0, Math.round(p.getBoundingClientRect().height - e.clientHeight)), on: r.top >= 0 && r.bottom <= innerHeight };
          });
          expect(m).toMatchObject({ wide: 0, high: 0, on: true });
          expect(m.font).toBeGreaterThan(size === 24 ? 20 : 25);
          if (how === "shown") {
            const arrows = page.getByTestId("puzzle-solution").getByRole("button");
            await arrows.first().click({ timeout: 3000 });
            await arrows.last().click({ timeout: 3000 });
          }
          // 321: down the whole page and up again; "Next puzzle" sticks at the foot on the way, and only the board may give way
          await page.mouse.move(1, 1); // a phone has no mouse: under one a button sinks by 2 px
          const met = await note.evaluate(async (e) => {
            const frame = () => new Promise((r) => requestAnimationFrame(r)), end = document.documentElement.scrollHeight - innerHeight, met: string[] = [];
            const stops = Array.from({ length: Math.ceil(end / 32) + 1 }, (_, i) => i * 32);
            for (const y of [...stops, ...stops.toReversed()]) {
              scrollTo({ top: y, behavior: "instant" });
              let high = 0; // the engine's explanation may come just now: the note follows a page that grows one frame later
              do { high = document.documentElement.scrollHeight; await frame(); await frame(); await frame(); } while (high !== document.documentElement.scrollHeight);
              const n = e.getBoundingClientRect();
              if (n.top < 0 || n.bottom > innerHeight) met.push(`${y} off the screen`);
              for (const x of document.querySelectorAll("#main :is(.solution-steps button, .c-over button, form :is(input, button):enabled)")) {
                const r = x.getBoundingClientRect();
                if (r.width && r.top < n.bottom - 1 && n.top < r.bottom - 1 && r.left < n.right && n.left < r.right) met.push(`${y} ${x.textContent!.slice(0, 14) || x.tagName}`);
              }
            }
            return met;
          });
          expect(met).toEqual([]);
        } finally { await browser.close(); }
      });
