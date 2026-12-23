import { Dela_Gothic_One, Shantell_Sans, Sofia_Sans, Sofia_Sans_Extra_Condensed } from "next/font/google";

// next/font only accepts literal options, so FONT_CONFIG (lib/font-config.ts) is spelled out here;
// lib/font-config.test.ts checks the calls match it. Both are variable, so every weight shares one file.
// Text and controls.
export const body = Sofia_Sans({ subsets: ["latin", "latin-ext", "cyrillic"], display: "swap", variable: "--font-body", fallback: ["system-ui", "sans-serif"] });
// Scores, clocks and headlines (.font-num and font-display in globals.css).
export const condensed = Sofia_Sans_Extra_Condensed({ subsets: ["latin", "latin-ext", "cyrillic"], display: "swap", variable: "--font-x", fallback: ["system-ui", "sans-serif"] });
// The comic's lettering (app/comic.css): titles and bangs, and everything the pieces and the page say. Not preloaded: the
// other pages don't use them.
export const poster = Dela_Gothic_One({ subsets: ["latin", "latin-ext", "cyrillic"], display: "swap", weight: "400", preload: false, variable: "--font-poster", fallback: ["Arial Black", "sans-serif"] });
export const hand = Shantell_Sans({ subsets: ["latin", "latin-ext", "cyrillic"], display: "swap", preload: false, variable: "--font-hand", fallback: ["Comic Sans MS", "sans-serif"] });
