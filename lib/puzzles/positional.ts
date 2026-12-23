import { Chess } from 'chess.js';
import { POSITIONAL, type Tag } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { dueFirst, loadTimetable } from '@/lib/puzzles/again';
import type { Line } from '@/lib/puzzles/candidates';
import { moverWinPct } from '@/lib/analysis/classify';
import { IMPRECISE } from '@/lib/analysis/notes';
import { winCost } from '@/lib/puzzles/line';
import { gradeLines, topMoves } from '@/lib/puzzles/refute';
import { heldBack } from '@/lib/review/self';
import { countsInStats } from '@/lib/stats';
import type { AttemptRow, GameRow, MistakeRow, MoveRow, Score } from '@/lib/types';

// Positional exercises: positions before your own moves where the engine's best move is quiet (no capture, check or
// promotion, and no capture in its first two plies), you lost real eval and the game was still open, and first the
// errors that missed a positional tag (tags.ts POSITIONAL), unless their best move is a check, a capture or a promotion (the
// page promises there is no tactic): an attempt on one of those trains
// that tag alone. Any move is graded by the win chance it loses against the engine's best.

export const DROP_MIN = 8; // win % lost with your move: inaccuracies and mistakes
export const DROP_MAX = 30; // a blunder (30+) is a tactic for one side or the other
export const WIN_MIN = 25;
export const WIN_MAX = 80; // your win % before the move: outside it the position is decided
export const PLY_MIN = 16; // earlier is opening book
export const WEEK_MS = 7 * 864e5;

export type PositionalCandidate = { id: string; gameId: string; ply: number; fen: string; userColor: 'white' | 'black';
  played: string /* SAN in the game */; playedScore?: Score /* White's view, after it */; cost?: number /* win % it lost */; bestSan: string; date: number;
  tag?: Tag /* the positional tag its error missed; absent: a quiet-best position, general practice */ };

const noisy = (san: string) => /[x+#=]/.test(san);

/** The position's best move is quiet when neither it nor the reply captures, and it gives no check and promotes nothing. */
export function quietBest(m: Pick<MoveRow, 'bestUci' | 'bestLine'>): boolean {
  const line = m.bestLine;
  return !!m.bestUci && !!line && line.length >= 2 && !noisy(line[0]) && !line[1].includes('x');
}

/** Your errors that missed a positional tag, then your quiet-best positions where you lost DROP_MIN–DROP_MAX win % from
 *  an open position (WIN_MIN–WIN_MAX) after the opening; time-scramble mistakes and `skip` ids are left out. Newest
 *  games first within each. */
export function positionalCandidates(games: GameRow[], moves: MoveRow[], mistakes: MistakeRow[] = [], skip: Set<string> = new Set()): PositionalCandidate[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  const rushed = new Set(mistakes.filter((x) => x.tags.includes('time_trouble')).map((x) => x.id));
  // rows tagged before TAGS_VERSION 3 may carry several: the first by priority, as the tagger now keeps
  const tagOf = new Map(mistakes.flatMap((x) => { const t = POSITIONAL.find((p) => x.tags.includes(p)); return t ? [[x.id, t] as const] : []; }));
  const out: PositionalCandidate[] = [];
  for (const m of moves) {
    const g = byId.get(m.gameId);
    const id = `${m.gameId}:${m.ply}`;
    if (!g || m.ply < PLY_MIN || m.fen.split(' ')[1] !== g.userColor[0] || skip.has(id) || rushed.has(id)) continue;
    const tag = tagOf.get(id);
    if (!tag) {
      if (m.winBefore === undefined || m.winAfter === undefined || m.winBefore < WIN_MIN || m.winBefore > WIN_MAX) continue;
      const drop = m.winBefore - m.winAfter;
      if (drop < DROP_MIN || drop >= DROP_MAX || m.uci === m.bestUci || !quietBest(m)) continue;
    } else if (!m.bestUci || m.uci === m.bestUci || noisy(m.bestLine?.[0] ?? '')) continue;
    out.push({ id, gameId: g.id, ply: m.ply, fen: m.fen, userColor: g.userColor, played: m.san, playedScore: m.score, cost: winCost(m),
      bestSan: m.bestLine?.[0] ?? m.bestUci!, date: g.date, ...(tag && { tag }) });
  }
  return out.sort((a, b) => Number(!a.tag) - Number(!b.tag) || b.date - a.date || a.gameId.localeCompare(b.gameId) || a.ply - b.ply);
}

/** Positions to play now (not answered in the last 30 days) and the positional attempts so far. Held-back games and
 *  speeds left out of stats are skipped. */
export async function loadPositional(now = Date.now()): Promise<{ list: PositionalCandidate[]; attempts: AttemptRow[] }> {
  const [held, counts] = await Promise.all([heldBack(), countsInStats()]);
  // shortcut: only the newest 200 analysed games are read, like the judge; page through if a library outgrows it
  const games = (await db.games.where('analysis').equals('done').reverse().sortBy('date'))
    .filter((g) => !held.has(g.id) && counts(g)).slice(0, 200);
  const ids = games.map((g) => g.id);
  const [moves, mistakes, { rest, due, attempts }] = await Promise.all([
    db.moves.where('gameId').anyOf(ids).toArray(),
    db.mistakes.where('gameId').anyOf(ids).toArray(),
    loadTimetable('positional', now),
  ]);
  return { list: dueFirst(positionalCandidates(games, moves, mistakes, rest), due), attempts };
}

export type Grade = 'best' | 'excellent' | 'good' | 'inaccurate' | 'miss' | 'unknown' /* the engine couldn't say: not counted */;
export type Graded = { grade: Grade; credit: number; lossCp?: number; mine?: Score /* White's view */; top: Line[] };

/** Centipawns from the mover's view; a mate counts as a little under 100 pawns, sooner more. */
export function moverCp(s: Score, mover: 'w' | 'b'): number {
  const cp = s.mate !== undefined ? Math.sign(s.mate || 1) * (10_000 - 10 * Math.abs(s.mate)) : (s.cp ?? 0);
  return mover === 'w' ? cp : -cp;
}

/** Credit by win % lost against the best move: under IMPRECISE full (what every other page calls as good), twice that half,
 *  three times a quarter, more none. In win %, 45 centipawns at +4 are nothing and in a level game something. Both scores come from one search (gradePositional), so no offset between two searches eats into it. */
export function creditFor(lossWin: number, isBest: boolean): { grade: Grade; credit: number } {
  if (lossWin < IMPRECISE) return { grade: isBest ? 'best' : 'excellent', credit: 1 };
  if (lossWin < 2 * IMPRECISE) return { grade: 'good', credit: 0.5 };
  if (lossWin < 3 * IMPRECISE) return { grade: 'inaccurate', credit: 0.25 };
  return { grade: 'miss', credit: 0 };
}

type Top = (fen: string) => Promise<Line[] | undefined>;
type Regrade = (fen: string, moves: string[]) => Promise<Line[] | undefined>;

/** Grades `uci` in `fen`: the engine's top three moves (from `top`, searched while you think) and yours are searched
 *  again together in one deeper search (`regrade`) and yours is scored against its best line, so both scores come from
 *  one search at one depth. The result's `top` is that search's lines, best first. */
export async function gradePositional(fen: string, uci: string, top: Top = topMoves, regrade: Regrade = gradeLines): Promise<Graded> {
  const first = await top(fen);
  if (!first?.length) return { grade: 'unknown', credit: 0, top: [] };
  try { new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return { grade: 'unknown', credit: 0, top: first }; }
  const lines = await regrade(fen, [...new Set([...first.slice(0, 3).map((l) => l.uci), uci])]);
  const mine = lines?.find((l) => l.uci === uci)?.score;
  if (!lines || !mine) return { grade: 'unknown', credit: 0, top: first };
  const mover = fen.split(' ')[1] as 'w' | 'b';
  const lossCp = Math.max(0, moverCp(lines[0].score, mover) - moverCp(mine, mover));
  return { ...creditFor(Math.max(0, moverWinPct(lines[0].score, mover) - moverWinPct(mine, mover)), uci === lines[0].uci), lossCp, mine, top: lines };
}

export type PositionalStats = { n: number; creditPct: number };

/** Average credit of positional attempts in the last 7 days against those before. */
export function positionalProgress(attempts: AttemptRow[], now = Date.now()): { recent: PositionalStats; before: PositionalStats } {
  const stats = (xs: AttemptRow[]): PositionalStats =>
    ({ n: xs.length, creditPct: xs.length ? Math.round((100 * xs.reduce((s, a) => s + (a.credit ?? 0), 0)) / xs.length) : 0 });
  const mine = attempts.filter((a) => a.mode === 'positional');
  return { recent: stats(mine.filter((a) => now - a.at < WEEK_MS)), before: stats(mine.filter((a) => now - a.at >= WEEK_MS)) };
}
