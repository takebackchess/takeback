// Usage: node scripts/build-puzzles.mjs <lichess_db_puzzle.csv[.zst]>  (OUT env = output dir)
import { createReadStream, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";
import { bandOf, createSampler, keep, parseRow, safeOutDir, shardKeys, stripSkippable, toTuple } from "./puzzles-lib.mjs";

const input = process.argv[2];
if (!input) {
  console.error("usage: node scripts/build-puzzles.mjs <csv or csv.zst>");
  process.exit(2);
}
let out;
try {
  out = safeOutDir(process.env.OUT ?? "public/puzzles", process.cwd());
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const sampler = createSampler();
const stages = [createReadStream(input)];
if (input.endsWith(".zst")) stages.push(stripSkippable(), createZstdDecompress());
try {
  // pipeline forwards file and zstd errors; nothing is deleted before the whole input parsed
  await pipeline(...stages, async (src) => {
    for await (const line of createInterface({ input: src, crlfDelay: Infinity })) {
      const p = parseRow(line);
      if (!p || !keep(p)) continue;
      const band = bandOf(p.rating);
      for (const k of shardKeys(p.themes)) sampler.add(`${k}/${band}`, p);
    }
  });
} catch (e) {
  console.error(`cannot read ${input}: ${e.message}`);
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
const shards = {};
let total = 0;
let max = 0;
for (const [kb, items] of sampler.result()) {
  const [key, band] = kb.split("/");
  items.sort((a, b) => a.rating - b.rating || (a.id < b.id ? -1 : 1));
  const json = JSON.stringify(items.map(toTuple));
  mkdirSync(`${out}/${key}`, { recursive: true });
  writeFileSync(`${out}/${key}/${band}.json`, json);
  (shards[key] ??= {})[band] = items.length;
  total += items.length;
  max = Math.max(max, Buffer.byteLength(json));
}
writeFileSync(
  `${out}/index.json`,
  JSON.stringify({ generated: new Date().toISOString(), source: "lichess_db_puzzle.csv.zst", shards }),
);
console.log(`${total} shard entries, largest shard ${max} bytes`);
if (max >= 1_000_000) {
  console.error("shard >= 1 MB");
  process.exit(1);
}
