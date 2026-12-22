import { Sofia_Sans, Sofia_Sans_Extra_Condensed } from "next/font/google";

// next/font only accepts literal options, so FONT_CONFIG (lib/font-config.ts) is spelled out here;
// lib/font-config.test.ts checks the calls match it. Both are variable, so every weight shares one file.
// Text and controls.
export const body = Sofia_Sans({ subsets: ["latin", "latin-ext", "cyrillic"], display: "swap", variable: "--font-body", fallback: ["system-ui", "sans-serif"] });
// Scores, clocks and headlines (.font-num and font-display in globals.css).
export const condensed = Sofia_Sans_Extra_Condensed({ subsets: ["latin", "latin-ext", "cyrillic"], display: "swap", variable: "--font-x", fallback: ["system-ui", "sans-serif"] });
