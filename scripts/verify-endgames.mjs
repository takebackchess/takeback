// Checks every syllabus position against the Lichess tablebase and writes lib/endgames/syllabus.fixture.json,
// so the unit tests hold the syllabus to the tablebase without the network. Run: node scripts/verify-endgames.mjs
// Answers are cached in the OS temp dir (TB_CACHE overrides) so a rerun only asks for what changed.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { SYLLABUS } from '../lib/endgames/syllabus.ts';
import { judge, judgeReply, keeps, validStart } from '../lib/endgames/rules.ts';

const CACHE = process.env.TB_CACHE ?? join(tmpdir(), 'blindspot-tablebase.json');
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tb(fen) {
  if (cache[fen]) return cache[fen];
  for (;;) {
    const r = await fetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`, { headers: { 'User-Agent': 'Takeback syllabus check' } });
    if (r.status === 429) { await sleep(61_000); continue; }
    if (!r.ok) throw new Error(`${r.status} for ${fen}`);
    const d = await r.json();
    cache[fen] = { category: d.category, dtz: d.dtz, dtm: d.dtm, checkmate: d.checkmate, moves: d.moves.map((m) => ({ uci: m.uci, san: m.san, category: m.category })) };
    writeFileSync(CACHE, JSON.stringify(cache));
    await sleep(250);
    return cache[fen];
  }
}
/** Your moves to success with best play on both sides, by the same rules as the drill (no move limit). */
async function line(p) {
  const you = p.fen.split(' ')[1];
  const c = new Chess(p.fen);
  for (let made = 1; made <= 150; made++) {
    const m = (await tb(c.fen())).moves[0];
    c.move(m.san);
    const status = c.isCheckmate() ? 'checkmate' : c.isGameOver() ? 'draw' : 'playing';
    const v = judge(p.goal, Infinity, you, c.fen(), status, m.category, made);
    if (v === 'won') return made;
    if (v === 'failed') throw new Error(`${p.id}: best play failed at move ${made}`);
    if (v === 'held') return made;
    const r = (await tb(c.fen())).moves[0];
    c.move(r.san);
    const after = judgeReply(p.goal, c.isCheckmate() ? 'checkmate' : c.isGameOver() ? 'draw' : 'playing');
    if (after === 'held') return made;
    if (after === 'failed') throw new Error(`${p.id}: reply ended it at move ${made}`);
  }
  return Infinity;
}

const out = {};
let bad = 0;
const ids = new Set();
for (const p of SYLLABUS) {
  if (ids.has(p.id)) { console.log(`DUPLICATE ${p.id}`); bad++; }
  ids.add(p.id);
  if (!validStart(p.fen)) { console.log(`INVALID ${p.id} ${p.fen}`); bad++; continue; }
  const d = await tb(p.fen);
  const good = d.moves.filter((m) => keeps(p.goal, m.category)).map((m) => m.san);
  const ok = d.category === p.goal;
  const n = p.goal === 'win' && ok ? await line(p) : null;
  out[p.id] = { fen: p.fen, category: d.category, dtz: d.dtz, dtm: d.dtm, good, line: n };
  if (!ok) bad++;
  const want = n === null ? '' : ` line ${n} -> limit ${n + Math.max(4, Math.ceil(n / 2))} (have ${p.limit})`;
  console.log(`${ok ? 'ok ' : 'BAD'} ${p.id.padEnd(10)} ${p.goal}/${d.category} good ${good.length}/${d.moves.length} [${good.slice(0, 6).join(' ')}]${want}`);
}
writeFileSync(new URL('../lib/endgames/syllabus.fixture.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log(`${SYLLABUS.length} positions, ${bad} problems`);
process.exitCode = bad ? 1 : 0;
