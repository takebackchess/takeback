import { dataVersion, db } from '@/lib/db';
import { heldBack } from '@/lib/review/self';
import { isDue } from '@/lib/srs';
import { countsInStats } from '@/lib/stats';
import type { AttemptRow, MoveRow } from '@/lib/types';
import { loadCards, loadKnown, NEW_PER_DAY, queue } from '@/lib/endgames/progress';
import { SYLLABUS } from '@/lib/endgames/syllabus';
import { explorer } from '@/lib/masters/explorer';
import { filterFor, prepTargets, walkGaps } from '@/lib/openings/gaps';
import { loadRepertoire } from '@/lib/openings/repertoire';
import { newPaused } from '@/lib/plan/tournament';
import { RESTS_MS, timetable } from './again';
import { timeControlOf } from '@/lib/analysis/tags';
import { budgetMs, clockPositions, SESSION as CLOCK_SESSION } from './clockDrill';
import { pickPairs, SESSION as COMPARE_SESSION } from './compare';
import { deepExercises } from './deep';
import { defenceCandidates } from './defence';
import { countPositions } from './judge';
import { listPlayouts } from './playout';
import { positionalCandidates } from './positional';
import { getRating } from './rating';
import { threatCandidates } from './threat';

// What each own-game drill on the puzzle hub has waiting now, from one read of the newest analysed games fed to the
// drills' own selection functions (each drill's loader reads the same newest 200 games itself). All the drills skip a
// position for 30 days after it was answered (RESTS_MS); critical moments, once solved, for good. A missed one comes back on its schedule (./again.ts).

export const DRILLS = ['critical', 'playout', 'clock', 'threat', 'defence', 'deep', 'positional', 'compare', 'judge', 'repertoire', 'gaps', 'endgames'] as const;
export type Drill = (typeof DRILLS)[number];
/** `why`, when nothing is ready: "Nothing due" once worked through here, otherwise more games are what it needs;
 *  clock: games there but none with clock times; gaps: none found, or positions the explorer hasn't answered yet.
 *  Threat's `n` is the positions it looks through: the drill confirms a threat with the engine only as it goes.
 *  Repertoire: lines due; gaps: gaps found in the explorer's saved answers; endgames: positions in today's queue. */
export type Count = { n: number; why: 'nothingDue' | 'importMore' | 'noClock' | 'noGaps' | 'unchecked' };

/** Clock with nothing ready: no clock times in any game read says more than "import more games". */
export const clockWhy = (games: number, moves: MoveRow[], tried: boolean): Count['why'] =>
  games > 0 && !moves.some((m) => m.clockMs !== undefined) ? 'noClock' : tried ? 'nothingDue' : 'importMore';

/** Gaps from saved explorer answers only (no network on the hub): found, else none or not checked yet. */
export function gapsCount(lines: number, found: number, checked: number, of: number): Count {
  return { n: found, why: !lines ? 'importMore' : checked < of ? 'unchecked' : 'noGaps' };
}
/** One drill's count may be missing: a failed read of the theory part (repertoire, gaps, endgames) leaves the other
 *  tiles their counts. */
export type Counts = Partial<Record<Drill, Count>>;

const GAMES = 200;
const TTL_MS = 60_000; // time makes cards due, and another tab's writes don't bump this tab's data version

/** Repertoire lines due, gaps from saved explorer answers only (a budget of 0 never reaches fetch), endgame positions today. */
async function theory(now: number): Promise<Counts> {
  const [rep, puzzle, cards, known, paused] = await Promise.all([loadRepertoire(now), getRating(), loadCards(), loadKnown(), newPaused(now)]);
  const filter = filterFor(rep.games, puzzle);
  const walk = await walkGaps(prepTargets(rep.games, rep.moves, rep.lines), { cached: (fen) => explorer.cached(fen, filter), fetch: () => Promise.reject(new Error('cache only')) }, 0);
  return {
    repertoire: { n: rep.due.length, why: rep.lines.length ? 'nothingDue' : 'importMore' },
    gaps: gapsCount(rep.lines.length, walk.gaps.length, walk.checked, walk.of),
    endgames: { n: queue(cards, now, SYLLABUS, paused ? 0 : NEW_PER_DAY, known).length, why: 'nothingDue' },
  };
}

async function read(now: number): Promise<Counts> {
  const theoryCounts = theory(now).catch((): Counts => ({}));
  const [held, counts] = await Promise.all([heldBack(), countsInStats()]);
  // the newest analysed games through the date index, stopping at 200; judge alone also reads speeds left out of
  // stats, so its count can differ from its page by a few positions where those are mixed in
  const games = await db.games.orderBy('date').reverse().filter((g) => g.analysis === 'done' && !held.has(g.id) && counts(g)).limit(GAMES).toArray();
  const ids = games.map((g) => g.id);
  // puzzleAttempts has no index on mode: one pass for every drill
  const [moves, mistakes, all, playouts, cards] = await Promise.all([
    db.moves.where('gameId').anyOf(ids).toArray(),
    db.mistakes.where('gameId').anyOf(ids).toArray(),
    db.puzzleAttempts.toArray(),
    listPlayouts(now),
    db.cards.toArray(),
  ]);
  const byMode = new Map<string, AttemptRow[]>();
  for (const a of all) { const l = byMode.get(a.mode); if (l) l.push(a); else byMode.set(a.mode, [a]); }
  const tries = (mode: string) => byMode.get(mode) ?? [];
  const recent = (mode: string) => new Set(tries(mode).filter((a) => now - a.at < RESTS_MS).map((a) => a.puzzleId));
  const rest = (mode: AttemptRow['mode'], rests?: number) => timetable(mode, all, cards, now, rests).rest;
  const count = (mode: string, n: number): Count => ({ n, why: tries(mode).length ? 'nothingDue' : 'importMore' });

  const clockN = Math.min(CLOCK_SESSION, clockPositions(games.filter((g) => budgetMs(timeControlOf(g)) !== undefined), moves, rest('clock')).length);
  const restCritical = rest('critical', Infinity);
  return {
    // shortcut: the newest 200 games' moments only, where the drill takes every game's; a big library has a session's worth there anyway
    critical: { n: games.flatMap((g) => g.critical ?? []).filter((c) => !restCritical.has(c.id)).length, why: 'importMore' },
    playout: { n: playouts.filter((p) => !p.card || isDue(p.card, now)).length, why: playouts.length ? 'nothingDue' : 'importMore' },
    clock: { n: clockN, why: clockWhy(games.length, moves, tries('clock').length > 0) },
    threat: count('threat', threatCandidates(games, moves, rest('threat')).length),
    defence: count('defence', defenceCandidates(games, moves, mistakes, rest('defence')).length),
    deep: count('deep', deepExercises(games, moves, rest('deep')).length),
    positional: count('positional', positionalCandidates(games, moves, mistakes, rest('positional')).length),
    compare: count('compare', pickPairs(mistakes, new Set(), recent('compare'), COMPARE_SESSION).length),
    judge: count('judge', countPositions(games, moves, recent('judge'))),
    ...(await theoryCounts),
  };
}

let memo: { version: number; at: number; counts: Promise<Counts> } | undefined;

/** The hub's counts, kept until a write in this tab or a minute has passed. */
export function hubCounts(now = Date.now()): Promise<Counts> {
  if (memo && memo.version === dataVersion() && now - memo.at < TTL_MS) return memo.counts;
  const counts = read(now);
  memo = { version: dataVersion(), at: now, counts };
  counts.catch(() => { if (memo?.counts === counts) memo = undefined; }); // a failed read is tried again next time
  return counts;
}
