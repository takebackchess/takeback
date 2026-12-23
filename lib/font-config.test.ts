import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FONT_CONFIG } from "./font-config";

describe("fonts", () => {
  it("loads every face with the Cyrillic subset", () => {
    expect(FONT_CONFIG.subsets).toContain("cyrillic");
    const src = readFileSync(new URL("./fonts.ts", import.meta.url), "utf8");
    for (const family of ["Sofia_Sans", "Sofia_Sans_Extra_Condensed", "Dela_Gothic_One", "Shantell_Sans"]) {
      const literal = `${family}({ subsets: ${JSON.stringify(FONT_CONFIG.subsets).replaceAll(",", ", ")}, display: "${FONT_CONFIG.display}"`;
      expect(src.split(literal).length - 1).toBe(1);
    }
  });
});
