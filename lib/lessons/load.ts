// A lesson's positions: your own mistakes on its pattern first, theme puzzles filling up (lib/lessons/lesson.ts).
import { Chess, type Square } from 'chess.js';
import { relabel } from '@/lib/analysis/retag';
import { VALUE, afterMove, discovered, endsInMate, materialGain } from '@/lib/analysis/motifs';
import { TAG_THEMES, isPawnBreak, noPattern, type Tag } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { pickPuzzle, PuzzleLoadError } from '@/lib/puzzles/data';
import { metIds } from '@/lib/puzzles/missed';
import { mistakeLine } from '@/lib/puzzles/mistakeLine';
import { getRating } from '@/lib/puzzles/rating';
import { gameRates, share, type Rate } from '@/lib/rates';
import { heldBack } from '@/lib/review/self';
import { FORM_MIN, loadTrainingForm } from '@/lib/skillRecord';
import { MIN_CHANCES, recentGames } from '@/lib/skills';
import { positionOf, syncCards } from '@/lib/srs';
import { countedOpportunities } from '@/lib/stats';
import type { MistakeRow } from '@/lib/types';
import { GROUPS, GUIDED, MIXED, MIXED_ON, OWN_MIN, SOURCE, layOut, lessonFor, onPattern, type Lesson, type LessonId, type Pos } from './lesson';

/** A lesson with no puzzle themes has too few positions of yours on its pattern: `have` of the `need`; `held` more are
 *  in games waiting for your own review. */
export class TooFewError extends Error {
  constructor(readonly have: number, readonly need: number, readonly held = 0) { super(`${have} of ${need} positions`); }
}

/** Whether a mistake is a lesson's pattern. Every error in an ending carries endgame_technique and every one from a won
 *  position conversion, so the two technique lessons take only those that no tactical or positional pattern explains:
 *  a piece hung in an ending belongs to the lesson on loose pieces. */
export const onLesson = (id: LessonId, m: Pick<MistakeRow, 'tags'>) =>
  m.tags.some((t) => SOURCE[id].tags.includes(t)) && (!isTechnique(id) || noPattern(m.tags));

const isTechnique = (id: LessonId) => (GROUPS.technique as readonly LessonId[]).includes(id);
/** Whether the lesson can ask about a position on its pattern: "which pawn move?" only where the best move is a break (the
 *  pattern also has the wrong breaks), and technique only where the best line does not simply win material or mate. A
 *  pawn that queens is technique. The label looks at the first move alone; the line shows what comes of it. */
export const teaches = (id: LessonId, m: Pick<MistakeRow, 'fen' | 'bestUci'>, line: string[]) =>
  id === 'pawn_break' ? isPawnBreak(m.fen, m.bestUci)
    : !isTechnique(id) || !(endsInMate(m.fen, line) || (materialGain(m.fen, line) >= 2 && !line.some((u) => u.length > 4)));

/** These mistakes without those on the lesson's pattern that it can't teach. */
async function teachable(id: LessonId, rows: MistakeRow[]): Promise<MistakeRow[]> {
  const on = rows.filter((m) => m.bestUci && onLesson(id, m));
  if (!on.length || !(isTechnique(id) || id === 'pawn_break')) return rows;
  const [evals, moves] = await Promise.all([db.evals.bulkGet(on.map((m) => m.fen)), db.moves.bulkGet(on.map((m): [string, number] => [m.gameId, m.ply]))]);
  const not = new Set(on.filter((m, i) => !teaches(id, m, evals[i]?.pv[0] === m.bestUci ? evals[i]!.pv : mistakeLine(m.fen, m.bestUci!, moves[i]?.bestLine))).map((m) => m.id));
  return rows.filter((m) => !not.has(m.id));
}

/** Strong in a pattern already, by the skill record: a chance at it in MIN_CHANCES of your recent games with at most
 *  one in ten missed, and FORM_MIN training tries on it at least, with no more than one in five of the newest missed.
 *  The lesson then skips to the mixed positions. */
export const isStrong = (games: Rate, form: Rate) =>
  games.available >= MIN_CHANCES && share(games) <= 0.1 && form.available >= FORM_MIN && share(form) <= 0.2;

const SPARE = 4; // puzzles passed over for the mix's other patterns before one is taken as it comes
const onNeed = (strong: boolean) => (strong ? 0 : 1 + GUIDED) + MIXED_ON;

/** Your own mistakes for a lesson, on its pattern and on others: those you have reviewed least first (`reps`: each
 *  card's reviews so far), then the costliest; one per position, never a time-scramble slip. */
export function pickOwn(id: LessonId, mistakes: MistakeRow[], strong: boolean, reps: ReadonlyMap<string, number> = new Map()): { on: MistakeRow[]; off: MistakeRow[] } {
  const seen = new Set<string>();
  const usable = mistakes.filter((m) => m.bestUci && m.tags.length && !m.tags.includes('time_trouble'))
    .sort((a, b) => (reps.get(a.id) ?? 0) - (reps.get(b.id) ?? 0) || b.winDrop - a.winDrop)
    .filter((m) => { const at = positionOf(m.fen); return !seen.has(at) && !!seen.add(at); });
  const mine = (m: MistakeRow) => onLesson(id, m);
  return { on: usable.filter(mine).slice(0, onNeed(strong)), off: usable.filter((m) => !mine(m)).slice(0, MIXED - MIXED_ON) };
}

/** Whether a kept lesson still fits: it holds copies of your mistakes, whose labels may have been corrected since. */
export async function stillFits(l: Lesson): Promise<boolean> {
  const own = [l.try, ...l.guided, ...l.mixed].flatMap((p) => (p && 'm' in p ? [p.m] : []));
  const now = new Map((await relabel((await db.mistakes.bulkGet(own.map((m) => m.id))).filter((m) => !!m))).map((m) => [m.id, m]));
  return own.every((m) => String((now.get(m.id) ?? m).tags) === String(m.tags)) && (await teachable(l.id, own)).length === own.length;
}

/** The lesson on a pattern, when it can be put together now: one with puzzle themes always, one from your own games
 *  alone once it has OWN_MIN positions, counted as buildLesson counts them. */
export async function readyLesson(tag: Tag | undefined): Promise<LessonId | undefined> {
  const id = tag && lessonFor(tag);
  if (!id || SOURCE[id].themes.length) return id;
  const [mistakes, held] = await Promise.all([db.mistakes.toArray(), heldBack()]);
  return pickOwn(id, await teachable(id, mistakes.filter((m) => !held.has(m.gameId))), false).on.length >= OWN_MIN ? id : undefined;
}

/** The square marked on the first guided position, from the position and its line, and what it is, so the prompt can
 *  say so. `move`, where the first move lands: the square a fork, a pin or a skewer is given from, the loose piece
 *  taken, the quiet or the defending move's square. A discovered attack's first move lands away from its point, so
 *  there it is `hit`, the piece the uncovered line attacks (the most valuable); in the two mate lessons a longer line
 *  that mates marks `mate`, the square the mate is given on. */
export function markOf(id: LessonId, fen: string, solution: string[]): { square: string; of: 'move' | 'hit' | 'mate' } {
  const from = solution[0].slice(0, 2) as Square, to = solution[0].slice(2, 4) as Square;
  if (id === 'missed_discovered') {
    const after = afterMove(fen, solution[0]);
    const hit = after ? discovered(new Chess(fen), after, { from, to }).sort((a, b) => VALUE[after.get(b)!.type] - VALUE[after.get(a)!.type]) : [];
    if (hit.length) return { square: hit[0], of: 'hit' };
  }
  if ((id === 'missed_mate' || id === 'back_rank') && solution.length > 1 && endsInMate(fen, solution)) return { square: solution.at(-1)!.slice(2, 4), of: 'mate' };
  return { square: to, of: 'move' };
}

/** A new lesson. Throws when it has nothing to solve (no positions of yours, and the puzzles could not be loaded), and
 *  TooFewError when its pattern has no themes and fewer than OWN_MIN positions of yours. */
export async function buildLesson(id: LessonId, now = Date.now(), rand = Math.random): Promise<Lesson> {
  const { tags, themes } = SOURCE[id];
  await syncCards(now); // every mistake has its card, so its result can be saved (lib/puzzles/play.ts settleMistake)
  const [mistakes, cards, held, opps, attempts, { rating }, met] = await Promise.all([db.mistakes.toArray(), db.cards.toArray(), heldBack(), countedOpportunities(),
    db.puzzleAttempts.toArray(), getRating(), metIds()]);
  const games = gameRates(recentGames(opps)), form = await loadTrainingForm(attempts);
  const sum = (r: Partial<Record<Tag, Rate>>) => tags.reduce((a, t) => ({ missed: a.missed + (r[t]?.missed ?? 0), available: a.available + (r[t]?.available ?? 0) }), { missed: 0, available: 0 });
  const strong = isStrong(sum(games), sum(form));
  const reps = new Map(cards.map((c) => [c.id, c.fsrs.reps]));
  // games waiting for your own review give no positions yet, as they give no cards (lib/srs.ts dueCards)
  let mine = await teachable(id, mistakes.filter((m) => reps.has(m.id) && !held.has(m.gameId))), own = pickOwn(id, mine, strong, reps);
  // picked by labels an update may have corrected since: those picked are looked at again, until the pick holds
  for (const seen = new Set<string>(); ;) {
    const fresh = [...own.on, ...own.off].filter((m) => !seen.has(m.id));
    if (!fresh.length) break;
    const right = new Map((await relabel(fresh)).map((m) => [m.id, m]));
    fresh.forEach((m) => seen.add(m.id));
    mine = await teachable(id, mine.map((m) => right.get(m.id) ?? m));
    own = pickOwn(id, mine, strong, reps);
  }
  if (!themes.length && own.on.length < OWN_MIN) throw new TooFewError(own.on.length, OWN_MIN, (await teachable(id, mistakes.filter((m) => held.has(m.gameId)))).filter((m) => onLesson(id, m)).length);
  const pos = async (m: MistakeRow, on: boolean): Promise<Pos> => {
    // the engine's line from the position, and the opponent's best line after the game move: why that move failed
    const [row, reply] = await Promise.all([db.moves.get([m.gameId, m.ply]), db.moves.get([m.gameId, m.ply + 1])]);
    return { on, m, solution: mistakeLine(m.fen, m.bestUci!, row?.bestLine), why: [m.playedUci, ...(reply?.bestLine ?? [])] };
  };
  let failed: unknown;
  const take = async (keys: string[], minMoves = 0) => {
    if (!keys.length) return undefined; // a pattern with no themes has no puzzle: no fill, no example, no check
    const p = await pickPuzzle(keys, rating, met, minMoves, rand).catch((e) => { failed = e; return null; });
    if (p) met.add(p.id);
    return p ?? undefined;
  };
  const fill = async (have: Pos[], n: number, keys: string[], others = false) => {
    for (let spare = SPARE; have.length < n;) {
      const p = await take(keys);
      if (!p) break;
      const on = onPattern(id, p.themes);
      // another theme's puzzle is often this pattern too (most back-rank mates are a mate in two or three): passed over
      if (others && on && spare-- > 0) continue;
      have.push({ on, p });
    }
    return have;
  };
  const on = await fill(await Promise.all(own.on.map((m) => pos(m, true))), onNeed(strong), themes);
  const others = [...new Set(Object.values(TAG_THEMES).flat())].filter((k) => !onPattern(id, [k]));
  const off = await fill(await Promise.all(own.off.map((m) => pos(m, false))), MIXED - MIXED_ON, others, true);
  // the example is easier to follow with two moves of yours; the check is one more puzzle nobody has seen
  const lesson: Lesson = { id, strong, ...layOut(on, off, strong, rand), example: strong ? undefined : await take(themes, 2), check: await take(themes) };
  if (!on.length || !lesson.mixed.length) throw failed ?? new PuzzleLoadError('no positions'); // nothing on the pattern is no lesson
  return lesson;
}
