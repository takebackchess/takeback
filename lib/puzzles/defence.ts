import { db } from '@/lib/db';
import { dueFirst, loadTimetable } from '@/lib/puzzles/again';
import { moverWinPct } from '@/lib/analysis/classify';
import { gradePositional, moverCp, PLY_MIN, WEEK_MS } from '@/lib/puzzles/positional';
import type { Line } from '@/lib/puzzles/candidates';
import { winCost } from '@/lib/puzzles/line';
import { heldBack } from '@/lib/review/self';
import { countsInStats } from '@/lib/stats';
import type { AttemptRow, GameRow, MistakeRow, MoveRow, Score } from '@/lib/types';

// Defence puzzles: positions before your own moves where you were clearly worse but not lost, and your game move made
// it worse. The drill is the most stubborn move: any move that keeps your win % close to the best defence counts.

export const WIN_MIN = 15; // your win % before the move: under it the game is lost
export const WIN_MAX = 40; // over it you are not clearly worse
export const DROP_MIN = 8; // win % your game move gave away
export const HELD_WIN = 5; // win % lost against the best defence: held
export const HELD_CP = 30; // or centipawns, while neither score is a mate
export const NEARLY_WIN = 10;

export type DefenceCandidate = { id: string; gameId: string; ply: number; fen: string; userColor: 'white' | 'black';
  played: string /* SAN in the game */; playedScore?: Score /* White's view, after it */; cost?: number /* win % it lost */; date: number };

/** Your worse-but-alive positions (WIN_MIN–WIN_MAX) after the opening where your move lost DROP_MIN+ win %;
 *  time-scramble mistakes and `skip` ids are left out. Newest games first. */
export function defenceCandidates(games: GameRow[], moves: MoveRow[], mistakes: MistakeRow[] = [], skip: Set<string> = new Set()): DefenceCandidate[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  const rushed = new Set(mistakes.filter((x) => x.tags.includes('time_trouble')).map((x) => x.id));
  const out: DefenceCandidate[] = [];
  for (const m of moves) {
    const g = byId.get(m.gameId);
    const id = `${m.gameId}:${m.ply}`;
    if (!g || m.ply < PLY_MIN || m.fen.split(' ')[1] !== g.userColor[0] || skip.has(id) || rushed.has(id)) continue;
    if (m.winBefore === undefined || m.winAfter === undefined || m.winBefore < WIN_MIN || m.winBefore > WIN_MAX) continue;
    if (m.winBefore - m.winAfter < DROP_MIN) continue;
    out.push({ id, gameId: g.id, ply: m.ply, fen: m.fen, userColor: g.userColor, played: m.san, playedScore: m.score, cost: winCost(m), date: g.date });
  }
  return out.sort((a, b) => b.date - a.date || a.gameId.localeCompare(b.gameId) || a.ply - b.ply);
}

/** Positions to play now (not answered in the last 30 days) and the defence attempts so far. Held-back games and
 *  speeds left out of stats are skipped. */
export async function loadDefence(now = Date.now()): Promise<{ list: DefenceCandidate[]; attempts: AttemptRow[] }> {
  const [held, counts] = await Promise.all([heldBack(), countsInStats()]);
  // shortcut: only the newest 200 analysed games are read, like the judge; page through if a library outgrows it
  const games = (await db.games.where('analysis').equals('done').reverse().sortBy('date'))
    .filter((g) => !held.has(g.id) && counts(g)).slice(0, 200);
  const ids = games.map((g) => g.id);
  const [moves, mistakes, { rest, due, attempts }] = await Promise.all([
    db.moves.where('gameId').anyOf(ids).toArray(),
    db.mistakes.where('gameId').anyOf(ids).toArray(),
    loadTimetable('defence', now),
  ]);
  return { list: dueFirst(defenceCandidates(games, moves, mistakes, rest), due), attempts };
}

export type Band = 'held' | 'nearly' | 'collapsed';
export type DefenceGrade = Band | 'unknown' /* the engine couldn't say: not counted */;
export type DefenceGraded = { grade: DefenceGrade; credit: number; lossCp?: number; lossWin?: number; mine?: Score /* White's view */; top: Line[] };

const CREDIT: Record<Band, number> = { held: 1, nearly: 0.5, collapsed: 0 };

/** How a move scoring `mine` compares with the best defence scoring `best` (both White's view), for `mover`.
 *  shortcut: when the best defence is a mate against you every move reads as held (win % is 0 either way); grade
 *  by mate distance if such positions start showing up. */
export function band(best: Score, mine: Score, mover: 'w' | 'b'): { band: Band; lossWin: number; lossCp: number } {
  const lossWin = Math.max(0, moverWinPct(best, mover) - moverWinPct(mine, mover));
  const lossCp = Math.max(0, moverCp(best, mover) - moverCp(mine, mover));
  const decided = best.mate !== undefined || mine.mate !== undefined;
  const b: Band = lossWin <= HELD_WIN || (!decided && lossCp <= HELD_CP) ? 'held' : lossWin <= NEARLY_WIN ? 'nearly' : 'collapsed';
  return { band: b, lossWin, lossCp };
}

/** Grades `uci` in `fen` by the band against the engine's best defence; the searches are positional.ts's. `gameCost`: the
 *  move is the one the game went wrong with, and the game's analysis says it lost this much win %. That is the longer
 *  look, and why the position is asked: the quick one here never calls the move held (354). When the quick one even puts it
 *  first, the two disagree and nothing is counted. */
export async function gradeDefence(fen: string, uci: string, top?: Parameters<typeof gradePositional>[2],
  search?: Parameters<typeof gradePositional>[3], gameCost?: number): Promise<DefenceGraded> {
  const g = await gradePositional(fen, uci, top, search);
  if (g.grade === 'unknown' || !g.mine) return { grade: 'unknown', credit: 0, top: g.top };
  const r = band(g.top[0].score, g.mine, fen.split(' ')[1] as 'w' | 'b');
  if (gameCost !== undefined) {
    if (g.top[0].uci === uci) return { grade: 'unknown', credit: 0, top: g.top };
    r.lossWin = Math.max(r.lossWin, gameCost);
    if (r.lossWin > NEARLY_WIN) r.band = 'collapsed'; else if (r.band === 'held') r.band = 'nearly';
  }
  return { grade: r.band, credit: CREDIT[r.band], lossCp: r.lossCp, lossWin: r.lossWin, mine: g.mine, top: g.top };
}

export type DefenceStats = { n: number; heldPct: number };

/** Share of defence attempts held in the last 7 days against before. */
export function defenceProgress(attempts: AttemptRow[], now = Date.now()): { recent: DefenceStats; before: DefenceStats } {
  const stats = (xs: AttemptRow[]): DefenceStats =>
    ({ n: xs.length, heldPct: xs.length ? Math.round((100 * xs.filter((a) => a.credit === 1).length) / xs.length) : 0 });
  const mine = attempts.filter((a) => a.mode === 'defence');
  return { recent: stats(mine.filter((a) => now - a.at < WEEK_MS)), before: stats(mine.filter((a) => now - a.at >= WEEK_MS)) };
}
