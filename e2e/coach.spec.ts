import { test, expect } from "@playwright/test";
import { navLink } from "./helpers";

test("a coach tip shows on /puzzles, steps on, and goes away when tips are switched off", async ({ page }) => {
  await page.goto("/puzzles");
  const tip = page.getByRole("complementary", { name: "Coach's tip" });
  await expect(tip).toBeVisible();
  const text = tip.getByTestId("tip-text");
  const first = await text.textContent();
  await tip.getByRole("button", { name: "Another tip" }).click();
  await expect(text).not.toHaveText(first ?? "");

  // Client navigation both ways: the still-mounted /puzzles route must drop its tip live.
  await (await navLink(page, "Main", "Settings")).click();
  await page.getByRole("checkbox", { name: "Coach tips" }).uncheck();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  await (await navLink(page, "Main", "Puzzles")).click();
  await expect(page.getByRole("heading", { name: "Puzzles", level: 1 })).toBeVisible();
  await expect(page.getByTestId("coach-tip")).toHaveCount(0);
  await expect(page.getByText("Coach's tip")).toHaveCount(0);
});

test("the 404 page tells a joke, and none once jokes are switched off", async ({ page }) => {
  await page.goto("/nope");
  await expect(page.getByTestId("joke")).toBeVisible();
  await expect(page.getByTestId("joke")).not.toBeEmpty();

  await page.goto("/settings");
  await page.getByRole("checkbox", { name: "Jokes" }).uncheck();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  await page.goto("/nope");
  await expect(page.getByRole("heading", { name: "Page not found." })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Back to the home page" })).toBeVisible();
  // The joke only renders once prefs load from IndexedDB, so give that time before checking it stays away.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1000);
  await expect(page.getByTestId("joke")).toHaveCount(0);
});

test("one Otto where a method is new, gone from /masters once a lesson is begun, and nothing left of him when switched off", async ({ page }) => {
  const otto = page.locator("[data-otto]:visible"), says = page.getByTestId("otto-says").filter({ visible: true });
  const PAGES = [["/blindfold", "band"], ["/masters", "read"], ["/openings", "point"], ["/profile/thinking", "think"]] as const;
  for (const [path, pose] of PAGES) {
    await page.goto(path);
    await expect(says.locator("[data-otto]")).toHaveAttribute("data-otto", pose);
    await expect(otto).toHaveCount(1);
  }
  // sent there by the first week: its note comes without a second Otto
  await page.goto("/guide");
  await page.getByRole("link", { name: "Try it See how you think" }).click();
  await expect(page.getByTestId("guide-arrival")).toBeVisible();
  await expect(says.locator("[data-otto]")).toHaveCount(1);
  await expect(otto).toHaveCount(1);

  await page.goto("/masters/lessons/opera");
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const open = indexedDB.open("blindspot");
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("settings", "readwrite");
      tx.objectStore("settings").put({ key: "gameLesson:opera", value: { at: 2, total: 9, found: {} } });
      tx.oncomplete = () => { open.result.close(); done(); };
    };
  }));
  await page.goto("/masters");
  await expect(page.getByTestId("lesson-state").first()).toContainText("2");
  await expect(otto).toHaveCount(0);

  await page.goto("/settings");
  await page.getByRole("checkbox", { name: /Otto/ }).uncheck();
  await expect(page.getByRole("region", { name: "Your level" }).getByRole("status")).toHaveText("Saved.");
  for (const path of ["/", "/guide", "/due", "/puzzles", "/games", ...PAGES.map(([p]) => p)]) {
    await page.goto(path);
    await expect(otto).toHaveCount(0);
    // the words stay without the rule he stood on; the landing page's introduction of him goes
    if (path === "/") await expect(page.getByText("This is Otto")).toHaveCount(0);
    for (const el of await page.locator("[data-testid=otto-says]:visible").all()) await expect(el).toHaveCSS("border-bottom-width", "0px");
  }
});
