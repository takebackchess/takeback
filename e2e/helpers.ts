import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { measured } from "../lib/rates";

// A player's games, asked for from the site itself and, when that fails, from our proxy (lib/import/fetch.ts).
export const LICHESS_GAMES = /lichess\.org\/api\/games\/user\/|\/api\/lichess\/games/;
export const CHESSCOM_GAMES = /api\.chess\.com\/pub\/|\/api\/chesscom\/games/;

const FIXTURE = path.join(__dirname, "fixtures", "lichess-games.ndjson");

// The fixture games as the stubbed Lichess proxy serves them. Without `ratings` the players' ratings are left out,
// so the level stays the unchosen default (club) instead of being set from the games (lib/import/calibrate.ts).
export async function stubLichessGames(page: Page, { ratings = false } = {}) {
  const body = readFileSync(FIXTURE, "utf8");
  await page.route(LICHESS_GAMES, (route) =>
    route.fulfill({ status: 200, contentType: "application/x-ndjson", body: ratings ? body : body.replace(/"rating":\d+,/g, "") }),
  );
}

// Imports the 2 fixture games via the stubbed Lichess proxy and lands on /games.
export async function importFixture(page: Page) {
  await stubLichessGames(page);
  // the review's online sources answer "nothing here" unless a test says otherwise, so CI never calls them
  const none = { status: 404, headers: { "access-control-allow-origin": "*" }, body: "{}" };
  await page.route("**/lichess.org/api/cloud-eval**", (route) => route.fulfill(none));
  await page.route("**/en.wikibooks.org/**", (route) => route.fulfill({ ...none, status: 200, contentType: "application/json", body: '{"query":{"pages":{"-1":{"missing":""}}}}' }));
  await page.goto("/import");
  await page.getByLabel("Lichess username").fill("DrNykterstein");
  await page.getByRole("button", { name: "Import from Lichess" }).click();
  await expect(page.getByTestId("import-status")).toContainText("Imported 2 games");
  await page.goto("/games");
  await expect(page.locator("tbody tr:has(td)")).toHaveCount(2);
}

/** A link in the top bar's Index (D12): opens the Index first, unless it is open. */
export async function navLink(page: Page, nav: string, link: string) {
  const bar = page.getByRole("navigation", { name: nav });
  const index = bar.locator("#nav-btn-menu");
  if ((await index.getAttribute("aria-expanded")) !== "true") await index.click();
  return bar.locator("#nav-index").getByRole("link", { name: link, exact: true }); // the bar itself repeats five of them from lg up
}

/** A game id in the measurement half (`m`) or the selection half (lib/rates.ts measured): only the measurement half
 *  makes a pattern's baseline, the selection half picks the leaks. */
export const inHalf = (id: string, m: boolean) => { let s = id; for (let k = 0; measured(s) !== m; k++) s = `${id}~${k}`; return s; };
