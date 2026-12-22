import { heldBack } from '@/lib/review/self';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import type { AttemptRow, GameRow, MoveRow } from '@/lib/types';
import { cpFromWin } from './playout';
import { formatScore } from '@/lib/analysis/score';

// Judge the position: say how you stand in one of your own positions, then compare with the engine.
// Buckets for your own side, by the engine's eval in pawns, with the usual signs: 0 +− winning (over +1.8),
// 1 ± clearly better (+0.8 to +1.8), 2 ⩲ slightly better (+0.3 to +0.8), 3 = equal (under 0.3 either way), and the
// same down to 6 −+ losing. Answers carry `signs` (AttemptRow); older ones, on five win % buckets, are left out.
export const BUCKETS = 7;
export const SIGNS = ['+−', '±', '⩲', '=', '⩱', '∓', '−+'] as const;
export const LINES = [1.8, 0.8, 0.3, -0.3, -0.8, -1.8] as const; // pawns: the line between bucket i and i + 1
export const WINDOW = 50; // answers the calibration score looks at
export const RECENT_MS = 30 * 864e5; // a position judged in the last 30 days is not asked again
const MIN_PLY = 12; // the first moves are book and always "equal": nothing to judge
const NOISE = 0.15; // pawns: this close to a bucket line, either side of it is exact (engine noise)

export type Grade = 'exact' | 'close' | 'off';
export type Position = { id: string; gameId: string; ply: number; fen: string; side: 'white' | 'black'; win: number; bestUci?: string; critical: boolean };
export type Calibration = { n: number; exact: number; within: number; higher: number; lower: number };

export type Bucket = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** Your eval in pawns from your win % (the inverse of lib/analysis/classify.ts winPct; a mate reads as about ±18.8). */
export const pawns = (win: number) => cpFromWin(win) / 100;
/** The bucket for your win %, by its eval in pawns: +0.3 and +0.8 start their buckets, +1.8 is still ±. */
export function bucket(win: number): Bucket {
  const e = pawns(win), a = Math.abs(e);
  const off = a > 1.8 ? 3 : a >= 0.8 ? 2 : a >= 0.3 ? 1 : 0;
  return (e > 0 ? 3 - off : 3 + off) as Bucket;
}

const signed = (x: number) => (x > 0 ? `+${x}` : x < 0 ? `−${-x}` : '0');
/** A bucket's eval range in pawns: "> +1.8", "+0.8…+1.8", ..., "< −1.8". */
export const rangeOf = (b: number) => (b === 0 ? `> ${signed(LINES[0])}` : b === BUCKETS - 1 ? `< ${signed(LINES[BUCKETS - 2])}` : `${signed(LINES[b])}…${signed(LINES[b - 1])}`);
/** Your eval as the answer screen shows it: +0.6, −2.4, or # for a mate (win % 100 or 0). */
export const evalText = (win: number) => (win >= 100 ? '#' : win <= 0 ? '−#' : formatScore({ cp: cpFromWin(win) }));

/** The engine's bucket for `win`, or the neighbouring one you chose when its eval is within NOISE of the line between them. */
export function truthFor(judged: number, win: number): Bucket {
  const b = bucket(win);
  const line = LINES[Math.min(judged, b)];
  return Math.abs(judged - b) === 1 && Math.abs(pawns(win) - line) <= NOISE ? (judged as Bucket) : b;
}

export function grade(judged: number, win: number): Grade {
  const d = Math.abs(judged - truthFor(judged, win));
  return d === 0 ? 'exact' : d === 1 ? 'close' : 'off';
}

/** Over the last WINDOW judge answers: % exact, % within one bucket, % rated higher / lower than the engine (smaller index = better). */
export function calibration(attempts: AttemptRow[]): Calibration {
  const last = attempts
    .filter((a) => a.mode === 'judge' && a.signs && a.judged !== undefined && a.truth !== undefined)
    .sort((a, b) => a.at - b.at)
    .slice(-WINDOW);
  const n = last.length;
  const pct = (f: (a: AttemptRow) => boolean) => (n ? Math.round((100 * last.filter(f).length) / n) : 0);
  return {
    n,
    exact: pct((a) => a.judged === a.truth),
    within: pct((a) => Math.abs(a.judged! - a.truth!) <= 1),
    higher: pct((a) => a.judged! < a.truth!),
    lower: pct((a) => a.judged! > a.truth!),
  };
}

export function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** One of your positions, after the book, with a known win %, not judged lately and not in check (the board test last). */
function judgeable(m: MoveRow, g: GameRow, recent: Set<string>): boolean {
  if (m.winBefore === undefined || m.ply < MIN_PLY || recent.has(`${m.gameId}:${m.ply}`)) return false;
  return m.fen.split(' ')[1] === g.userColor[0] && !new Chess(m.fen).inCheck();
}

/** How many positions pickPositions could draw, up to `cap`; it stops there, so a big library tests few boards. */
export function countPositions(games: GameRow[], moves: MoveRow[], recent: Set<string>, cap = 20): number {
  const byGame = new Map(games.map((g) => [g.id, g]));
  let n = 0;
  for (const m of moves) {
    const g = byGame.get(m.gameId);
    if (g && judgeable(m, g, recent) && ++n >= cap) break;
  }
  return n;
}

/** Up to `n` of the player's own positions with a known win %, about n/7 from each bucket (short buckets filled from the
 *  others) so always answering "equal" can't score well; in each bucket half critical moments where there are enough. */
export function pickPositions(games: GameRow[], moves: MoveRow[], recent: Set<string>, n = 20, rand = Math.random): Position[] {
  const byGame = new Map(games.map((g) => [g.id, g]));
  const crit = new Set(games.flatMap((g) => (g.critical ?? []).map((c) => c.id)));
  const all: Position[] = [];
  for (const m of moves) {
    const g = byGame.get(m.gameId);
    const id = `${m.gameId}:${m.ply}`;
    if (!g || !judgeable(m, g, recent)) continue;
    all.push({ id, gameId: m.gameId, ply: m.ply, fen: m.fen, side: g.userColor, win: m.winBefore!, bestUci: m.bestUci, critical: crit.has(id) });
  }
  const per = Math.ceil(n / BUCKETS);
  const groups = Array.from({ length: BUCKETS }, (_, b) => {
    const xs = all.filter((p) => bucket(p.win) === b);
    const critical = shuffle(xs.filter((p) => p.critical), rand);
    const head = critical.splice(0, Math.ceil(per / 2));
    return [...head, ...shuffle([...xs.filter((p) => !p.critical), ...critical], rand)];
  });
  // when n is smaller than the buckets, critical moments go first
  const head = shuffle(groups.flatMap((g) => g.splice(0, per)), rand).sort((a, b) => +b.critical - +a.critical);
  return shuffle([...head, ...shuffle(groups.flat(), rand)].slice(0, n), rand);
}

/** Positions to judge now, and the judge answers so far. */
export async function loadJudge(now = Date.now()): Promise<{ list: Position[]; attempts: AttemptRow[] }> {
  // shortcut: only the newest 200 analysed games are read, so a big library doesn't load every move; page through if it matters
  const held = await heldBack();
  const games = await db.games.where('analysis').equals('done').reverse().sortBy('date').then((g) => g.filter((x) => !held.has(x.id)).slice(0, 200));
  const [moves, attempts] = await Promise.all([
    db.moves.where('gameId').anyOf(games.map((g) => g.id)).toArray(),
    db.puzzleAttempts.filter((a) => a.mode === 'judge').toArray(),
  ]);
  const recent = new Set(attempts.filter((a) => now - a.at < RECENT_MS).map((a) => a.puzzleId));
  return { list: pickPositions(games, moves, recent), attempts };
}
