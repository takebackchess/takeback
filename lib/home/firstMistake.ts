import { moverWinPct } from '@/lib/analysis/classify';
import { parseInitialMs, timeControlOf } from '@/lib/analysis/tags';
import { incrementMs, spentMs } from '@/lib/clock';
import type { Engine } from '@/lib/engine/uci';
import { outcome } from '@/lib/games/filter';
import { parsePgn } from '@/lib/pgn/parse';
import { trivial } from '@/lib/puzzles/critical';
import type { GameRow, LichessEval, MoveRow, Score } from '@/lib/types';

// The home page's name box: one of the visitor's own mistakes, found while they wait. A quick look along each game,
// lost ones first, then a deeper look at each move that seems to drop a lot. The first that stands is shown.
const DROP = 20; // win % the move must cost
const NEAR = 8; // win % the quick look must see lost for a second look, when no move stood in the first
const GAP = 10; // win % the best move is ahead of the second, so there is one answer to find
const OPEN = [25, 97] as const; // still to be played for before it; a free piece (about 93) that was missed counts
const FIRST = 6; // the first three moves each are opening theory, not a mistake to find
export const BUDGET_MS = 45_000;

export type FirstMistake = { game: GameRow; ply: number; fen: string; san: string; uci: string; bestUci: string; prevUci: string; spentMs?: number;
  /** what the engine expects after it, their reply first */
  line: string[] };
export type Reading = { game: GameRow; fen: string; uci: string };

/** Lost games first, those Lichess has already evaluated before the rest (they take no search), newest first. */
export const readingOrder = (games: GameRow[]) => [...games].sort((a, b) =>
  Number(outcome(b) === 'loss') - Number(outcome(a) === 'loss') || Number(!!b.lichessAnalysis) - Number(!!a.lichessAnalysis) || b.date - a.date);

const known = (e?: LichessEval): Score | undefined => (e?.mate !== undefined ? { mate: e.mate } : e?.eval !== undefined ? { cp: e.eval } : undefined);

type Search = Pick<Engine, 'analyse' | 'setOption'>;

export async function firstMistake(
  games: GameRow[],
  engine: Search,
  { onRead, signal, now = Date.now, budget = BUDGET_MS }: { onRead?: (r: Reading) => void; signal?: AbortSignal; now?: () => number; budget?: number } = {},
): Promise<FirstMistake | null> {
  const end = now() + budget;
  const near: { drop: number; check: () => Promise<FirstMistake | null>; read: Reading }[] = [];
  for (const game of readingOrder(games)) {
    const plies = parsePgn(game.pgn).plies.map((p) => ({ ...p, gameId: game.id }));
    const me = game.userColor[0] as 'w' | 'b';
    const quick = async (i: number) => { // the score of the position before ply i
      const site = known(game.lichessAnalysis?.[i - 1]);
      if (site) return site;
      engine.setOption('MultiPV', 1);
      return (await engine.analyse(plies[i].fen, 8, 40)).score;
    };
    let last: { i: number; score: Score } | undefined;
    for (let i = FIRST; i + 1 < plies.length; i++) {
      const p = plies[i];
      if (p.fen.split(' ')[1] !== me) continue;
      if (signal?.aborted || now() > end) return null;
      onRead?.({ game, fen: p.fen, uci: plies[i - 1].uci });
      const before = last?.i === i ? last.score : await quick(i);
      const win = moverWinPct(before, me);
      const after = await quick(i + 1);
      last = undefined;
      const drop = win - moverWinPct(after, me);
      if (win < OPEN[0] || win > OPEN[1] || drop < NEAR) continue;
      const check = () => deeper(engine, game, plies, i);
      if (drop < DROP) { near.push({ drop, check, read: { game, fen: p.fen, uci: plies[i - 1].uci } }); continue; }
      const m = await check();
      if (m) return m;
    }
  }
  // nothing stood: the quick look is short, and on a busy computer shorter still, so the moves it found suspicious
  // but not bad enough get the deeper look too, the worst first
  for (const n of near.sort((a, b) => b.drop - a.drop)) {
    if (signal?.aborted || now() > end) return null;
    onRead?.(n.read);
    const m = await n.check();
    if (m) return m;
  }
  return null;
}

/** The deeper look at the move of ply i: the mistake it is, or null when it was fine or had no single answer. */
async function deeper(engine: Search, game: GameRow, plies: MoveRow[], i: number): Promise<FirstMistake | null> {
  const p = plies[i], me = game.userColor[0] as 'w' | 'b';
  engine.setOption('MultiPV', 2);
  const best = await engine.analyse(p.fen, 18, 1000);
  if (!best.bestUci || best.bestUci === p.uci || !best.second) return null;
  if (trivial({ ...p, bestUci: best.bestUci }, plies[i - 1])) return null; // the only way out of check, or taking back: nothing to find
  // `second` may come from a shallower search than `score`: compare the two lines of one depth
  if (moverWinPct(best.bestAtSecond ?? best.score, me) - moverWinPct(best.second, me) < GAP) return null;
  const real = await engine.analyse(plies[i + 1].fen, 18, 700);
  if (moverWinPct(best.score, me) - moverWinPct(real.score, me) < DROP) return null;
  const tc = timeControlOf(game);
  return { game, ply: p.ply, fen: p.fen, san: p.san, uci: p.uci, bestUci: best.bestUci, prevUci: plies[i - 1].uci, line: real.pv?.length ? real.pv : real.bestUci ? [real.bestUci] : [],
    spentMs: spentMs(plies, i, parseInitialMs(tc), incrementMs(tc), tc) };
}
