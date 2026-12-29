import { Chess } from 'chess.js';
import { Engine, pickEngineFile, type Analysis, type Live } from '@/lib/engine/uci';
import type { Line } from './candidates';
import { moverWinPct } from '@/lib/analysis/classify';
import { IMPRECISE } from '@/lib/analysis/notes';

export type RefuteEngine = Pick<Engine, 'analyse' | 'terminate'>;

export const REFUTE_DEPTH = 10;
export const REFUTE_TIMEOUT_MS = 5000;
export const REFUTE_COLD_TIMEOUT_MS = 15_000; // first search also waits for the WASM to start

let shared: Engine | null = null;
const warm = new WeakSet<RefuteEngine>();

/** Terminate and drop the shared engine (call when leaving the puzzle page). */
export function disposeRefuteEngine() {
  shared?.terminate();
  shared = null;
}

const defaultFactory = (): Engine => {
  shared ??= new Engine(new Worker(pickEngineFile(crossOriginIsolated)));
  return shared;
};

/** Engine's best reply (UCI) to `uci` played in `fen`; undefined on any failure. */
export async function refute(fen: string, uci: string, factory: () => RefuteEngine = defaultFactory): Promise<string | undefined> {
  return (await refuteLine(fen, uci, factory))[0];
}

/** The same with the moves the engine expects after it (UCI, their reply first); empty on any failure. */
export async function refuteLine(fen: string, uci: string, factory: () => RefuteEngine = defaultFactory): Promise<string[]> {
  const r = await analyseAfter(fen, uci, factory);
  return !r?.bestUci ? [] : r.pv?.[0] === r.bestUci ? r.pv : [r.bestUci];
}

// The mover's win% after `uci`; undefined on any failure.
async function winAfter(fen: string, uci: string, factory: () => RefuteEngine): Promise<number | undefined> {
  const c = new Chess(fen);
  try { c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return undefined; }
  if (c.isCheckmate()) return 100; // terminal positions never reach the engine
  if (c.isGameOver()) return 50;
  const s = (await analyseAfter(fen, uci, factory))?.score;
  return s && (s.cp !== undefined || s.mate !== undefined) ? moverWinPct(s, new Chess(fen).turn()) : undefined;
}

/** Win % an opening move may give up at this depth and still be sound: the King's Gambit and the Alekhine cost just under
 *  it, a pawn for nothing costs more. */
export const SOUND = 6;

const PLAIN = 15; // win % lost: no deeper look will save the move

const WINNING = 66; // win %: +1.8, where the app's own "+− Winning" begins (lib/puzzles/judge.ts LINES)

/** Whether `played` loses under `within` win% against `best`; undefined when the engine cannot say. Two quick searches,
 *  coloured by what the engine looked at before, may put an equal move just over the limit, or a poor one under it: so
 *  unless the move is plainly lost, both are weighed again in one deeper search. 'stronger': it gives up more than that, and
 *  still wins, with a stronger move there. It may give material away, so never call it good. */
export async function weigh(fen: string, played: string, best: string, factory: () => RefuteEngine = defaultFactory, within = IMPRECISE,
  together: (fen: string, moves: string[]) => Promise<Line[] | undefined> = gradeLines): Promise<boolean | 'stronger' | undefined> {
  const b = await winAfter(fen, best, factory);
  const p = b === undefined ? undefined : await winAfter(fen, played, factory);
  if (b === undefined || p === undefined) return undefined;
  if (b - p >= PLAIN) return false;
  const lines = await together(fen, [best, played]), mover = new Chess(fen).turn();
  const [x, y] = [best, played].map((u) => lines?.find((l) => l.uci === u)?.score);
  if (!x || !y) return undefined;
  const kept = moverWinPct(y, mover), lost = moverWinPct(x, mover) - kept;
  return lost < within || (lost < PLAIN && kept > WINNING && 'stronger');
}

/** The same as a yes or no. */
export async function alsoGood(...a: Parameters<typeof weigh>): Promise<boolean | undefined> {
  const r = await weigh(...a);
  return r === 'stronger' ? false : r;
}

/** A puzzle board's `alternative` for a mistake of yours. The move you played then is never "good, but": it is what the
 *  puzzle is there to train away. */
export const weighOwn = (m: { fen: string; playedUci: string }, by = weigh) => async (uci: string, fen: string, best: string): Promise<boolean | 'stronger' | undefined> => {
  const r = await by(fen, uci, best);
  return r === 'stronger' && uci === m.playedUci && fen.split(' ', 2).join() === m.fen.split(' ', 2).join() ? false : r;
};

/** Whether `played` is sound against the engine's best move of `fen`, or against `file` (the player's own move there, which
 *  may be poor itself) when the engine names none. */
export async function soundMove(fen: string, played: string, file: string, factory: () => RefuteEngine = defaultFactory, together = gradeLines): Promise<boolean | undefined> {
  const best = (await analyseFen(fen, REFUTE_DEPTH, factory))?.bestUci;
  return alsoGood(fen, played, best || file, factory, SOUND, together);
}

async function analyseAfter(fen: string, uci: string, factory: () => RefuteEngine): Promise<Analysis | undefined> {
  const c = new Chess(fen);
  try { c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return undefined; }
  return analyseFen(c.fen(), REFUTE_DEPTH, factory);
}

/** The shared engine's search of `fen`; undefined on any failure (a timeout or a dead worker drops the engine). */
export async function analyseFen(fen: string, depth = REFUTE_DEPTH, factory: () => RefuteEngine = defaultFactory): Promise<Analysis | undefined> {
  let engine: RefuteEngine | undefined;
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    await busy; // a candidate search runs to its end first: a new search would cut it off
    engine = factory();
    const ms = warm.has(engine) ? REFUTE_TIMEOUT_MS : REFUTE_COLD_TIMEOUT_MS;
    const timeout = new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); });
    const r = await Promise.race([engine.analyse(fen, depth), timeout]);
    warm.add(engine);
    return r;
  } catch (e) {
    // "superseded" means another call took over the shared engine; it is healthy
    if (engine && !(e instanceof Error && e.message === 'superseded')) {
      engine.terminate(); // a stalled or dead worker must not be reused
      if (engine === shared) shared = null;
    }
    return undefined;
  } finally {
    clearTimeout(t);
  }
}

export const CANDIDATE_DEPTH = 14;
export const CANDIDATE_LINES = 4;
// Grading: the top moves and yours in one search (searchmoves), so their scores share a depth and a search. Measured
// (2026-12-01, one desktop core, lite NNUE, four moves): depth 16 takes 1–3 s, depth 18 3–6 s, so 16 it is.
export const GRADE_DEPTH = 16;
const CANDIDATE_TIMEOUT_MS = 30_000; // four lines at depth 16 on a slow phone, after a cold start
let busy: Promise<unknown> = Promise.resolve();
// shortcut: kept in memory only (db.evals holds one line per position), so a reload searches again
const tops = new Map<string, Promise<Line[] | undefined>>();
type TopEngine = Pick<Engine, 'watch' | 'setOption' | 'terminate'>;

// One MultiPV search on the shared engine, after any earlier one (starting it would cut that one off).
function multiPv(fen: string, n: number, limit: { depth: number; searchmoves?: string[] }, factory: () => TopEngine): Promise<Line[] | undefined> {
  const prev = busy;
  const p = (async () => {
    let engine: TopEngine | undefined;
    let t: ReturnType<typeof setTimeout> | undefined;
    try {
      await prev;
      engine = factory();
      engine.setOption('MultiPV', n);
      // a verdict on given moves must not depend on what was searched before: the same move was right one day and wrong the next
      if (limit.searchmoves) engine.setOption('Clear Hash', '');
      let last: Live | undefined;
      const timeout = new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), CANDIDATE_TIMEOUT_MS); });
      await Promise.race([engine.watch(fen, limit, (l) => { last = l; }), timeout]);
      engine.setOption('MultiPV', 1);
      const lines = last?.lines.flatMap((l) => (l.pv[0] ? [{ uci: l.pv[0], score: l.score, pv: l.pv }] : []));
      return lines?.length ? lines : undefined;
    } catch (e) {
      if (engine && !(e instanceof Error && e.message === 'superseded')) {
        engine.terminate();
        if (engine === shared) shared = null;
      } else engine?.setOption('MultiPV', 1);
      return undefined;
    } finally {
      clearTimeout(t);
    }
  })();
  busy = p;
  return p;
}

/** The engine's top moves in `fen` (MultiPV, best first, scores from White's side); undefined on any failure. Refutations
 *  wait for it on the shared engine instead of cutting it off. */
export function topMoves(fen: string, factory: () => TopEngine = defaultFactory): Promise<Line[] | undefined> {
  let p = tops.get(fen);
  if (p) return p;
  p = multiPv(fen, CANDIDATE_LINES, { depth: CANDIDATE_DEPTH }, factory);
  tops.set(fen, p);
  void p.then((r) => { if (!r) tops.delete(fen); }); // a failed search may be tried again
  return p;
}

/** Every legal move of `fen`, best first, from one quick search (a quarter of a second on a computer); undefined on any failure. */
export const everyMove = (fen: string, factory: () => TopEngine = defaultFactory): Promise<Line[] | undefined> =>
  multiPv(fen, new Chess(fen).moves().length, { depth: REFUTE_DEPTH }, factory);

/** `moves` (UCI) in `fen`, best first, from one search at GRADE_DEPTH; undefined on any failure. */
export const gradeLines = (fen: string, moves: string[], factory: () => TopEngine = defaultFactory): Promise<Line[] | undefined> =>
  multiPv(fen, moves.length, { depth: GRADE_DEPTH, searchmoves: moves }, factory);