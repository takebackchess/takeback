// Checks WCAG contrast of the text colours in app/globals.css (light :root and the dark data-theme block) and app/comic.css.
// Run: node docs/design/contrast-check.mjs   (exits 1 if any pair is under 4.5:1)
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
const block = (start) => { const i = css.indexOf(start); if (i < 0) throw new Error("not found: " + start); return css.slice(i, css.indexOf("}", i)); };
const vars = (src) => Object.fromEntries([...src.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
const light = vars(block("--paper: #"));
const dark = { ...light, ...vars(block(':root[data-theme="dark"] {')) };

const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

const grounds = ["paper", "surface", "surface-2"];
const pairs = [
  ...["ink", "ink-soft", "accent", "danger"].flatMap((f) => grounds.map((g) => [f, g])),
  ["accent-ink", "accent"],
  ["on-danger", "danger"],
];
// Graphics (a dot, a bar, a ring) need 3:1 on the grounds: the gold --mark.
const graphics = grounds.map((g) => ["mark", g]);
// The board is the same in both schemes.
const board = [["coord-on-light", "board-book-l"], ["coord-on-dark", "board-book-d"]];
let failed = 0;
for (const [name, t] of [["light", light], ["dark", dark]]) {
  for (const [f, g] of name === "light" ? [...pairs, ...board] : pairs) {
    const r = ratio(t[f], t[g]);
    if (!(r >= 4.5)) { failed++; console.log(`${name}: ${f} on ${g} = ${r.toFixed(2)} FAIL`); }
  }
  for (const [f, g] of graphics) {
    const r = ratio(t[f], t[g]);
    if (!(r >= 3)) { failed++; console.log(`${name}: ${f} on ${g} = ${r.toFixed(2)} FAIL (graphic, 3:1)`); }
  }
}
// The comic look (app/comic.css): its own inks on its own grounds, by day and in the night edition.
const comic = readFileSync(new URL("../../app/comic.css", import.meta.url), "utf8");
const part = (start) => { const i = comic.indexOf(start); if (i < 0) throw new Error("not found: " + start); return vars(comic.slice(i, comic.indexOf("}", i))); };
const day = part('--ground: #'), night = { ...day, ...part(':root[data-look="comic"][data-theme="dark"] {') };
for (const [name, t] of [["comic day", day], ["comic night", night]]) {
  for (const f of ["ink", "ink-soft", "accent", "danger"]) for (const g of ["ground", "surface", "surface-2", "play"]) {
    if (g === "play" && (f === "accent" || f === "danger")) continue; // no coloured words stand on the panel you play in
    const r = ratio(t[f], t[g]);
    if (!(r >= 4.5)) { failed++; console.log(`${name}: ${f} on ${g} = ${r.toFixed(2)} FAIL`); }
  }
}
console.log(failed ? `${failed} pair(s) under 4.5:1` : "all text pairs >= 4.5:1 and graphics >= 3:1 in light and dark");
process.exit(failed ? 1 : 0);
