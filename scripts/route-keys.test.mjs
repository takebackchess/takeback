import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OUT, routeKeys, serialize, unusedKeys } from "./route-keys.mjs";

// Each page ships only the message keys its client components use (components/i18n/Messages.tsx). A key a page uses
// but does not ship shows as the raw key, so these guard the generated lists.
describe("route message keys", () => {
  const routes = routeKeys();

  it("lib/i18n/route-keys.json is current (run `npm run i18n:routes` after changing keys or imports)", () => {
    expect(readFileSync(OUT, "utf8").replace(/\r\n/g, "\n")).toBe(serialize(routes)); // a Windows checkout may hold CRLF
  });

  it("finds every key in the code: a key built some other way would be missing from its page", () => {
    expect(unusedKeys()).toEqual([]);
  });

  it("each segment that needs keys of its own mounts them", () => {
    const missing = Object.entries(routes).filter(([route, keys]) => {
      if (route === "root" || keys.length === 0) return false;
      const files = route === "home" ? ["app/[locale]/page.tsx", "app/[locale]/not-found.tsx"] : [`app/[locale]/${route}/layout.tsx`];
      return !files.every((f) => existsSync(f) && readFileSync(f, "utf8").includes(`<Messages route="${route}">`));
    }).map(([route]) => route);
    expect(missing).toEqual([]);
  });

  it("ships far less than the whole catalog on the layout", () => {
    expect(routes.root.length).toBeLessThan(400);
    expect(routes.root).toContain("nav.home");
  });
});
