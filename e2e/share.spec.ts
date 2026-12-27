import { test, expect, type Page } from "@playwright/test";

// The e2e server has no store: /api/share and /api/auth/session are stubbed here.
const ID = "AbCdEfGhIjKlMnOpQrStUv";
const AT = Date.UTC(2026, 10, 30, 12);
const SNAP = {
  name: "<b>Ana</b>",
  stats: { games: 12, moves: 300, other: 4, errors: 10 },
  leaks: ["missed_fork"],
  perTen: [2.5],
  rates: [{ tag: "missed_fork", missed: 3, available: 12 }],
  ledger: [{ tag: "missed_fork", before: { missed: 5, available: 20 }, since: { missed: 2, available: 20 }, judgement: "better" }],
  thinking: [{ drill: "threat", total: 9, recent: { n: 5, pct: 60 }, before: { n: 4, pct: 50 }, change: "up" }],
  homework: [{ title: "Week 1", total: 10, firstTry: 7, solved: 9 }, // a link made before marks were kept
    { id: "WxYzWxYzWxYzWxYzWxYzWx", title: "Week 2", due: "2026-12-07", total: 3, firstTry: 1, solved: 2, marks: "fl-" },
    { id: "ZyXwZyXwZyXwZyXwZyXwZy", title: "Week 3", total: 2, firstTry: 0, solved: 0, marks: "--" }],
  level: "strong",
  speeds: ["blitz", "rapid"],
};
const MATE = { fen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", solution: ["a1a8"] };

const serve = (page: Page, body: unknown, status = 200) =>
  page.route(`**/api/share/${ID}`, (route) => route.fulfill({ status, json: body }));
const signedIn = (page: Page) =>
  page.route("**/api/auth/session", (route) => route.fulfill({ json: { available: true, user: { id: "ana", name: "Ana" } } }));

test("a shared profile reads as text, dated, and is not indexed", async ({ page, request }) => {
  await serve(page, { kind: "profile", at: AT, data: SNAP });
  await page.goto(`/shared/${ID}`);
  const h1 = page.getByRole("heading", { level: 1 });
  await expect(h1).toHaveText("Profile snapshot: <b>Ana</b>"); // the name is text, never markup
  await expect(page.getByText("Snapshot from 30 Nov 2026")).toBeVisible();
  await expect(page.getByRole("table", { name: "Error rate by pattern" })).toContainText("Missed fork");
  await expect(page.getByText(/missed in 3 of 12 games: 25% \(/)).toBeVisible(); // the biggest leak, per game, with its range
  await expect(page.getByTestId("shared-leak-per")).toHaveText("· 2.5 times per 10 games"); // what the leaks rank by, as on the profile
  await expect(page.getByText("Errors with no pattern")).toBeVisible(); // as on the profile: 4 of 10 errors
  await expect(page.getByText("40%", { exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "Is the training working?" })).toBeVisible();
  await expect(page.getByText("7 of 10 solved first try, 9 in all")).toBeVisible();
  // W14/W16: per homework, tried and first tries with a mark per position, "not started" apart; what the figures measure
  await expect(page.getByText("tried 2 of 3, first try 1")).toBeVisible();
  await expect(page.getByText("not started", { exact: true })).toBeVisible();
  await expect(page.getByTestId("shared-scope")).toHaveText("Level: Strong player · Speeds counted: Blitz, Rapid");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const html = await (await request.get(`/shared/${ID}`)).text();
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow"/);
});

test("an expired or revoked link says so", async ({ page }) => {
  await serve(page, { error: "expired" }, 404);
  await page.goto(`/shared/${ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has expired");
  await page.goto(`/homework/${ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has expired");
});

test("homework: added from the link, played like a puzzle, its result on the hub", async ({ page }) => {
  await serve(page, { kind: "homework", at: AT, data: { title: "Back ranks", due: "2026-12-07", positions: [MATE] } });
  await page.goto(`/homework/${ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Back ranks");
  await expect(page.getByText("1 position, due 7 Dec 2026.")).toBeVisible();
  await page.getByRole("button", { name: "Add to my training" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added." })).toBeVisible();
  await page.getByRole("link", { name: "Start the homework" }).click();
  await expect(page).toHaveURL(new RegExp(`/puzzles/homework\\?set=${ID}$`));
  const input = page.getByLabel("Your move");
  await input.fill("Ra8#");
  await input.press("Enter");
  await expect(page.getByTestId("puzzle-status")).toContainText("Solved.");
  // the link runs out: the set on this device is still there to play
  await page.route(`**/api/share/${ID}`, (r) => r.fulfill({ status: 404, json: { error: "expired" } }));
  await page.goto(`/homework/${ID}`);
  await expect(page.getByText("You already have this homework on this device.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Back ranks");
  await expect(page.getByRole("link", { name: "Start the homework" })).toBeVisible();
  await page.goto("/puzzles");
  await expect(page.getByRole("region", { name: "Homework" })).toBeVisible();
  await expect(page.getByTestId("homework-progress")).toHaveText("1 of 1 solved first try, 1 in all");
  // a finished set can go, after a confirm, and so drops out of later snapshots
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove Back ranks" }).click();
  await expect(page.getByRole("region", { name: "Homework" })).toHaveCount(0);
});

test("setting homework: positions read from pasted PGN, then a link", async ({ page }) => {
  await signedIn(page);
  let sent: { kind: string; data: { title: string; positions: unknown[] } } | undefined;
  await page.route("**/api/share", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { id: ID, at: AT } });
  });
  await page.goto("/homework");
  await page.getByLabel("Title").fill("Back ranks");
  // the coach's variation is a second answer, the comment a note for after the solve
  await page.getByLabel("Positions (PGN)").fill(`[FEN "${MATE.fen}"]\n\n1. Ra8# {The back rank.} (1. Rb1) *\n\n[Event "x"]\n\n1. e4 *`);
  await expect(page.getByTestId("homework-read")).toHaveText("1 position read. 1 game skipped: no [FEN] tag or an illegal move.");
  await page.getByRole("button", { name: "Create homework link" }).click();
  await expect(page.getByTestId("homework-url")).toHaveText(new RegExp(`/homework/${ID}$`));
  expect(sent).toEqual({ kind: "homework", data: { title: "Back ranks", positions: [{ ...MATE, tree: [{ m: "a1a8", c: "The back rank." }, { m: "a1b1" }] }] } });
});

test("homework: a coach's variation counts as solved first try, and the coach's note shows after", async ({ page }) => {
  await serve(page, { kind: "homework", at: AT, data: { title: "Back ranks", positions: [{ ...MATE, alts: [["a1b1"]], comment: "The back rank." }] } });
  await page.goto(`/homework/${ID}`);
  await page.getByRole("button", { name: "Add to my training" }).click();
  await page.getByRole("link", { name: "Start the homework" }).click();
  await expect(page.getByTestId("homework-comment")).toHaveCount(0); // not before the answer
  const input = page.getByLabel("Your move");
  await input.fill("Rb1");
  await input.press("Enter");
  await expect(page.getByTestId("puzzle-status")).toHaveText(/^Also right: your coach gave this as a variation\. The main line plays Ra8#\./);
  await expect(page.getByTestId("homework-comment")).toHaveText("Your coach's note: The back rank.");
  await page.goto("/puzzles");
  await expect(page.getByTestId("homework-progress")).toHaveText("1 of 1 solved first try, 1 in all");
});

test("homework: the coach's note stays hidden after a wrong move while a retry is offered", async ({ page }) => {
  await serve(page, { kind: "homework", at: AT, data: { title: "Back ranks", positions: [{ ...MATE, comment: "Ra8 is mate." }] } });
  await page.goto(`/homework/${ID}`);
  await page.getByRole("button", { name: "Add to my training" }).click();
  await page.getByRole("link", { name: "Start the homework" }).click();
  const input = page.getByLabel("Your move");
  await input.fill("Kh1");
  await input.press("Enter");
  await expect(page.getByTestId("puzzle-status")).toContainText("Not the move.");
  await expect(page.getByRole("button", { name: "Take it back" })).toBeVisible();
  await expect(page.getByTestId("homework-comment")).toHaveCount(0); // it would give the answer away
  await page.getByRole("button", { name: "Show solution" }).click();
  await expect(page.getByTestId("homework-comment")).toHaveText("Your coach's note: Ra8 is mate.");
});

test("settings lists your links and revokes one", async ({ page }) => {
  await signedIn(page);
  let links = [{ id: ID, kind: "profile", at: AT, title: "Ana" }];
  let other = false;
  await page.route("**/api/share", (route) => route.fulfill({ json: { links } }));
  await page.route(`**/api/share/${ID}`, (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    if (other) return route.fulfill({ status: 403, json: { error: "account" } });
    links = [];
    return route.fulfill({ status: 204 });
  });
  await page.goto("/settings");
  const panel = page.getByRole("region", { name: "Your links" });
  await expect(panel.getByRole("link", { name: "Profile snapshot" })).toHaveAttribute("href", `/shared/${ID}`);
  // another account signed in in another tab: the link still opens, so nothing says it is revoked
  other = true;
  await panel.getByRole("button", { name: "Revoke Ana" }).click();
  await expect(panel.getByRole("status")).toContainText("belongs to the other Lichess account");
  await expect(panel.getByRole("link", { name: "Profile snapshot" })).toHaveCount(1);
  other = false;
  await panel.getByRole("button", { name: "Revoke Ana" }).click();
  await expect(panel.getByRole("status")).toHaveText("Link revoked.");
  await expect(panel.getByRole("link", { name: "Profile snapshot" })).toHaveCount(0);
});
