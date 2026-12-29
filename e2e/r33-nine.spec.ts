import { expect, test, type Page } from "@playwright/test";

test("a whole game starts from the Index, with no opening chosen; on a tablet Start is on the screen (282)", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/more");
  await page.getByRole("button", { name: /^Index/ }).click();
  await page.locator("#nav-index").getByRole("link", { name: "Play a bot" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Play a bot" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Opening" }).locator("option:checked")).toHaveText("No opening");
  const start = page.getByRole("button", { name: "Start" });
  await expect(start).toBeInViewport({ ratio: 1 });
  await start.click();
  await page.getByRole("textbox", { name: "Your move" }).fill("a3");
  await page.getByRole("textbox", { name: "Your move" }).press("Enter");
  await expect(page.getByRole("list", { name: "Moves" }).getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
});

const rows = (page: Page) => page.evaluate(() => new Promise<{ userColor: string; result: string }[]>((res) => {
  const o = indexedDB.open("blindspot");
  o.onsuccess = () => { const q = o.result.transaction("games").objectStore("games").getAll(); q.onsuccess = () => { res(q.result); o.result.close(); }; };
}));
const save = (page: Page, usernames: object) => page.evaluate((value) => new Promise<void>((res) => {
  const o = indexedDB.open("blindspot");
  o.onsuccess = () => { const tx = o.result.transaction("settings", "readwrite"); tx.objectStore("settings").put({ key: "usernames", value }); tx.oncomplete = () => { o.result.close(); res(); }; };
}), usernames);

test("a pasted game finds your side by the names saved for Lichess and Chess.com (283)", async ({ page }) => {
  await page.goto("/import");
  await expect(page.getByLabel("I played")).toBeVisible();
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0); // the app makes it
  await save(page, { lichess: "SamStone", chesscom: "stone_s" });
  await page.reload();
  await expect(page.getByLabel("Your name(s) in PGN files")).toHaveValue("SamStone, stone_s");
  const paste = async (white: string, black: string, moves: string) => {
    await page.getByLabel("PGN text").fill(`[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n\n${moves} 1-0`);
    await page.getByRole("button", { name: "Import PGN" }).click();
  };
  await paste("Rival", "samstone", "1. e4 e5 2. Nf3 Nc6");
  await expect.poll(async () => (await rows(page)).map((g) => g.userColor)).toEqual(["black"]);
  await paste("STONE_S", "Rival", "1. d4 d5 2. c4 e6");
  await expect.poll(async () => (await rows(page)).map((g) => g.userColor).sort()).toEqual(["black", "white"]);
  await paste("Someone", "Else", "1. c4 c5");
  await expect(page.getByTestId("import-status")).toContainText("neither player matched your names");
  expect(await rows(page)).toHaveLength(2);
});

test("pasted games without your names say who plays in them, and your name there imports them (304)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/import");
  await expect(page.getByLabel("I played")).toBeVisible();
  const names = page.getByLabel("Your name(s) in PGN files"), who = page.getByTestId("import-players"), status = page.getByTestId("import-status");
  await names.fill("SamStone");
  const game = (white: string, black: string, moves: string) => `[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n\n${moves} 1-0`;
  const send = async (text: string) => { await page.getByLabel("PGN text").fill(text); await page.getByRole("button", { name: "Import PGN" }).click(); };

  // three games: one yours, one without you, one broken; each under its own reason
  await send([game("SamStone", "Rival", "1. d4 d5"), game("Anna", "Smith, John", "1. e4 e5"), game("X", "Y", "1. e4 e5 2. Ke8")].join("\n\n"));
  await expect(status).toHaveText("Imported 1 game (1 could not be read, 1 game skipped: neither player matched your names)");
  await expect(who.getByRole("button")).toHaveText(["Anna", "Smith, John"]);
  await expect(status).toBeInViewport();
  await expect(who.getByRole("button").first()).toBeInViewport();
  expect(await rows(page)).toHaveLength(1);

  await who.getByRole("button", { name: "Smith, John" }).click();
  await expect.poll(async () => (await rows(page)).map((g) => g.userColor).sort()).toEqual(["black", "white"]);
  await expect(names).toHaveValue("SamStone, Smith, John");
  await expect(who).toHaveCount(0);

  await send("not a game");
  await expect(status).toContainText("1 could not be read");
  await expect(who).toHaveCount(0);
});
