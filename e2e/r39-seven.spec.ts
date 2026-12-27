import { Chess } from "chess.js";
import { chromium, expect, test } from "@playwright/test";
import { importFixture } from "./helpers";

test("an endgame drawn by repetition says so (293)", async ({ page }) => {
  await page.route("https://tablebase.lichess.ovh/**", (route) => {
    const c = new Chess(new URL(route.request().url()).searchParams.get("fen")!), yours = c.turn() === "w";
    const all = c.moves({ verbose: true }).map((m) => ({ uci: m.from + m.to + (m.promotion ?? ""), san: m.san, category: yours ? "loss" : "win" }));
    const moves = yours ? all : all.filter((m) => ["d8e8", "e8d8"].includes(m.uci)); // it walks to and fro
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ category: yours ? "win" : "loss", dtz: 5, dtm: null, checkmate: false, moves }) });
  });
  await page.goto("/puzzles/endgames");
  await page.getByTestId("endgame-chapter-kp-key-squares").locator("summary").click();
  await page.getByTestId("endgame-key-1").getByRole("button", { name: /Start/ }).click();
  const box = page.getByLabel("Your move"), list = page.getByRole("list", { name: "Moves" }).getByRole("listitem");
  for (const [i, move] of ["Ke5", "Ke6", "Ke5", "Ke6"].entries()) {
    await expect(box).not.toHaveAttribute("aria-disabled", "true");
    await box.fill(move);
    await box.press("Enter");
    if (i < 3) await expect(list.nth(i)).toContainText(i % 2 ? "Kd8" : "Ke8"); // one line a pair
  }
  await expect(page.getByTestId("endgame-result")).toBeVisible();
  await expect(page.getByText("Draw by threefold repetition.", { exact: true })).toBeVisible();
});

test("a day of the first week that was skipped is not called done (269)", async ({ page }) => {
  await importFixture(page);
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("games", "readwrite"), cur = tx.objectStore("games").openCursor();
      cur.onsuccess = () => { const c = cur.result; if (c) { c.update({ ...c.value, analysis: "done" }); c.continue(); } };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.goto("/");
  const week = page.getByTestId("first-week"), step = week.getByTestId("week-step");
  for (let i = 0; i < 3; i++) {
    const was = await step.textContent();
    await week.getByRole("button", { name: "Skip this one" }).click();
    await expect(step).not.toHaveText(was!);
  }
  const passed = week.locator("ol li").filter({ hasText: "skipped" });
  await expect(passed.first()).toBeVisible();
  await expect(passed.first()).not.toContainText("Done");
  await expect(passed.first().locator("svg")).toHaveCount(0);
});

test("offline, the bot says why it doesn't answer (276)", async ({ page, context }) => {
  await page.goto("/openings/play");
  await page.evaluate(() => localStorage.setItem("blindspot:opening-game", JSON.stringify({ start: 0, moves: ["e4", "e5"], you: "w", spec: { kind: "bot", level: 1 } })));
  await page.addInitScript(() => { window.Worker = class { constructor() { throw new Error("no engine"); } } as unknown as typeof Worker; });
  await page.reload();
  await page.getByRole("button", { name: "New game" }).waitFor();
  await context.setOffline(true);
  const box = page.getByLabel("Your move");
  await box.fill("a3");
  await box.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "You're offline" })).toBeVisible({ timeout: 20_000 });
});

test("a touch the phone breaks off puts the piece back, and the next one works (276)", async ({ browser, baseURL }) => {
  const page = await (await browser.newContext({ baseURL, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })).newPage();
  await page.goto("/puzzles/rated");
  const piece = page.locator("[data-puzzle-id] cg-board piece");
  await expect(piece.first()).toBeVisible();
  const touch = await page.context().newCDPSession(page);
  const dragging = page.locator("[data-puzzle-id] cg-board piece.dragging");
  await expect(page.locator("[data-puzzle-id] form input").first()).toBeEnabled();
  const mine = await page.locator("[data-puzzle-id] .cg-wrap").first().evaluate((e) => (e.classList.contains("orientation-black") ? "black" : "white"));
  const spot = await page.locator(`[data-puzzle-id] cg-board piece.king.${mine}`).boundingBox();
  const [x, y] = [spot!.x + spot!.width / 2, spot!.y + spot!.height / 2];
  for (let i = 0; i < 2; i++) {
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 30, y: y - 30 }] });
    await expect(dragging).toHaveCount(1);
    await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect(dragging).toHaveCount(0);
  }
  await page.context().close();
});

for (const [width, height, size] of [[390, 780, 16], [360, 640, 16], [390, 780, 32], [360, 640, 32]] as const) for (const lang of ["", "/de", "/ru"])
  test(`the note leaves the next puzzle's buttons and move box free (322, 327) ${width}x${height} text ${size} ${lang || "/en"}`, async ({ baseURL }) => {
    const browser = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${size}`] });
    const page = await browser.newPage({ baseURL, viewport: { width, height }, reducedMotion: "reduce" });
    await page.goto(`${lang}/puzzles/rated`);
    const row = page.locator("[data-puzzle-id]"), note = page.locator(".save-failed [role=alert]");
    await expect(row.locator("cg-board piece").first()).toBeVisible();
    await page.evaluate(() => { const no = () => { throw new DOMException("full", "QuotaExceededError"); }; IDBObjectStore.prototype.put = no; IDBObjectStore.prototype.add = no; });
    const id = await row.getAttribute("data-puzzle-id");
    await row.getByTestId("give-up").click();
    await expect(note).toBeVisible();
    await page.locator(".board-side .c-over button").first().click();
    await expect(row).not.toHaveAttribute("data-puzzle-id", id!);
    await expect(row.locator("form input").first()).toBeEnabled();
    await expect.poll(() => note.evaluate((e, said) => {
      const n = e.getBoundingClientRect();
      return [...document.querySelectorAll(`#main :is(.solution-steps button, .c-over button, [data-testid=give-up], form :is(input, button):enabled, cg-board${said}), .site-nav`)]
        .filter((x) => { const r = x.getBoundingClientRect(); return r.width && r.top < n.bottom - 1 && n.top < r.bottom - 1 && r.left < n.right && n.left < r.right; })
        .map((x) => x.textContent!.slice(0, 20) || x.tagName);
    }, size > 16 ? "" : ", [data-testid=puzzle-status]")).toEqual([]); // the question too, where there is room for both
    await browser.close();
  });
