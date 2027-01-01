import { db } from '@/lib/db';
import { TAG_THEMES, type Tag } from '@/lib/analysis/tags';
import { before } from '@/lib/comic/day';
import type { Panel } from '@/lib/comic/story';
import { pickPuzzle, type Puzzle } from '@/lib/puzzles/data';
import { nextPuzzle } from '@/lib/puzzles/next';
import { ownFirst } from '@/lib/puzzles/ownFirst';
import { getRating } from '@/lib/puzzles/rating';
import type { Budget } from '@/lib/settings';
import { loadTargets } from '@/lib/skillRecord';
import { attemptedIds } from '@/lib/srs';
import { countedOpportunities } from '@/lib/stats';
import { dayKey } from './day';
import { loadQueue, type DueItem } from './due';
import { straight } from './pictures';
import { partCount, partsOf, type Part, type PartKind } from './run';
import { linesApart, loadTournament } from './tournament';

/** What fills a session, read once: the parts with their reasons, and your own positions that are due. */
export type Session = { parts: Part[]; queue: DueItem[]; tags: Tag[] };
export async function loadSession(now = Date.now()): Promise<Session> {
  const [queue, opps, tour] = await Promise.all([loadQueue(now), countedOpportunities(), loadTournament(now)]);
  const { tags } = await loadTargets(opps, now);
  const of = (kind: DueItem['kind']) => queue.filter((i) => i.kind === kind);
  const lines = of('lines').flatMap((i) => (i.kind === 'lines' ? [i.line] : [])), left = lines.find((l) => l.deviation);
  return {
    queue, tags,
    parts: partsOf({
      games: opps.length > 0 || queue.some((i) => i.kind === 'cards'), opps, tags, event: linesApart(tour),
      due: { own: of('cards').length, missed: of('missed').length, lines: lines.length, left: left && Math.floor(left.path.length / 2) + 1 },
    }, now),
  };
}

/** One position of a session: one of yours, a puzzle, or a memory drill. */
export type Step = { item: DueItem } | { puzzle: Puzzle; mode: 'targeted' | 'rated' } | { memory: true };
export const stepId = (s: Step) => ('item' in s ? s.item.id : 'puzzle' in s ? s.puzzle.id : 'memory');

const OWN: Partial<Record<PartKind, DueItem['kind'][]>> = { mistakes: ['cards', 'missed'], opening: ['lines'], think: ['critical'] };
const PLAYED: DueItem['kind'][] = ['cards', 'missed', 'lines', 'critical']; // the rest are played on pages of their own
const HARDER = 150, LONG = 3; // a long think: above your rating, three moves or more

/** The next position of a part: what is due of its own, your own positions of its pattern, then puzzles of that
 *  pattern, then puzzles at your level. Null when nothing is left; throws when puzzles could not be loaded and nothing of yours is due. */
export async function nextStep(part: Part, { queue, tags }: Session, seen: ReadonlySet<string>, now = Date.now()): Promise<Step | null> {
  if (part.kind === 'memory') return { memory: true };
  const mine = (kinds: DueItem['kind'][], is: (i: DueItem) => boolean = () => true) => queue.find((i) => kinds.includes(i.kind) && !seen.has(i.id) && is(i));
  const { tag } = part;
  const due = mine(OWN[part.kind] ?? []) ?? (tag && mine(['cards'], (i) => i.kind === 'cards' && i.mistake.tags.includes(tag)));
  if (due) return { item: due };
  for (const g of tag ? [tag] : part.kind === 'mistakes' ? tags : []) {
    const m = await ownFirst(g, seen, now);
    if (m) return { item: { kind: 'cards', id: m.id, at: now, mistake: m } };
  }
  const themes = part.themes ?? (part.kind === 'mistakes' ? tags.flatMap((g) => TAG_THEMES[g]).slice(0, 3) : []);
  let failed: unknown;
  try {
    if (part.kind === 'think') {
      const [{ rating }, exclude] = await Promise.all([getRating(), attemptedIds()]);
      const p = await pickPuzzle(['mix'], rating + HARDER, new Set([...exclude, ...seen]), LONG);
      if (p) return { puzzle: p, mode: 'rated' };
    }
    const next = (themes.length && (await nextPuzzle('targeted', themes, undefined, seen))) || (await nextPuzzle('rated', ['mix'], undefined, seen));
    if (next) return { puzzle: next.p, mode: next.p.themes.some((k) => themes.includes(k)) ? 'targeted' : 'rated' };
  } catch (e) { failed = e; }
  const any = mine(PLAYED); // offline, or every puzzle done: what else of yours is due
  if (any) return { item: any };
  if (failed) throw failed;
  return null;
}

/** What a position is counted as when its part had none of its own left: puzzles like your mistakes, or any at your level. */
export function standIn(part: Part, step: Step): 'like' | 'level' | undefined {
  if (!('puzzle' in step) || part.kind === 'think' || part.kind === 'level') return;
  return step.mode === 'rated' ? 'level' : part.kind === 'mistakes' ? 'like' : undefined;
}

export type Answer = { part: number; id: string; solved: boolean; as?: 'like' | 'level'; back?: number /* when it is asked again */; panel?: Panel; move?: number /* of your game */ };
/** A session under way, kept on the device: leaving stops its clock, coming back goes on from there. */
export type Run = { day: string; minutes: Budget; extra: number; ms: number; parts: Part[]; answers: Answer[]; over?: true };
const RUN = 'plan:run';
export const newRun = (minutes: Budget, parts: Part[], now = Date.now()): Run => ({ day: dayKey(now), minutes, extra: 0, ms: 0, parts: parts.slice(0, partCount(minutes)), answers: [] });
export const saveRun = (run: Run) => db.settings.put({ key: RUN, value: run });
export const dropRun = () => db.settings.delete(RUN);
/** Today's session, a finished one too (its ending stands until the next one starts). One from late last night is still today's. */
export async function loadRun(now = Date.now()): Promise<Run | undefined> {
  const r = (await db.settings.get(RUN))?.value as Run | undefined;
  return r && [now, now - 4 * 3_600_000].some((at) => r.day === dayKey(at)) && Array.isArray(r.parts) && Array.isArray(r.answers) ? r : undefined;
}

/** A position as the drawing of what comes back; your own say which move of the game it was. */
export function drawn(item: DueItem): Pick<Answer, 'panel' | 'move'> {
  const p = before(item);
  return { panel: p && straight({ ...p, tone: 'red' }), ...(item.kind === 'cards' && { move: Number(item.mistake.fen.split(' ')[5]) || undefined }) };
}

/** What will be waiting at the end of a day when nothing is trained before: the queue itself, so it agrees with "due" everywhere else. */
export async function waitingBy(end: number): Promise<{ mistakes: number; lines: number; others: number }> {
  const queue = await loadQueue(end), mistakes = queue.filter((i) => i.kind === 'cards' || i.kind === 'missed').length, lines = queue.filter((i) => i.kind === 'lines').length;
  return { mistakes, lines, others: queue.length - mistakes - lines };
}
