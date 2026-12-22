import { Chess } from 'chess.js';
import { moverWinPct } from '@/lib/analysis/classify';
import { db } from '@/lib/db';
import { dueFirst, loadTimetable } from '@/lib/puzzles/again';
import { validateFen, type Analysis } from '@/lib/engine/uci';
import { OPEN_MIN } from '@/lib/puzzles/critical';
import { tryMove, winCost } from '@/lib/puzzles/line';
import { alsoGood, analyseFen } from '@/lib/puzzles/refute';
import { heldBack } from '@/lib/review/self';
import { countsInStats } from '@/lib/stats';
import type { AttemptRow, GameRow, MoveRow } from '@/lib/types';

// Threat drill: right after the opponent's move in your own games, name what they would play if it were their move
// again. The engine finds it with a null-move search (the same position, the other side to move).

/** A threat is real when moving twice gains the opponent at least this much win % (from an equal position about 1.6
 *  pawns; a spare tempo alone is worth 3–4) and it wins something: mate, or a pawn or more of material along its line. */
export const THREAT_MIN = 15;
/** ...or, winning no material within the line, a swing this large: a spare tempo plus an even trade can reach
 *  THREAT_MIN on its own ("cxd4" as a threat), so the swing alone has to be twice that. */
export const SWING_MIN = 30;
const SETTLE = 4; // plies of the threat's line always counted (threat, defence, follow-up, reply); then on while it captures
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const THREAT_DEPTH = 12;
export const SESSION = 10;
export const WEEK_MS = 7 * 864e5;
const FAILS = 3; // engine failures in a row: give up rather than walk every position at a timeout each

/** The same position with the other side to move and no en-passant square, or undefined when the side to move is in
 *  check (passing would leave its king in check) or the FEN is not a legal position. */
export function nullMoveFen(fen: string): string | undefined {
  const f = fen.trim().split(/\s+/);
  if (f.length < 4) return undefined;
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  const out = f.join(' ');
  // validateFen also needs the side not to move (the one that passed) out of check
  return validateFen(out) ? out : undefined;
}

export type ThreatCandidate = { id: string; gameId: string; ply: number; fen: string /* you to move */; nullFen: string;
  lastMove: [string, string]; lastSan: string; userColor: 'white' | 'black'; winBefore: number;
  error: boolean /* you then played a mistake or blunder */; played: string /* UCI */; cost?: number /* win % it lost */; reply?: string /* their next move, UCI */; date: number };

/** Your positions right after the opponent's move, while the game was open (10–90 % for you), that can be passed.
 *  Those where your next move was a mistake or blunder come first (likely a missed threat), then newest. */
export function threatCandidates(games: GameRow[], moves: MoveRow[], skip: Set<string> = new Set()): ThreatCandidate[] {
  const byGame = new Map<string, MoveRow[]>();
  for (const m of moves) { const l = byGame.get(m.gameId); if (l) l.push(m); else byGame.set(m.gameId, [m]); }
  const out: ThreatCandidate[] = [];
  for (const g of games) {
    const list = byGame.get(g.id)?.sort((a, b) => a.ply - b.ply);
    for (let i = 1; i < (list?.length ?? 0); i++) {
      const m = list![i], prev = list![i - 1];
      const id = `${g.id}:${m.ply}`;
      if (m.fen.split(' ')[1] !== g.userColor[0] || prev.ply !== m.ply - 1 || skip.has(id)) continue;
      if (m.winBefore === undefined || m.winBefore < OPEN_MIN || m.winBefore > 100 - OPEN_MIN) continue;
      const nullFen = nullMoveFen(m.fen);
      if (!nullFen) continue;
      out.push({ id, gameId: g.id, ply: m.ply, fen: m.fen, nullFen, lastMove: [prev.uci.slice(0, 2), prev.uci.slice(2, 4)],
        lastSan: prev.san, userColor: g.userColor, winBefore: m.winBefore, error: m.cls === 'blunder' || m.cls === 'mistake',
        played: m.uci, cost: winCost(m), reply: list![i + 1]?.uci, date: g.date });
    }
  }
  return out.sort((a, b) => Number(b.error) - Number(a.error) || b.date - a.date || a.ply - b.ply);
}

export type Threat = ThreatCandidate & { uci: string; san: string; line: string[] /* SAN from nullFen, ≤ 5 */; gain: number;
  punished: boolean /* you erred here and they then played this very move */ };

/** Pawns the side to move in `fen` has gained once its line `pv` (UCI) settles: the first SETTLE plies, then on while
 *  the line captures or promotes, so an exchange is counted whole. */
// shortcut: a line that ends mid-exchange (the engine's PV cut short) counts the last capture as won; fine at depth 12
export function materialGain(fen: string, pv: string[]): number {
  const c = new Chess(fen);
  const side = c.turn();
  const balance = () => c.board().flat().reduce((s, p) => s + (p ? (p.color === side ? 1 : -1) * VALUE[p.type] : 0), 0);
  const start = balance();
  for (let i = 0; i < pv.length; i++) {
    const m = tryMove(c, pv[i]);
    if (!m) break;
    if (i >= SETTLE && !m.captured && !m.promotion) { c.undo(); break; }
  }
  return balance() - start;
}

/** The null-move search's best move as a threat: it gains the opponent at least THREAT_MIN over your eval and wins
 *  something (mate, or a pawn or more along its line), or it swings the eval by SWING_MIN or more. */
export function threatOf(c: ThreatCandidate, a: Analysis): Threat | undefined {
  if (!a.bestUci || (a.score.cp === undefined && a.score.mate === undefined)) return undefined;
  const side = c.nullFen.split(' ')[1] as 'w' | 'b';
  const gain = moverWinPct(a.score, side) - (100 - c.winBefore);
  if (gain < THREAT_MIN) return undefined;
  const pv = a.pv[0] === a.bestUci ? a.pv : [a.bestUci];
  const mates = a.score.mate !== undefined && a.score.mate > 0 === (side === 'w');
  if (!mates && gain < SWING_MIN && materialGain(c.nullFen, pv) < 1) return undefined;
  const chess = new Chess(c.nullFen);
  const line: string[] = [];
  for (const u of pv.slice(0, 5)) {
    try { line.push(chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; }
  }
  if (!line.length) return undefined;
  return { ...c, uci: a.bestUci, san: line[0], line, gain, punished: c.error && c.reply === a.bestUci };
}

export type Search = (fen: string) => Promise<Analysis | undefined>;

/** The null-move search, kept in the eval cache so a position is searched once. */
export const nullSearch: Search = async (fen) => {
  const cached = await db.evals.get(fen);
  if (cached && cached.depth >= THREAT_DEPTH) return { bestUci: cached.bestUci, score: cached.score, pv: cached.pv };
  const r = await analyseFen(fen, THREAT_DEPTH);
  if (!r || (r.score.cp === undefined && r.score.mate === undefined)) return undefined;
  await db.evals.put({ fen, depth: THREAT_DEPTH, bestUci: r.bestUci, score: r.score, pv: r.pv });
  return r;
};

/** The first candidate from `from` on with a real threat, searching lazily; `next` is where to go on from. Throws
 *  after FAILS engine failures in a row; stops quietly once `signal` aborts. */
export async function nextThreat(list: ThreatCandidate[], from: number, search: Search = nullSearch,
  signal?: AbortSignal, onChecked?: (n: number) => void): Promise<{ threat?: Threat; next: number }> {
  let fails = 0;
  for (let i = from; i < list.length; i++) {
    if (signal?.aborted) return { next: i };
    const a = await search(list[i].nullFen);
    fails = a ? 0 : fails + 1;
    if (fails >= FAILS) throw new Error('engine');
    onChecked?.(i + 1 - from);
    const t = a && threatOf(list[i], a);
    if (t) return { threat: t, next: i + 1 };
  }
  return { next: list.length };
}

// unknown: the engine couldn't judge another move (timeout, a dead worker); such a guess is shown but not counted
export type Grade = 'exact' | 'also' | 'missed' | 'unknown';

/** The engine's threat exactly, or another move that gains as much (within IMPRECISE win %, refute.ts alsoGood). */
export async function gradeThreat(t: Threat, uci: string | undefined, also = alsoGood): Promise<Grade> {
  if (!uci) return 'missed';
  if (uci === t.uci) return 'exact';
  const ok = await also(t.nullFen, uci, t.uci);
  return ok === undefined ? 'unknown' : ok ? 'also' : 'missed';
}

/** Positions to look through now (not found here in the last 30 days), and the threat attempts so far. Held-back
 *  games and speeds left out of stats are skipped. */
export async function loadThreat(now = Date.now()): Promise<{ list: ThreatCandidate[]; attempts: AttemptRow[] }> {
  const [held, counts] = await Promise.all([heldBack(), countsInStats()]);
  // shortcut: only the newest 200 analysed games are read, like the judge; page through if a library outgrows it
  const games = (await db.games.where('analysis').equals('done').reverse().sortBy('date'))
    .filter((g) => !held.has(g.id) && counts(g)).slice(0, 200);
  const [moves, { rest, due, attempts }] = await Promise.all([
    db.moves.where('gameId').anyOf(games.map((g) => g.id)).toArray(),
    loadTimetable('threat', now),
  ]);
  return { list: dueFirst(threatCandidates(games, moves, rest), due), attempts };
}

export type ThreatStats = { n: number; foundPct: number };

/** Threat attempts of the last 7 days against those before. */
export function threatProgress(attempts: AttemptRow[], now = Date.now()): { recent: ThreatStats; before: ThreatStats } {
  const stats = (xs: AttemptRow[]): ThreatStats => ({ n: xs.length, foundPct: xs.length ? Math.round((100 * xs.filter((a) => a.solved).length) / xs.length) : 0 });
  const mine = attempts.filter((a) => a.mode === 'threat');
  return { recent: stats(mine.filter((a) => now - a.at < WEEK_MS)), before: stats(mine.filter((a) => now - a.at >= WEEK_MS)) };
}
