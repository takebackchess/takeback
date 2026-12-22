// Which message keys each part of the app needs on the client, so a page ships those instead of the whole catalog.
// Usage: node scripts/route-keys.mjs   (writes lib/i18n/route-keys.json; lib/i18n/route-keys.test.ts checks it is current)
//
// A key counts as used by a route when a module the route imports (through `import`, `export … from` or `import()`)
// holds it as a string literal, holds its plural base (`x` for `x_one`), or holds a key-like prefix it starts with
// (`games.tag.` in `\`games.tag.${tag}\`` or `'games.tag.' + tag`). Server modules count too: they hand keys to
// client components as props.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, dirname, resolve as resolvePath, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALE = join(ROOT, "app", "[locale]");
export const OUT = join(ROOT, "lib", "i18n", "route-keys.json");
const PLURAL = /_(zero|one|two|few|many|other)$/;
const KEY_PREFIX = /^[a-z][A-Za-z0-9_-]*\.[A-Za-z0-9_.-]*$/;

/** English keys: the catalog every locale's keys are a subset of (plural forms aside). */
export function englishKeys() {
  const dir = join(ROOT, "messages", "en");
  return readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((f) => Object.keys(JSON.parse(readFileSync(join(dir, f), "utf8"))));
}

function resolve(spec, from) {
  let base;
  if (spec.startsWith("@/")) base = join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = resolvePath(dirname(from), spec);
  else return null; // a package
  // only source modules: the message JSON the layout imports would otherwise count every key as used
  for (const s of [".ts", ".tsx", "/index.ts", "/index.tsx", ""]) {
    const p = base + s;
    if (/\.tsx?$/.test(p) && existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every source module reachable from `entries`, type-only imports aside. */
export function reachable(entries) {
  const seen = new Set(entries), stack = [...entries];
  while (stack.length) {
    const file = stack.pop();
    for (const m of readFileSync(file, "utf8").matchAll(IMPORT)) {
      const r = resolve(m[1] ?? m[2], file);
      if (r && !seen.has(r)) { seen.add(r); stack.push(r); }
    }
  }
  return seen;
}

/** The keys (of `keys`) that `modules` use. */
export function usedKeys(modules, keys) {
  const lits = new Set(), prefixes = new Set();
  for (const file of modules) {
    const src = readFileSync(file, "utf8");
    // one pass per quote: a single alternation falls out of step at an apostrophe in a comment ("don't")
    for (const re of [/'([^'\n]*)'/g, /"([^"\n]*)"/g, /`([^`$]*)`/g]) for (const m of src.matchAll(re)) lits.add(m[1]);
    for (const m of src.matchAll(/`([^`$]*)\$\{/g)) prefixes.add(m[1]);
  }
  for (const l of lits) if (l.endsWith(".")) prefixes.add(l);
  const pre = [...prefixes].filter((p) => KEY_PREFIX.test(p));
  return keys.filter((k) => lits.has(k) || lits.has(k.replace(PLURAL, "")) || pre.some((p) => k.startsWith(p)));
}

const tsx = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? tsx(p) : /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
});

/** Route → keys: `root` for the [locale] layout and its error.tsx, `home` for its own page and not-found, then one entry per top-level
 *  segment (minus what `root` already ships), read by components/i18n/Messages.tsx. */
export function routeKeys() {
  const keys = englishKeys();
  // error.tsx renders inside the layout, in place of the page, with only the layout's messages
  const root = usedKeys(reachable([join(LOCALE, "layout.tsx"), join(LOCALE, "error.tsx")]), keys);
  const shipped = new Set(root);
  const out = { root };
  const rest = (entries) => usedKeys(reachable(entries), keys).filter((k) => !shipped.has(k));
  out.home = rest([join(LOCALE, "page.tsx"), join(LOCALE, "not-found.tsx")]);
  for (const seg of readdirSync(LOCALE).sort()) {
    const dir = join(LOCALE, seg);
    if (statSync(dir).isDirectory()) out[seg] = rest(tsx(dir));
  }
  return out;
}

/** Keys no module uses: either dead or built in a way this scan cannot see (then the page would show the raw key). */
export const unusedKeys = () => {
  const keys = englishKeys();
  const used = new Set(usedKeys(reachable([...tsx(join(ROOT, "app")), ...tsx(join(ROOT, "components")), ...tsx(join(ROOT, "lib"))]), keys));
  return keys.filter((k) => !used.has(k));
};

export const serialize = (routes) => JSON.stringify(routes, null, 0).replace(/\],"/g, '],\n"') + "\n";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const routes = routeKeys();
  writeFileSync(OUT, serialize(routes));
  for (const [r, ks] of Object.entries(routes)) console.log(`${r}: ${ks.length}`);
  console.log(`wrote ${relative(ROOT, OUT)}`);
}
