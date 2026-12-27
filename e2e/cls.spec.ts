import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

// Ruling 6: CLS < 0.1 on a fresh, phone-sized load (pages fill in from IndexedDB after first paint).
const ROUTES = ["/", "/otto", "/more", "/puzzles", "/puzzles/rated", "/memory", "/plan", "/blindfold", "/masters", "/masters/lessons/opera", "/settings"];
const DIR = path.join(__dirname, "fixtures", "puzzles");

async function servePuzzles(page: Page) {
  const serve = (route: import("@playwright/test").Route) =>
    route.fulfill({ path: path.join(DIR, new URL(route.request().url()).pathname.replace(/^\/puzzles\//, "")) });
  await page.route("**/puzzles/**/*.json", serve);
  await page.route("**/puzzles/index.json", serve);
}

type Shifts = { cls: number; what: string[] };

test.use({ viewport: { width: 412, height: 823 } });

for (const route of ROUTES) {
  test(`CLS < 0.1 on ${route}`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __shifts: Shifts };
      w.__shifts = { cls: 0, what: [] };
      type Entry = PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Node }[] };
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Entry[]) {
          if (e.hadRecentInput) continue;
          w.__shifts.cls += e.value;
          w.__shifts.what.push(`${e.value.toFixed(4)}: ${(e.sources ?? []).map((s) => (s.node?.textContent ?? "").slice(0, 40)).join(" | ")}`);
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    // Lighthouse mobile slows the CPU 4x; at full speed IndexedDB answers before first paint and hides shifts.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await servePuzzles(page);
    await page.goto(route);
    await page.waitForTimeout(2500);
    const { cls, what } = await page.evaluate(() => (window as unknown as { __shifts: Shifts }).__shifts);
    expect(cls, what.join("\n")).toBeLessThan(0.1);
  });
}
