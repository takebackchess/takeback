// Checks Otto's week with the engine: in every panel the answer is the best move, by a clear margin. Where the game is
// a draw or won whatever is played, the answer has to win the most material instead.
// Usage: node scripts/verify-otto.mjs   [day …]   (about a minute; run it after changing lib/otto/story.ts)
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const { Chess } = createRequire(import.meta.url)("chess.js");
const src = ts.transpileModule(readFileSync("lib/otto/story.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { WEEK } = await import(`data:text/javascript,${encodeURIComponent(src)}`);

const sf = spawn(process.execPath, ["node_modules/stockfish/bin/stockfish-19-lite-single.js"], { stdio: ["pipe", "pipe", "ignore"] });
let buf = "", seen = () => {};
sf.on("exit", (c) => { if (c) { console.error(`engine stopped (${c})`); process.exit(1); } });
sf.stdout.on("data", (d) => { buf += d; const l = buf.split("\n"); buf = l.pop(); l.forEach((x) => seen(x)); });
const top = (fen) => new Promise((done) => {
  const pv = {};
  seen = (l) => {
    const m = l.match(/ multipv (\d+) score (cp|mate) (-?\d+).* pv (\S+)(?: (\S+))?/);
    if (m) pv[m[1]] = { uci: m[4], reply: m[5], cp: m[2] === "mate" ? Math.sign(+m[3]) * (100000 - Math.abs(+m[3]) * 100) : +m[3] };
    if (l.startsWith("bestmove")) done(Object.values(pv));
  };
  sf.stdin.write(`setoption name MultiPV value 4\nposition fen ${fen}\ngo depth 14\n`);
});
const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const count = (c) => c.board().flat().reduce((s, p) => s + (p ? (p.color === c.turn() ? 1 : -1) * V[p.type] : 0), 0);
/** What the side to move is up after `d` half-moves of best play, captures counted. */
const material = (c, d, a = -99, b = 99) => {
  const moves = c.moves({ verbose: true });
  if (!moves.length) return c.isCheck() ? -99 : 0;
  if (!d) return count(c);
  for (const m of moves) { c.move(m); const v = -material(c, d - 1, -b, -a); c.undo(); if (v > a) a = v; if (a >= b) break; }
  return a;
};
const wins = (fen, best) => {
  const c = new Chess(fen), few = c.board().flat().filter(Boolean).length < 6, all = c.moves({ verbose: true }).map((m) => { c.move(m); const v = -material(c, few ? 4 : 3); c.undo(); return [m.from + m.to, v]; });
  const mine = all.find(([u]) => u === best)[1];
  return all.every(([u, v]) => u === best || v < mine);
};
const MATE = 99900, only = process.argv.slice(2).map(Number); // mate at once
let bad = 0;
for (const [d, day] of WEEK.entries()) if (!only.length || only.includes(d + 1)) for (const [i, p] of day.entries()) {
  const c = new Chess(); c.clear();
  for (const x of p.pos.split(" ")) c.put({ color: x[0], type: x[1].toLowerCase() }, x.slice(2));
  const fen = `${c.fen().split(" ")[0]} w - - 0 1`;
  let r; try { if (new Chess(fen.replace(' w ', ' b ')).isCheck()) throw new Error('Black is in check'); r = await top(fen); } catch (e) { bad++; console.log(`${d + 1}.${i + 1} BAD ${e.message}`); continue; }
  const other = r.find((x) => x.uci.slice(0, 4) !== p.best), ok = r[0]?.uci.slice(0, 4) === p.best && (!other || r[0].cp - other.cp >= 150 || (r[0].cp === MATE && other.cp < MATE)) || ((r[0].uci.startsWith(p.best) || r.every((x) => Math.abs(x.cp) < 60)) && wins(fen, p.best));
  if (!ok) bad++;
  console.log(`${d + 1}.${i + 1} ${ok ? "ok " : "BAD"} ${r.map((x) => `${x.uci} ${x.cp}`).join("  ")}`);
}
sf.kill();
console.log(bad ? `${bad} to fix` : "all right");
process.exit(bad ? 1 : 0);
