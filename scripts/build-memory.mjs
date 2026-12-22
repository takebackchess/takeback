// Usage: node scripts/build-memory.mjs <lichess_db_puzzle.csv[.zst]>  (OUT env = output dir)
import { createReadStream, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";
import { boardField, createSampler, keep, parseRow, pieceCount, safeOutDir, stripSkippable } from "./puzzles-lib.mjs";

const input = process.argv[2];
if (!input) {
  console.error("usage: node scripts/build-memory.mjs <csv or csv.zst>");
  process.exit(2);
}
let out;
try {
  out = safeOutDir(process.env.OUT ?? "public/memory", process.cwd());
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const sampler = createSampler(200);
const stages = [createReadStream(input)];
if (input.endsWith(".zst")) stages.push(stripSkippable(), createZstdDecompress());
try {
  // nothing is deleted before the whole input parsed
  await pipeline(...stages, async (src) => {
    for await (const line of createInterface({ input: src, crlfDelay: Infinity })) {
      const p = parseRow(line);
      if (!p || !keep(p) || !p.themes.includes("masterVsMaster")) continue;
      sampler.add(String(pieceCount(p.fen)), boardField(p.fen));
    }
  });
} catch (e) {
  console.error(`cannot read ${input}: ${e.message}`);
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const positions = {};
let total = 0;
for (const [count, items] of sampler.result()) {
  positions[count] = items.sort();
  total += items.length;
}
writeFileSync(
  `${out}/real.json`,
  JSON.stringify({ generated: new Date().toISOString(), source: "lichess_db_puzzle.csv.zst", positions }),
);
console.log(`${total} positions across ${Object.keys(positions).length} piece counts`);
