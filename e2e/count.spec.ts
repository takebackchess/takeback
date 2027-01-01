import { expect, test } from "@playwright/test";
import { importFixture, LICHESS_GAMES } from "./helpers";

test("a player adds one per page load and one for the first import, and leaves nothing about themselves", async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false })); // automated browsers aren't counted
  const sent: string[] = [];
  await page.route("**/api/count", (route) => { sent.push(route.request().postData()!); return route.fulfill({ status: 204 }); });
  await importFixture(page); // two page loads
  await expect.poll(() => [...sent].sort()).toEqual(['"import"', '"visit"', '"visit"']);
  await page.getByRole("navigation").getByRole("link").first().click(); // moving inside the app is no new visit
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(3);
  expect(await context.cookies()).toEqual([]);
});

test("a site that refuses the browser is asked through our server", async ({ page }) => {
  await importFixture(page);
  await page.unroute(LICHESS_GAMES);
  const asked: string[] = [];
  await page.route(LICHESS_GAMES, (route) => {
    const url = new URL(route.request().url());
    asked.push(url.pathname);
    return url.hostname === "lichess.org" ? route.abort() : route.fulfill({ contentType: "application/x-ndjson", body: "" });
  });
  await page.goto("/import");
  await expect(page.getByLabel("Lichess username")).toHaveValue("DrNykterstein"); // the page fills in the saved name itself
  await page.getByRole("button", { name: "Import from Lichess" }).click();
  await expect(page.getByTestId("import-status")).toBeVisible();
  await expect.poll(() => asked.slice(0, 2)).toEqual(["/api/games/user/DrNykterstein", "/api/lichess/games"]);
});
