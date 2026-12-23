import { test, expect } from "@playwright/test";

test("games list filters narrow the list and survive a reload", async ({ page }) => {
  await page.goto("/games");
  // the app creates its database on load; seeding before that would make an empty one
  await expect(page.getByRole("heading", { name: "Games", level: 1 })).toBeVisible();
  // the heading comes from the server, before the database
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === "blindspot" && d.version! > 1))).toBe(true);
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const open = indexedDB.open("blindspot");
    open.onsuccess = () => {
      const tx = open.result.transaction("games", "readwrite");
      const base = { source: "pgn", pgn: "", importedAt: 0, analysis: "done" };
      tx.objectStore("games").put({ ...base, id: "rapid-loss", white: "Alice", black: "me", userColor: "black", result: "1-0", speed: "rapid", date: Date.now() });
      tx.objectStore("games").put({ ...base, id: "blitz-win", white: "me", black: "Bob", userColor: "white", result: "1-0", speed: "blitz", date: Date.now() - 864e5 });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  }));
  await page.reload();
  const rows = page.locator("tbody tr:has(td)");
  await expect(rows).toHaveCount(2);

  await page.getByLabel("Colour").selectOption("black");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Alice");
  await expect(page.getByTestId("games-shown")).toHaveText("Showing 1 of 2 games");
  await expect(page).toHaveURL(/[?&]color=black/);

  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(page.getByLabel("Colour")).toHaveValue("black");

  await page.getByLabel("Result").selectOption("win");
  await expect(page.getByText("No games match these filters.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows).toHaveCount(2);
  await expect(page).not.toHaveURL(/\?/);

  // two changes before the URL has caught up with the first: both stick (QA M4)
  await page.goto("/games?color=black&result=loss");
  await expect(rows).toHaveCount(1);
  await page.evaluate(() => {
    for (const label of ["Colour", "Result"]) {
      const s = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
      s.value = "";
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await expect(rows).toHaveCount(2);
  await expect(page).not.toHaveURL(/\?/);
});
