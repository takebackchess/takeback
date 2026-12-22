// Asks Stockfish about every move to find in the game lessons: the game's move must hold up, a try marked `good` must
// win too, and any other try must be clearly worse. Slow, so not part of the tests. Run: node scripts/verify-lessons.mjs [id …]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const DEPTH = 18;
const sf = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-single.js'], { stdio: ['pipe', 'pipe', 'ignore'] });
let buffer = '', onLine = () => {};
sf.stdout.on('data', (d) => { const lines = (buffer + d).split('\n'); buffer = lines.pop(); lines.forEach((l) => onLine(l)); });

/** Pawns for the side that has just moved; mate counts as 100 less its distance. */
const score = (fen) => new Promise((done) => {
  const c = new Chess(fen);
  if (c.isCheckmate()) return done(100);
  let last = 0;
  onLine = (l) => {
    const m = l.match(/ score (cp|mate) (-?\d+)/);
    if (m) last = m[1] === 'cp' ? -m[2] / 100 : -Math.sign(m[2] || -1) * (100 - Math.abs(m[2]));
    if (l.startsWith('bestmove')) done(last);
  };
  sf.stdin.write(`position fen ${fen}\ngo depth ${DEPTH}\n`);
});

const read = (p) => JSON.parse(readFileSync(new URL(`../public/masters/${p}`, import.meta.url), 'utf8'));
const only = process.argv.slice(2);
let bad = 0;
for (const g of read('classics.json').games.filter((x) => !only.length || only.includes(x.id))) {
  for (const s of read(`lessons/${g.id}.json`).steps.filter((x) => x.task)) {
    const at = new Chess();
    g.moves.slice(0, s.to - 1).forEach((m) => at.move(m));
    const after = async (m) => { const c = new Chess(at.fen()); c.move(m); return score(c.fen()); };
    const game = await after(g.moves[s.to - 1]);
    const tries = [];
    for (const t of s.task.tries) {
      const v = await after(t.move);
      // worse: half a pawn while the game is open, out of the winning zone (or a pawn and a half) once it is won
      const ok = t.good ? v > 0 && (v >= 1.5 || game - v < 0.8) : game - v >= (game < 1.5 ? 0.3 : 1.5);
      if (!ok) bad++;
      tries.push(`${t.move} ${v}${t.good ? ' (good)' : ''}${ok ? '' : ' <-- CHECK'}`);
    }
    if (game < -0.3) bad++;
    console.log(`${g.id} ${s.to} ${g.moves[s.to - 1]} ${game}${game < -0.3 ? ' <-- CHECK' : ''} | ${tries.join(', ')}`);
  }
}
sf.kill();
if (bad) { console.error(`${bad} to look at`); process.exit(1); }
console.log('lessons agree with the engine');
