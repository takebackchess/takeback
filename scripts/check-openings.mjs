// The opening guides against Stockfish: every main-line move, every trap's mistake and its refutation, every basics move.
// Usage: node scripts/check-openings.mjs [depth=20] [guide id]   (exits 1 when a claim does not hold)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { Chess } from "chess.js";

const depth = Number(process.argv[2] ?? 20), only = process.argv[3];
const read = (f) => JSON.parse(readFileSync(new URL(`../content/openings/${f}`, import.meta.url), "utf8"));
const bin = join(createRequire(import.meta.url).resolve("stockfish/package.json"), "..", "bin", "stockfish-19-lite-single.js");
const sf = spawn(process.execPath, [bin], { stdio: ["pipe", "pipe", "ignore"] });
let buf = "", onLine = () => {};
sf.stdout.on("data", (d) => { buf += d; const ls = buf.split(/\r?\n/); buf = ls.pop(); ls.forEach((l) => onLine(l)); });
const until = (send, done) => new Promise((r) => { onLine = (l) => done(l) && r(); sf.stdin.write(`${send}\n`); });
await until("uci", (l) => l === "uciok");

/** Centipawns for the side to move (mate = ±10000), and the best move. */
async function evaluate(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { cp: -10000, best: "" };
  let cp = 0, best = "";
  await until(`position fen ${fen}\ngo depth ${depth}`, (l) => {
    const m = /score (cp|mate) (-?\d+)/.exec(l);
    if (m) cp = m[1] === "cp" ? Number(m[2]) : Number(m[2]) > 0 ? 10000 : -10000;
    if (l.startsWith("bestmove")) { best = l.split(" ")[1]; return true; }
  });
  return { cp, best };
}
let failed = 0;
const fail = (s) => { failed++; console.log(`FAIL ${s}`); };
/** What the last mover gave away with `san`, and the position after it for them. */
async function cost(c, san) {
  const before = await evaluate(c.fen());
  c.move(san);
  const after = -(await evaluate(c.fen())).cp;
  return { loss: before.cp - after, after, best: before.best };
}

const MAIN_MAX = 60; // a main-line move may cost this much against the engine's first choice
const TRAP_MIN = 40; // a mistake costs at least this much
for (const [id, g] of Object.entries(read("lines.json"))) {
  if (only && only !== id) continue;
  const c = new Chess(), losses = [];
  for (const x of g.line.split(" ")) {
    const san = x.split(":")[0], r = await cost(c, san);
    losses.push(`${san} ${r.loss}`);
    if (r.loss > MAIN_MAX) fail(`${id}: ${san} costs ${r.loss} (${r.best})`);
  }
  const end = await evaluate(c.fen());
  console.log(`${id}: end ${c.turn() === "w" ? end.cp : -end.cp} (White)  [${losses.join(", ")}]`);
  for (const [name, trap] of Object.entries(g.traps)) {
    const sans = trap.line.split(" "), t = new Chess(), out = [];
    for (const [i, san] of sans.entries()) {
      if (i + 1 < trap.bad) { t.move(san); continue; }
      const r = await cost(t, san);
      out.push(`${san} loss ${r.loss} after ${r.after}${r.loss > 40 ? ` best ${r.best}` : ""}`);
      if (i + 1 === trap.bad && !trap.even && r.loss < TRAP_MIN) fail(`${id}/${name}: ${san} costs only ${r.loss}`);
      // the side that punishes plays well; the other one may go on erring
      if (i + 1 > trap.bad && (i + 1 - trap.bad) % 2 && r.loss > MAIN_MAX && r.after < 300) fail(`${id}/${name}: refuting ${san} costs ${r.loss} (${r.best})`);
    }
    if (trap.even) { // the claim: the capture wins nothing
      const e = await evaluate(t.fen());
      if (Math.abs(e.cp) > MAIN_MAX) fail(`${id}/${name}: not even (${e.cp})`);
    }
    console.log(`  ${name}: ${out.join(" | ")}`);
  }
}
if (!only || only === "basics") for (const [id, b] of Object.entries(read("basics.json"))) {
  for (const san of b.accept) {
    const c = new Chess();
    b.line.split(" ").filter(Boolean).forEach((m) => c.move(m));
    const r = await cost(c, san);
    console.log(`basics/${id}: ${san} loss ${r.loss} after ${r.after}`);
    if (r.loss > MAIN_MAX) fail(`basics/${id}: ${san} costs ${r.loss} (${r.best})`);
  }
}
sf.stdin.write("quit\n");
sf.kill();
process.exit(failed ? 1 : 0);
