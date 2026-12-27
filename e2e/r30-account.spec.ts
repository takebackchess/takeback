import { expect, test, type Page } from "@playwright/test";

/** Settings, signed in at a stand-in server that keeps the sign-in and the Lichess key. */
async function signedIn(page: Page) {
  const server = { user: true, key: true };
  await page.route("**/api/auth/session**", (route) => {
    if (route.request().method() === "DELETE") { server.user = false; return route.fulfill({ status: 204 }); }
    return route.fulfill({ json: { available: true, user: server.user ? { id: "ana", name: "Ana" } : null, ...(route.request().url().includes("key=1") && server.user && { key: server.key }) } });
  });
  await page.route("**/api/share**", (route) => (server.user ? route.fulfill({ json: { links: [] } }) : route.fulfill({ status: 401, json: { error: "signin" } })));
  await page.route("**/api/sync", (route) => {
    if (route.request().method() === "DELETE") { server.key = false; return route.fulfill({ status: 204 }); }
    return route.fulfill({ json: null });
  });
  await page.goto("/settings");
  await expect(page.getByText("you don't need a token")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your links" }).or(page.locator("#links-h"))).toBeVisible();
}

test("signing out on purpose shows no ended sign-in, and the links go (251)", async ({ page }) => {
  await signedIn(page);
  await page.getByTestId("account").getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator("#links-h")).toHaveCount(0);
  await expect(page.getByText("Your sign-in has ended")).toHaveCount(0);
  await expect(page.getByText("you don't need a token")).toHaveCount(0);
});

test("after deleting the synced data the page says the Lichess key is gone (252)", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await signedIn(page);
  await page.getByRole("button", { name: "Delete my synced data" }).click();
  await expect(page.getByText("Your Lichess key was deleted with your synced data")).toBeVisible();
  await expect(page.getByText("you don't need a token")).toHaveCount(0);
  await expect(page.locator("#links-h")).toBeVisible(); // still signed in
});

test("a wipe after signing out leaves no account name behind (253)", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await signedIn(page);
  const off = () => page.evaluate(() => localStorage.getItem("blindspot:syncOff")).catch(() => "reloading"); // the wipe reloads the page
  await page.getByRole("button", { name: "Delete my synced data" }).click();
  await expect.poll(off).toBe("ana");
  await page.getByTestId("account").getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator("#links-h")).toHaveCount(0);
  await expect(page.getByText("You are signed in: before deleting anything")).toHaveCount(0);
  await page.getByRole("button", { name: "Delete all data on this device" }).click();
  await expect.poll(off).toBeNull();
});
