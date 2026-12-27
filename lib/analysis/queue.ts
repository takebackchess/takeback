import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { parsePgn } from '@/lib/pgn/parse';
import { Engine, pickEngineFile, type Analysis } from '@/lib/engine/uci';
import { classify, gameAccuracy, moverWinPct } from '@/lib/analysis/classify';
import { gameInsights } from '@/lib/analysis/insights';
import { criticalMoments, gameCritical } from '@/lib/puzzles/critical';
import { positionalCandidates } from '@/lib/puzzles/positional';
import { REP_PLIES } from '@/lib/openings';
import { IMPRECISE, drop } from '@/lib/analysis/notes';
import { TAGGED, TAGS_VERSION, taggedFor } from '@/lib/analysis/tags';
import { gameClock } from '@/lib/clock';
import { gameStructure } from '@/lib/structures';
import { updateSnapshot, weekStart } from '@/lib/profile';
import { DEFAULT_DEPTH, getDepth, getLevel, type Speed } from '@/lib/settings';
import { gameSpeed } from '@/lib/stats';
import type { GameRow, LichessEval, MoveClass, MoveRow, Score } from '@/lib/types';

export { DEFAULT_DEPTH };
export const ANALYSE_TIMEOUT_MS = 60_000;
// The deep pass: positions that become verdicts or drills are searched again to depth 20 (the analysis depth when
// higher, at most 22), each for at most RECHECK_MS, so a slow device stops sooner and the row says how deep it got.
export const RECHECK_DEPTH = 20;
export const RECHECK_MAX = 22;
// Measured (2026-11-30, one desktop core, lite NNUE, MultiPV 2, after the depth-14 search): 3 s reaches depth 17–18
// typically and 18+ in 9 of 16 middlegame positions; 2 s reaches 18+ in 5 of 16, so 3 s it is.
export const RECHECK_MS = 3000;
export const recheckDepth = (depth: number) => Math.min(RECHECK_MAX, Math.max(RECHECK_DEPTH, depth));
// The deep pass's time per game of 40 moves or more, by speed (unknown: usually a hand-typed over-the-board game);
// a shorter game gets its share. Positions scored by Lichess or the PGN are never searched, so such games spend none.
export const RECHECK_BUDGET_MS: Record<Speed, number> = { bullet: 15_000, blitz: 30_000, rapid: 60_000, classical: 60_000, correspondence: 60_000 };
const UNKNOWN_BUDGET_MS = 60_000;
/** The deep pass's budget as a count of positions: each search stops at RECHECK_MS and rarely sooner (depth 20 is
 *  rarely reached in 3 s on one thread), so it never runs over and leaves little unused. At least one move's two. */
export function recheckPositions(game: Pick<GameRow, 'speed' | 'timeControl'>, plies: number): number {
  const s = gameSpeed(game);
  return Math.max(2, Math.floor(((s ? RECHECK_BUDGET_MS[s] : UNKNOWN_BUDGET_MS) * Math.min(1, plies / 80)) / RECHECK_MS));
}

type Analyser = Pick<Engine, 'analyse'>;
type QueueEngine = Pick<Engine, 'analyse' | 'newGame' | 'terminate'> & Partial<Pick<Engine, 'setOption'>>;

// Engine failures (never started, killed, worker error) say nothing about the game being analysed.
const ENGINE_LEVEL = /^(engine did not start|terminated|engine failed)/;
const NOT_CACHED = 'not in the eval cache';

const isEmpty = (s: Score) => s.cp === undefined && s.mate === undefined;
const lichessScore = (e?: LichessEval): Score | undefined =>
  e?.mate !== undefined ? { mate: e.mate } : e?.eval !== undefined ? { cp: e.eval } : undefined;

// Terminal positions never reach the engine (it answers mate 0 or nothing).
function terminalScore(c: Chess): Score | undefined {
  if (c.isCheckmate()) return { cp: c.turn() === 'b' ? 10000 : -10000 };
  if (c.isStalemate() || c.isDraw()) return { cp: 0 };
}

function pvToSan(fen: string, pv: string[]): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of pv.slice(0, 5)) {
    try {
      out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

// The result's `depth` is the depth it stands for: the one asked, or with `movetimeMs` the one the search reached.
async function evaluate(engine: Analyser, fen: string, depth: number, movetimeMs?: number): Promise<Analysis> {
  const cached = await db.evals.get(fen);
  // older one-line entries (no `second` field) are searched again so critical moments can be found
  if (cached && cached.depth >= depth && cached.second !== undefined) return { ...cached, second: cached.second ?? undefined };
  let r = await engine.analyse(fen, depth, movetimeMs);
  if (isEmpty(r.score)) r = await engine.analyse(fen, depth, movetimeMs); // one retry
  // empty after the retry = engine malfunction: the game errors even when PGN/Lichess supplied the score
  if (isEmpty(r.score)) throw new Error('engine returned no evaluation');
  const reached = movetimeMs && r.depth ? Math.min(depth, r.depth) : depth;
  // an older, deeper entry keeps its result; a one-line one only gains the second line
  if (cached && cached.depth > reached) {
    const mine = cached.second === undefined; // the second line (and its pair) comes from this search
    const second = mine ? r.second : cached.second ?? undefined;
    const bestAtSecond = mine ? r.bestAtSecond : cached.bestAtSecond;
    r = { bestUci: cached.bestUci, score: cached.score, pv: cached.pv, ...(second && { second }), ...(bestAtSecond && { bestAtSecond }) };
  }
  const d = Math.max(reached, cached?.depth ?? 0);
  await db.evals.put({ fen, depth: d, bestUci: r.bestUci, score: r.score, pv: r.pv, second: r.second ?? null, ...(r.bestAtSecond && { bestAtSecond: r.bestAtSecond }) });
  return { ...r, depth: d };
}

/** Moves whose verdict or drill the deep pass re-checks, the ones depth changes most first: inaccuracies (when this
 *  level tags them: `errors`) and critical moments, then mistakes smallest first, then positional exercises and
 *  repertoire moves that lose ground, and blunders and missed wins last, smallest first: a big drop rarely changes
 *  with depth. Indexes into `moves`. */
export function recheckMoves(game: GameRow, moves: MoveRow[], errors: ReadonlySet<MoveClass> = TAGGED): number[] {
  const at = new Map(moves.map((m, i) => [m.ply, i]));
  const mine = moves.flatMap((m, i) => (m.fen.split(' ')[1] === game.userColor[0] ? [i] : []));
  const bad = mine.filter((i) => errors.has(moves[i].cls!)).sort((a, b) => drop(moves[a]) - drop(moves[b]));
  const is = (...cls: MoveClass[]) => bad.filter((i) => cls.includes(moves[i].cls!));
  const critical = criticalMoments([game], moves).map((c) => at.get(c.ply)!);
  const positional = positionalCandidates([game], moves).map((c) => at.get(c.ply)!);
  const hole = mine.filter((i) => { const m = moves[i]; return m.ply <= REP_PLIES && m.uci !== m.bestUci && drop(m) >= IMPRECISE; });
  return [...new Set([...is('inaccuracy'), ...critical, ...is('mistake'), ...positional, ...hole, ...is('blunder', 'missedWin')])];
}

/**
 * `recheck`: after the pass at `depth`, search the positions of recheckMoves(…, `errors`) again (the deep pass), in
 * that order and both positions of a move or neither, up to recheckPositions. Positions scored by the PGN or Lichess
 * are skipped: their score, and so the verdict, can't change. `onProgress` reports the deep pass as its own phase.
 */
export async function analyseGame(
  game: GameRow,
  engine: Analyser,
  depth = DEFAULT_DEPTH,
  onProgress?: (done: number, total: number, phase?: 'deep') => void,
  { recheck = false, errors = TAGGED }: { recheck?: boolean; errors?: ReadonlySet<MoveClass> } = {},
): Promise<{ moves: MoveRow[]; lines: (Analysis | undefined)[] }> {
  const { plies } = parsePgn(game.pgn);
  const la = game.lichessAnalysis ?? [];
  const last = new Chess(plies[plies.length - 1].fen);
  last.move(plies[plies.length - 1].san);
  const fens = [...plies.map((p) => p.fen), last.fen()]; // P0..Pn
  const total = fens.length;

  const given: (Score | undefined)[] = []; // terminal, or from the PGN / Lichess: wins over our engine's score
  const terminal: boolean[] = [];
  const mated: boolean[] = [];
  const lines: (Analysis | undefined)[] = Array(total).fill(undefined); // one slot per position P0..Pn
  for (let i = 0; i < total; i++) {
    const c = new Chess(fens[i]);
    mated[i] = c.isCheckmate();
    const t = terminalScore(c);
    terminal[i] = !!t;
    // every non-terminal position is searched for its best move and line; the score keeps M1 priority
    if (!t) lines[i] = await evaluate(engine, fens[i], depth);
    given[i] = t ?? plies[i - 1]?.score ?? lichessScore(la[i - 1]);
    onProgress?.(i + 1, total);
  }

  let moves = buildMoves(game, plies, given, terminal, mated, lines, depth);
  if (recheck) {
    const deep = recheckDepth(depth);
    const cap = recheckPositions(game, plies.length);
    const chosen = new Set<number>();
    // searched at the analysis depth only: a position an earlier deep pass reached, even short of `deep`, is not searched again
    const shallow = (k: number) => (lines[k]!.depth ?? depth) <= depth && depth < deep;
    for (const i of recheckMoves(game, moves, errors)) {
      const need = [i, i + 1].filter((k) => lines[k] && !given[k] && shallow(k) && !chosen.has(k));
      if (chosen.size + need.length <= cap) need.forEach((k) => chosen.add(k));
    }
    const todo = [...chosen].sort((a, b) => a - b);
    for (const [j, k] of todo.entries()) {
      lines[k] = await evaluate(engine, fens[k], deep, RECHECK_MS);
      onProgress?.(j + 1, todo.length, 'deep');
    }
    // reclassified with the deeper evals: a move that is no longer an error stops being one
    if (todo.length) moves = buildMoves(game, plies, given, terminal, mated, lines, depth);
  }
  return { moves, lines };
}

function buildMoves(
  game: GameRow, plies: ReturnType<typeof parsePgn>['plies'], given: (Score | undefined)[], terminal: boolean[],
  mated: boolean[], lines: (Analysis | undefined)[], depth: number,
): MoveRow[] {
  const scores = given.map((s, i) => s ?? lines[i]!.score);
  // the depth a position's score stands for; none when it came from the PGN or Lichess
  const searched = (k: number) => (terminal[k] ? Infinity : given[k] ? undefined : (lines[k]!.depth ?? depth));
  const moves: MoveRow[] = [];
  for (let i = 1; i < scores.length; i++) {
    const p = plies[i - 1];
    const mover = p.fen.split(' ')[1] as 'w' | 'b';
    const winBefore = moverWinPct(scores[i - 1], mover);
    // cp ±10000 gives 99.999… for black; a delivered mate is exactly 100
    const winAfter = mated[i] ? 100 : moverWinPct(scores[i], mover);
    const r = lines[i - 1]; // undefined for a drawn position play continued from (50-move rule, dead position)
    const best = r?.bestUci ?? undefined;
    // both scores from the same search and depth, so the gap never mixes engines or depths
    const gap = r?.second && !isEmpty(r.score) ? moverWinPct(r.bestAtSecond ?? r.score, mover) - moverWinPct(r.second, mover) : undefined;
    // the verdict's depth: the shallower of its two positions
    const [a, b] = [searched(i - 1), searched(i)];
    const at = a !== undefined && b !== undefined && Math.min(a, b) < Infinity ? Math.min(a, b) : undefined;
    moves.push({
      gameId: game.id, ply: p.ply, fen: p.fen, san: p.san, uci: p.uci, clockMs: p.clockMs,
      score: scores[i], bestUci: best, bestLine: r ? pvToSan(p.fen, r.pv) : undefined, winBefore, winAfter,
      cls: classify(winBefore, winAfter, p.uci, best), ...(gap !== undefined && { gap }), ...(at !== undefined && { depth: at }),
    });
  }
  return moves;
}

/** `errors`: the move classes tagged as errors (taggedFor the level at analysis); the game row records which.
 *  `keepCarded` (the deep pass alone, after a re-tag): a mistake row that stops being one but has a review card stays,
 *  as retag.ts keeps it. */
export async function saveResults(game: GameRow, moves: MoveRow[], lines: (Analysis | undefined)[], errors: ReadonlySet<MoveClass> = TAGGED, keepCarded = false): Promise<void> {
  const accuracy = gameAccuracy(moves.map((m) => ({
    mover: m.fen.split(' ')[1] as 'w' | 'b', before: m.winBefore!, after: m.winAfter!,
  })));
  const { mistakes, opportunities } = gameInsights(game, moves, lines, errors);
  await db.transaction('rw', [db.games, db.moves, db.mistakes, db.opportunities, db.snapshots, db.cards], async () => {
    if (!(await db.games.get(game.id))) return; // gone (a restored backup without it): don't leave orphan rows
    const fresh = new Set(mistakes.map((m) => m.id));
    const old = keepCarded ? (await db.mistakes.where('gameId').equals(game.id).toArray()).filter((m) => !fresh.has(m.id)) : [];
    const carded = await db.cards.bulkGet(old.map((m) => m.id));
    await db.mistakes.where('gameId').equals(game.id).delete();
    await db.opportunities.where('gameId').equals(game.id).delete();
    await db.moves.bulkPut(moves);
    await db.mistakes.bulkPut([...mistakes, ...old.filter((_, i) => carded[i])]);
    await db.opportunities.bulkPut(opportunities);
    await db.games.update(game.id, { analysis: 'done', errorsFrom: errors.has('inaccuracy') ? 'inaccuracy' : 'mistake', recheck: undefined, tagsVersion: TAGS_VERSION, accuracy, critical: gameCritical(game, moves), clock: gameClock(game, moves), structure: gameStructure(game, moves) });
    await updateSnapshot(weekStart(game.date));
  });
}

export type QueueState = {
  status: 'idle' | 'running' | 'paused' | 'error';
  gameId?: string;
  done: number;
  total: number; // of positions in this phase
  phase?: 'deep'; // the deep pass (analyseGame's recheck); absent: the pass at the analysis depth
  pending: number; // games waiting for analysis; light checks are not counted
  light?: boolean; // the current game is a re-tagged one's deep pass alone (GameRow.recheck): shown quietly
  finished: number; // games done (or failed) since the queue last went idle
  msPerGame?: number; // average time a game has taken in this run: drives the time-left estimate
  error?: string;
};

export async function retryFailed(): Promise<number> {
  return db.games.where('analysis').equals('error').modify({ analysis: 'pending', error: undefined });
}

/** Claims a game's analysis for this tab, so two open tabs never analyse the same one: the way to give it back, or null
 *  while another tab has it. A closed tab's claim ends with it. Without the Web Locks API every claim succeeds. */
async function claim(id: string): Promise<(() => void) | null> {
  const locks = globalThis.navigator?.locks as LockManager | undefined; // absent outside a secure context
  if (!locks) return () => {};
  return new Promise((ok) => {
    locks.request(`blindspot-analysis:${id}`, { ifAvailable: true }, (lock) => (lock ? new Promise<void>((free) => ok(free)) : ok(null)))
      .catch(() => ok(() => {})); // locks refused: as without them
  });
}
/** How long to wait before looking again, when every game left is being analysed in another tab. */
export const ELSEWHERE_MS = 3000;

/** `tabs`: the channel that carries Pause and Resume to the app's other tabs. */
export function createQueue(engineFactory: () => QueueEngine, tabs?: Pick<BroadcastChannel, 'postMessage' | 'onmessage'>) {
  let state: QueueState = { status: 'idle', done: 0, total: 0, pending: 0, finished: 0 };
  const listeners = new Set<(s: QueueState) => void>();
  let running = false;
  let again = false; // start() was called while the loop ran: look for pending games once more before going idle
  let gate: { promise: Promise<void>; open: () => void } | null = null;
  let engine: QueueEngine | null = null;
  let first: string | null = null; // a game the player asked for: analysed next, ahead of the newest
  let spent = 0, timed = 0; // time and count of games analysed in this run
  let pausedMs = 0; // time spent waiting at the pause gate: not analysis time
  let flagged: string[] = []; // re-tagged games waiting for the deep pass alone, newest first
  let release: (() => void) | null = null; // gives back the claim on the current game
  const giveBack = () => { release?.(); release = null; };
  const uncached = new Set<string>(); // flagged games this device can't check light: not tried again this session
  const flaggedIds = async () => (await db.games.where('analysis').equals('done').filter((x) => !!x.recheck && !uncached.has(x.id)).sortBy('date'))
    .reverse().map((x) => x.id);

  // a throwing listener must not break the loop or fail a game
  const notify = (fn: (s: QueueState) => void) => {
    try { fn(state); } catch (e) { console.error(e); }
  };
  const set = (patch: Partial<QueueState>) => {
    state = { ...state, ...patch };
    listeners.forEach(notify);
  };
  // pause takes effect before the next engine call or game
  const wait = () => gate?.promise;
  // a stalled search must not hang the queue; the error path replaces the engine
  const gated: Analyser = {
    analyse: async (fen, depth, movetimeMs) => {
      const w0 = Date.now();
      await wait();
      pausedMs += Date.now() - w0;
      let t: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, rej) => {
        t = setTimeout(() => rej(new Error('engine timed out')), ANALYSE_TIMEOUT_MS);
      });
      try {
        return await Promise.race([engine!.analyse(fen, depth, movetimeMs), timeout]);
      } finally {
        clearTimeout(t);
      }
    },
  };

  /** How many games wait, for a queue that is paused before it has counted them: without it "paused" and Resume don't show. */
  const recount = async () => {
    const pending = gate ? await db.games.where('analysis').equals('pending').count() : 0;
    if (gate && running) set({ pending });
  };

  async function loop() {
    for (;;) {
      giveBack();
      await recount();
      await wait();
      again = false;
      const pending = (await db.games.where('analysis').equals('pending').sortBy('date')).reverse(); // newest first
      if (first && !pending.some((x) => x.id === first)) first = null; // no longer waiting: done, deleted or failed
      let g: GameRow | undefined;
      for (const x of [...pending.filter((p) => p.id === first), ...pending.filter((p) => p.id !== first)]) {
        release = await claim(x.id);
        if (release) { g = x; break; }
      }
      if (g && (await db.games.get(g.id))?.analysis !== 'pending') continue; // another tab finished it since the list was read
      if (!g && pending.length) { // all in other tabs' hands: shown as running, and taken over if such a tab is closed
        set({ gameId: pending[0].id, done: 0, total: 0, phase: undefined, pending: pending.length, light: false });
        await new Promise((r) => setTimeout(r, ELSEWHERE_MS));
        continue;
      }
      // then games re-tagged to the inaccuracy definition (GameRow.recheck): the deep pass alone, from the eval cache.
      // The flag isn't indexed, so the ids are read once, and once more when they run out (games flagged meanwhile)
      const light = !g;
      if (light) {
        if (!flagged.length) flagged = await flaggedIds();
        while (!g && flagged.length) {
          const id = flagged.shift()!;
          release = await claim(id);
          if (!release) continue; // another tab is on it
          const x = await db.games.get(id);
          if (x?.analysis === 'done' && x.recheck) g = x; else giveBack();
        }
      }
      if (!g) {
        if (again) continue; // games imported during the awaits above
        running = false;
        spent = timed = 0;
        return set({ status: 'idle', gameId: undefined, done: 0, total: 0, phase: undefined, pending: 0, light: undefined, finished: 0, msPerGame: undefined });
      }
      // a game already shown as current and still pending (resumed after an error) is not counted twice; a light
      // check is never counted: it is shown apart, without "game n of m"
      const finished = state.finished + (!light && !state.light && state.gameId && state.gameId !== g.id ? 1 : 0);
      set({ gameId: g.id, done: 0, total: 0, phase: undefined, pending: pending.length, light, finished });
      if (!engine) {
        engine = engineFactory();
        engine.setOption?.('MultiPV', 2); // the second line's score marks critical moments
        // one thread on purpose: more threads made analysis fail late in games in headless runs (2026-11-23)
        engine.setOption?.('Hash', 64);
      }
      try {
        engine.newGame();
        const t0 = Date.now(), p0 = pausedMs;
        // the level is read once per game; the classes it tags are stored with the game (saveResults)
        const [chosen, errors] = await Promise.all([getDepth(), getLevel().then(taggedFor)]);
        // a light check reads the eval cache at the depth the game was analysed at, not a deeper default since (W27:
        // 18 at the strong level); its shallowest verdict says, else the old default
        const was = light ? Math.min(...(await db.moves.where('gameId').equals(g.id).toArray()).flatMap((m) => (m.depth ? [m.depth] : []))) : Infinity;
        const depth = light ? Math.min(chosen, Number.isFinite(was) ? was : DEFAULT_DEPTH) : chosen;
        // the deep pass alone: a position missing from the eval cache at this depth means no light check is possible
        const searcher: Analyser = light ? { analyse: (fen, d, ms) => (ms ? gated.analyse(fen, d, ms) : Promise.reject(new Error(NOT_CACHED))) } : gated;
        const { moves, lines } = await analyseGame(g, searcher, depth, (done, total, phase) => set({ done, total, phase }), { recheck: true, errors });
        await saveResults(g, moves, lines, errors, light);
        if (g.id === first) first = null; // kept until saved, so a retry after an engine error still starts with it
        if (!light) { // a light check would skew the time-left estimate for full games
          spent += Date.now() - t0 - (pausedMs - p0);
          timed++;
          set({ msPerGame: spent / timed });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // the engine is fine; the flag stays for a device that has the cache (it syncs, so clearing it would cancel there)
        if (msg === NOT_CACHED) { uncached.add(g.id); continue; }
        engine.terminate(); // before any await: a stalled worker must not outlive the failure
        engine = null;
        if (ENGINE_LEVEL.test(msg)) { // not this game's fault: keep it pending, stop until the user retries
          running = false;
          giveBack();
          return set({ status: 'error', error: msg });
        }
        // a failed light check leaves the game's analysis as it was
        await db.games.update(g.id, light ? { recheck: undefined } : { analysis: 'error', error: msg });
      }
    }
  }

  const pause = () => {
    if (gate) return;
    let open!: () => void;
    gate = { promise: new Promise<void>((r) => (open = r)), open };
    if (running) set({ status: 'paused' });
  };
  const resume = () => {
    gate?.open();
    gate = null;
    if (running) set({ status: 'running' });
  };
  if (tabs) tabs.onmessage = (e) => {
    if (e.data === 'pause') pause();
    else if (e.data === 'resume') resume();
    else if (e.data === 'paused?' && gate) tabs.postMessage('pause'); // a tab opened during the pause (254)
  };
  tabs?.postMessage('paused?');

  return {
    start() {
      if (running) { again = true; void recount().catch(() => {}); return; }
      running = true;
      set({ status: gate ? 'paused' : 'running', error: undefined });
      loop().catch((e) => {
        running = false;
        giveBack();
        set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
      });
    },
    /** Here and in the app's other open tabs, as is resume(). */
    pause() { pause(); tabs?.postMessage('pause'); },
    paused: () => gate !== null,
    /** Analyse this game next (it must be pending). */
    prioritise(id: string) { first = id; },
    resume() { resume(); tabs?.postMessage('resume'); },
    subscribe(fn: (s: QueueState) => void) {
      listeners.add(fn);
      notify(fn);
      return () => { listeners.delete(fn); };
    },
  };
}

export const queue = createQueue(() => new Engine(new Worker(pickEngineFile(crossOriginIsolated))),
  typeof window !== 'undefined' && 'BroadcastChannel' in window ? new BroadcastChannel('blindspot-queue') : undefined); // not on the server: an open channel keeps it running
