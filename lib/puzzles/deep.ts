import { Chess } from 'chess.js';
import { moverWinPct } from '@/lib/analysis/classify';
import { IMPRECISE } from '@/lib/analysis/notes';
import { db } from '@/lib/db';
import { dueFirst, loadTimetable } from '@/lib/puzzles/again';
import type { Line } from '@/lib/puzzles/candidates';
import { CRITICAL_GAP, criticalMoments } from '@/lib/puzzles/critical';
import { lineMoves, tryMove, winCost } from '@/lib/puzzles/line';
import { topMoves } from '@/lib/puzzles/refute';
import { heldBack } from '@/lib/review/self';
import { countsInStats } from '@/lib/stats';
import type { AttemptRow, GameRow, MoveRow } from '@/lib/types';

// Scored deep exercises (Yusupov, Aagaard): from your critical moments and missed wins, you write the whole solution,
// a main line and side lines for the opponent's best defences, and earn points for each key line the engine agrees with.

export const MIN_PLIES = 3; // the stored best line: your move, a reply and your answer at least
export const LONG_PLIES = 4; // preferred
export const DEFENCES = 3; // the opponent's top replies to your first move that earn points when answered
export const MAX_SIDES = 3;
export const MAX_SEARCHES = 12; // engine searches per exercise, on the one shared engine
export const FIRST_POINTS = 3;
export const MOVE_POINTS = 2;
export const RECENT_MS = 30 * 864e5;
export const LOG_SIZE = 10;

export type DeepExercise = { id: string; gameId: string; ply: number; fen: string; userColor: 'white' | 'black';
  bestLine: string[] /* SAN, from the analysis */; played: string /* SAN in the game */; cost?: number /* win % it lost */; win?: number /* yours after it */; found: boolean; date: number; maxPoints: number; gap: number /* win %: the best move over the second */ };

type Uci = string;
const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion ?? '');
const after = (fen: string, uci: Uci) => { const c = new Chess(fen); tryMove(c, uci); return c; };

/** What an exercise is worth: the first move, an answer to each of the opponent's top replies, and the main line's third
 *  move when the stored line reaches it. 0 when the best move leaves the opponent one legal reply or none. */
export function worth(fen: string, bestUci: Uci, plies: number): number {
  const c = new Chess(fen);
  const replies = !tryMove(c, bestUci) || c.isGameOver() ? 0 : c.moves().length;
  if (replies < 2) return 0;
  return FIRST_POINTS + MOVE_POINTS * Math.min(DEFENCES, replies) + (plies >= 5 ? MOVE_POINTS : 0);
}

/** Your critical moments (GameRow.critical) and missed wins (a missed win, or a blunder where one move was clearly best) whose
 *  best line runs MIN_PLIES or more and gives the opponent a choice. Long lines first, then the ones you missed, newest. */
export function deepExercises(games: GameRow[], moves: MoveRow[], skip: Set<string> = new Set()): DeepExercise[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  const crit = new Set(games.flatMap((g) => (g.critical ?? []).map((c) => c.id)));
  // games analysed before critical moments were saved with them
  const unsaved = games.filter((g) => g.critical === undefined);
  if (unsaved.length) for (const c of criticalMoments(unsaved, moves)) crit.add(c.id);
  const out: DeepExercise[] = [];
  for (const m of moves) {
    const g = byId.get(m.gameId);
    const id = `${m.gameId}:${m.ply}`;
    if (!g || skip.has(id) || m.fen.split(' ')[1] !== g.userColor[0] || !m.bestUci || !m.bestLine || m.bestLine.length < MIN_PLIES) continue;
    const missedWin = m.cls === 'missedWin' || (m.cls === 'blunder' && (m.gap ?? 0) >= CRITICAL_GAP);
    if (!crit.has(id) && !missedWin) continue;
    const maxPoints = worth(m.fen, m.bestUci, m.bestLine.length);
    if (!maxPoints) continue;
    const found = m.uci === m.bestUci; // the best move costs nothing, whatever noise its two evals carry
    out.push({ id, gameId: g.id, ply: m.ply, fen: m.fen, userColor: g.userColor, bestLine: m.bestLine, played: m.san, cost: found ? 0 : winCost(m), win: m.winAfter,
      found, date: g.date, maxPoints, gap: m.gap ?? 0 });
  }
  const long = (x: DeepExercise) => Number(x.bestLine.length >= LONG_PLIES);
  return out.sort((a, b) => long(b) - long(a) || Number(a.found) - Number(b.found) || b.date - a.date || b.gap - a.gap);
}

/** Exercises to solve now (not done in the last 30 days) and the deep attempts so far. Held-back games and speeds left
 *  out of stats are skipped. */
export async function loadDeep(now = Date.now()): Promise<{ list: DeepExercise[]; attempts: AttemptRow[] }> {
  const [held, counts] = await Promise.all([heldBack(), countsInStats()]);
  // shortcut: only the newest 200 analysed games are read, like positional exercises; page through if a library outgrows it
  const games = (await db.games.where('analysis').equals('done').reverse().sortBy('date'))
    .filter((g) => !held.has(g.id) && counts(g)).slice(0, 200);
  const [moves, { rest, due, attempts }] = await Promise.all([
    db.moves.where('gameId').anyOf(games.map((g) => g.id)).toArray(),
    loadTimetable('deep', now),
  ]);
  return { list: dueFirst(deepExercises(games, moves, rest), due), attempts };
}

// ---- writing the solution

export type ParseError = { error: 'empty' | 'illegal' | 'start' | 'noMain'; token?: string };
export type Parsed = { ucis: Uci[] } | ParseError;

function play(c: Chess, tokens: string[]): Parsed {
  const ucis: Uci[] = [];
  for (const token of tokens) {
    const m = tryMove(c, token);
    if (!m) return { error: 'illegal', token };
    ucis.push(uciOf(m));
  }
  return ucis.length ? { ucis } : { error: 'empty' };
}

/** Your main line from the exercise position; move numbers are optional. */
export const parseMain = (fen: string, text: string): Parsed => play(new Chess(fen), lineMoves(text));

/** A side line: the opponent's first reply to your first move and your answer, "1... Kh8 2. Qh5" (Black's first move is
 *  "1...", so its reply is "2."). Moves count from 1 at the exercise. A number that points at any other move is an error. */
export function parseSide(fen: string, main: Uci[], text: string): Parsed {
  if (!main.length) return { error: 'noMain' };
  const num = /^\s*(\d+)\s*(\.\s*(?:\.\.+|…)|…|\.)?/.exec(text);
  let ply = 0;
  if (num) {
    const black = !!num[2] && num[2] !== '.'; // "1...", "1. ...", "1…"
    ply = 2 * (Number(num[1]) - 1) + Number(black) - Number(fen.split(' ')[1] === 'b');
    // "1. Kh8" for "1... Kh8": a side line can only start with the opponent's move
    if (ply !== 1 && ply !== 0) return { error: 'start' };
  }
  const tokens = lineMoves(text);
  // the line may repeat your first move: "1. Rxf7 Kh8 2. Qh5" (not when its number says it starts with their reply:
  // "1... Rxd8" after your 1. Rxd8 is their recapture, written the same)
  const repeat = ply === 0 && tokens.length > 1 && uciOf(tryMove(new Chess(fen), tokens[0]) ?? { from: '', to: '' }) === main[0];
  const c = new Chess(fen);
  tryMove(c, main[0]);
  return play(c, repeat ? tokens.slice(1) : tokens);
}

/** UCI or SAN moves from `fen` as numbered SAN counting from move 1 (or, with `game`, from the FEN's own move number),
 *  printed from move `from` on: "1. Rxf7 Kxf7 2. Qh5+", or with from = 1 "1... Kh8 2. Qh5". Stops at an illegal move. */
export function numbered(fen: string, moves: string[], from = 0, game = false): string {
  const c = new Chess(fen);
  const offset = Number(c.turn() === 'b');
  const first = game ? c.moveNumber() : 1;
  const out: string[] = [];
  for (let i = 0; i < moves.length; i++) {
    const m = tryMove(c, moves[i]);
    if (!m) break;
    if (i < from) continue;
    const p = i + offset;
    const n = Math.floor(p / 2) + first;
    out.push(p % 2 === 0 ? `${n}. ${m.san}` : i === from ? `${n}... ${m.san}` : m.san);
  }
  return out.join(' ');
}

// ---- grading

export type Stop = { ply: number /* in that line, from the exercise */; why: 'move' | 'defence' | 'first' | 'dup' | 'short'; better?: Uci;
  cost?: number /* win % the move lost against `better`, when known */ };
export type LineGrade = { points: number; stop?: Stop };
export type DeepResult = { points: number; main: LineGrade; sides: LineGrade[];
  first: Uci /* the first move the tree follows: yours when it was good, else the engine's */;
  answers: { defence: Uci; answer?: Uci /* none when the game is over after the defence */ }[] };

type Top = (fen: string) => Promise<Line[] | undefined>;
export type Progress = (done: number, total: number) => void;

/** Whether `uci` keeps within IMPRECISE win % of the engine's best in `fen`. A move outside its top lines counts as
 *  not good enough (the top lines are MultiPV 4: at a moment where only one move held, the rest fall far short). */
export function good(fen: string, lines: Line[], uci: Uci): boolean {
  if (after(fen, uci).isCheckmate()) return true;
  const mover = fen.split(' ')[1] as 'w' | 'b';
  const l = lines.find((x) => x.uci === uci);
  return !!l && moverWinPct(lines[0].score, mover) - moverWinPct(l.score, mover) < IMPRECISE;
}

/** Win % `uci` loses against the best of `lines` in `fen`; undefined when it isn't among them. */
function lost(fen: string, lines: Line[], uci: Uci): number | undefined {
  const mover = fen.split(' ')[1] as 'w' | 'b';
  const l = lines.find((x) => x.uci === uci);
  return l && Math.max(0, moverWinPct(lines[0].score, mover) - moverWinPct(l.score, mover));
}

class EngineFailed extends Error {}

/** Grades your lines against an engine tree: the top moves at the start, the opponent's top replies to your first move,
 *  the engine's answer to each, and two more searches down your main line. At most MAX_SEARCHES searches, one after the
 *  other on the shared engine (topMoves queues them). Undefined when the engine fails: the exercise doesn't count. */
export async function gradeDeep(ex: Pick<DeepExercise, 'fen' | 'bestLine' | 'maxPoints'>, main: Uci[], sides: Uci[][],
  top: Top = topMoves, onProgress: Progress = () => {}): Promise<DeepResult | undefined> {
  const memo = new Map<string, Line[]>();
  let done = 0;
  // how far your main line is the one the page prints as the engine's own: those moves are never marked down
  const c = new Chess(ex.fen);
  let own = 0;
  for (const s of ex.bestLine) { const m = tryMove(c, s); if (!m || m.from + m.to + (m.promotion ?? '') !== main[own]) break; own++; }
  let total = 2 + DEFENCES + (ex.bestLine.length >= 5 && main.length >= 5 ? Math.min(2, 5 - own) : 0);
  const search = async (fen: string): Promise<Line[]> => {
    const hit = memo.get(fen);
    if (hit) return hit;
    if (done >= MAX_SEARCHES) throw new EngineFailed();
    onProgress(++done, Math.min(MAX_SEARCHES, Math.max(total, done)));
    const lines = await top(fen);
    if (!lines?.length) throw new EngineFailed();
    memo.set(fen, lines);
    return lines;
  };
  // what a move cost: from the top lines, else one more search after it (none if that fails)
  const costOf = async (fen: string, uci: Uci): Promise<number | undefined> => {
    const top = memo.get(fen)!;
    const known = lost(fen, top, uci);
    const p = after(fen, uci);
    if (known !== undefined || p.isGameOver()) return known;
    total++;
    try {
      const reply = await search(p.fen());
      const mover = fen.split(' ')[1] as 'w' | 'b';
      return Math.max(0, moverWinPct(top[0].score, mover) - moverWinPct(reply[0].score, mover));
    } catch (e) {
      if (e instanceof EngineFailed) return undefined;
      throw e;
    }
  };
  // The search names only its top moves. When even the last of them is good, a move it leaves out may be as good, so that one is looked at (292).
  const fine = async (fen: string, uci: Uci): Promise<boolean> => {
    const lines = memo.get(fen)!;
    if (good(fen, lines, uci)) return true;
    if (lines.some((l) => l.uci === uci) || !good(fen, lines, lines[lines.length - 1].uci)) return false;
    const cost = await costOf(fen, uci);
    return cost !== undefined && cost < IMPRECISE;
  };
  try {
    const root = await search(ex.fen);
    const firstOk = main.length > 0 && await fine(ex.fen, main[0]);
    const first = firstOk ? main[0] : root[0].uci;
    const p1 = after(ex.fen, first);
    // the reply in the line the page prints as the engine's own is one of the best defences, whatever this search prefers (291)
    const [move1, reply1] = ex.bestLine, best = after(ex.fen, first), printed = tryMove(new Chess(ex.fen), move1);
    const own1 = printed && reply1 && printed.from + printed.to + (printed.promotion ?? '') === first ? tryMove(best, reply1) : undefined;
    const reply = own1 && own1.from + own1.to + (own1.promotion ?? '');
    const defs = p1.isGameOver() ? [] : [...new Set([...(reply ? [reply] : []), ...(await search(p1.fen())).map((l) => l.uci)])].slice(0, DEFENCES);
    total += defs.length - DEFENCES;
    const answers: DeepResult['answers'] = [];
    for (const d of defs) {
      const p = after(p1.fen(), d);
      answers.push({ defence: d, answer: p.isGameOver() ? undefined : (await search(p.fen()))[0].uci });
    }
    const seen = new Set<Uci>(); // defences already written in an earlier line
    const answered = async (d: Uci, ans: Uci | undefined, at: number, sure = false): Promise<LineGrade> => {
      if (!sure && !defs.includes(d)) return { points: 0, stop: { ply: at, why: 'defence' } };
      if (seen.has(d)) return { points: 0, stop: { ply: at, why: 'dup' } };
      if (!ans) return { points: 0, stop: { ply: at, why: 'short' } };
      seen.add(d);
      if (sure) return { points: MOVE_POINTS };
      const fen = after(p1.fen(), d).fen();
      const lines = memo.get(fen);
      if (!lines) return { points: 0 }; // not reached: a legal answer means the game went on and was searched
      return await fine(fen, ans) ? { points: MOVE_POINTS } : { points: 0, stop: { ply: at + 1, why: 'move', better: lines[0].uci, cost: lost(fen, lines, ans) } };
    };

    let mainGrade: LineGrade;
    if (!firstOk) mainGrade = { points: 0, stop: { ply: 0, why: 'move', better: root[0].uci, cost: main.length ? await costOf(ex.fen, main[0]) : undefined } };
    else if (main.length < 2) mainGrade = { points: FIRST_POINTS };
    else {
      const g = await answered(main[1], main[2], 1, own >= 3);
      mainGrade = { points: FIRST_POINTS + g.points, stop: g.stop?.why === 'short' ? undefined : g.stop };
      // the main line's third move: is the opponent's second move one of its top replies, and is your answer good?
      if (g.points && ex.bestLine.length >= 5 && main.length >= 4) {
        const p3 = after(after(p1.fen(), main[1]).fen(), main[2]);
        if (!p3.isGameOver()) {
          const replies = own >= 4 ? [main[3]] : (await search(p3.fen())).slice(0, DEFENCES).map((l) => l.uci);
          if (!replies.includes(main[3])) mainGrade.stop = { ply: 3, why: 'defence' };
          else if (own >= 5) mainGrade.points += MOVE_POINTS;
          else if (main[4]) {
            const p4 = after(p3.fen(), main[3]).fen();
            const lines = await search(p4);
            if (await fine(p4, main[4])) mainGrade.points += MOVE_POINTS;
            else mainGrade.stop = { ply: 4, why: 'move', better: lines[0].uci, cost: lost(p4, lines, main[4]) };
          }
        }
      }
    }
    const sideGrades: LineGrade[] = []; // one after the other: each may need the engine
    for (const s of sides) sideGrades.push(firstOk ? await answered(s[0], s[1], 1) : { points: 0, stop: { ply: 0, why: 'first' } });
    const points = Math.min(ex.maxPoints, mainGrade.points + sideGrades.reduce((n, s) => n + s.points, 0));
    return { points, main: mainGrade, sides: sideGrades, first, answers };
  } catch (e) {
    if (e instanceof EngineFailed) return undefined;
    throw e;
  }
}

// ---- the score log

export type DeepStats = { n: number; pct: number /* points over the maximum, 0..1 */ };

/** Your share of the points in the last 30 days against before, and the last LOG_SIZE exercises, newest first. */
export function deepProgress(attempts: AttemptRow[], now = Date.now()): { recent: DeepStats; before: DeepStats; log: AttemptRow[] } {
  const mine = attempts.filter((a) => a.mode === 'deep' && a.maxPoints);
  const stats = (xs: AttemptRow[]): DeepStats => {
    const max = xs.reduce((s, a) => s + (a.maxPoints ?? 0), 0);
    return { n: xs.length, pct: max ? xs.reduce((s, a) => s + (a.points ?? 0), 0) / max : 0 };
  };
  return {
    recent: stats(mine.filter((a) => now - a.at < RECENT_MS)),
    before: stats(mine.filter((a) => now - a.at >= RECENT_MS)),
    log: [...mine].sort((a, b) => b.at - a.at).slice(0, LOG_SIZE),
  };
}
