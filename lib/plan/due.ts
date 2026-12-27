import { dataVersion, db } from '@/lib/db';
import { TAG_DRILL, type Tag } from '@/lib/analysis/tags';
import { timetable } from '@/lib/puzzles/again';
import { dueMissed, type Missed } from '@/lib/puzzles/missed';
import { toSessionStart } from '@/lib/puzzles/session';
import { loadTargets } from '@/lib/skillRecord';
import { tagsOf } from '@/lib/skills';
import { dueCards, isDue, positionOf } from '@/lib/srs';
import { loadRepertoire, type RepLine } from '@/lib/openings/repertoire';
import { listPlayouts, type Listed } from '@/lib/puzzles/playout';
import { loadCritical, type Critical } from '@/lib/puzzles/critical';
import { loadCards, stateOf } from '@/lib/endgames/progress';
import { SYLLABUS, type Position } from '@/lib/endgames/syllabus';
import type { AttemptRow, MistakeRow } from '@/lib/types';
import { DRILLS, LOAD, type Thinking } from './drills';
import { REVIEW_MAX } from './plan';
import { linesApart, loadTournament, newPaused } from './tournament';

export const DUE_KINDS = ['cards', 'lines', 'playouts', 'critical', 'missed', 'drills', 'endgames', 'pending'] as const;
export type DueCounts = Record<(typeof DUE_KINDS)[number], number>;
/** The kinds the review queue (app/[locale]/due) works through; `pending` games wait for analysis, not for you. */
export const REVIEW_KINDS = ['cards', 'lines', 'playouts', 'critical', 'missed', 'drills', 'endgames'] as const;
export const reviewTotal = (d: DueCounts) => REVIEW_KINDS.reduce((n, k) => n + d[k], 0);

const TOTAL_TTL_MS = 60_000; // time makes items due, and another tab's writes don't bump this tab's data version
let total: { version: number; at: number; n: Promise<number> } | undefined;

/** The review queue's size for the menu's badge, kept until a write in this tab or a minute has passed: the queue
 *  the Due today page works through (loadQueue) itself, so the two can't disagree (W30). */
export function dueTotal(now = Date.now()): Promise<number> {
  if (total && total.version === dataVersion() && now - total.at < TOTAL_TTL_MS) return total.n;
  const n = Promise.all([gather(now), loadTournament(now)]).then(([lists, tour]) => queued(lists, linesApart(tour)).flat().length);
  total = { version: dataVersion(), at: now, n };
  n.catch(() => { if (total?.n === n) total = undefined; }); // a failed read is tried again next time
  return n;
}

type Have = { rep?: Awaited<ReturnType<typeof loadRepertoire>>; critical?: Awaited<ReturnType<typeof loadCritical>> };

/** What every training mode has waiting today, one count each: the queue's own lists. Pass loads already made (the plan
 *  makes them) to skip them. */
export async function loadDue(now = Date.now(), have: Have = {}): Promise<DueCounts> {
  const [lists, pending] = await Promise.all([gather(now, have), db.games.where('analysis').equals('pending').count()]);
  const n = (k: DueItem['kind']) => lists.flat().filter((i) => i.kind === k).length;
  return { cards: n('cards'), lines: n('lines'), playouts: n('playouts'), critical: n('critical'), missed: n('missed'), drills: n('drills'), endgames: n('endgames'), pending };
}

/** One item of the review queue; `at` is when it came due. `sure`: your last answer here was wrong and you had said
 *  you were sure (sureWrong): it comes back first. */
export type DueItem = { id: string; at: number; sure?: true; tried?: true /* played before, so `at` is a promise to bring it back */ } & (
  | { kind: 'cards'; mistake: MistakeRow }
  | { kind: 'lines'; line: RepLine }
  | { kind: 'playouts'; playout: Listed }
  | { kind: 'critical'; critical: Critical }
  | { kind: 'missed'; missed: Missed }
  | { kind: 'drills'; drill: Thinking; n: number /* positions missed there and due again */ }
  | { kind: 'endgames'; position: Position });

/** T20: every kind's due list as one queue, by due time, the wrong answers you were sure of ahead of the rest. Items
 *  with no due time of their own (new ones) are due now; ties take each list's first item, then each
 *  one's second, and so on, so the kinds alternate. */
export function mixQueue(lists: DueItem[][]): DueItem[] {
  return lists.flatMap((l) => l.map((item, i) => ({ item, i })))
    .sort((a, b) => Number(!!b.item.sure) - Number(!!a.item.sure) || a.item.at - b.item.at || a.i - b.i).map((x) => x.item);
}

/** The positions whose newest answer was wrong after you said you were sure. */
export function sureWrong(attempts: AttemptRow[]): Set<string> {
  const newest = new Map<string, AttemptRow>();
  for (const a of attempts) if (a.at >= (newest.get(a.puzzleId)?.at ?? -Infinity)) newest.set(a.puzzleId, a);
  return new Set([...newest.values()].filter((a) => a.sure && !a.solved).map((a) => a.puzzleId));
}

export const SURE_MIN = 5; // sure answers before the page says how often sure was right
/** How often "sure" was right: of the answers you called sure, those that were right. */
export const sureRate = (attempts: AttemptRow[]) => ({ right: attempts.filter((a) => a.sure && a.solved).length, of: attempts.filter((a) => a.sure).length });

const fenOf = (i: DueItem) => (i.kind === 'cards' ? i.mistake.fen : i.kind === 'lines' ? i.line.fen : i.kind === 'playouts' ? i.playout.fen
  : i.kind === 'critical' ? i.critical.fen : i.kind === 'missed' ? toSessionStart(i.missed.puzzle).fen : i.kind === 'endgames' ? i.position.fen : undefined);

/** One position, asked once: an earlier list keeps it. `answered`: positions whose card was reviewed today, which no
 *  play-out or critical moment asks again the same day. */
export function oncePerPosition(lists: DueItem[][], answered: ReadonlySet<string> = new Set()): DueItem[][] {
  const seen = new Set<string>();
  return lists.map((l) => l.filter((i) => {
    const fen = fenOf(i);
    if (fen === undefined) return true;
    const at = positionOf(fen);
    if (seen.has(at) || ((i.kind === 'playouts' || i.kind === 'critical') && answered.has(at))) return false;
    seen.add(at);
    return true;
  }));
}

/** Drills with positions you missed, due again, that nothing else in the queue brings back (a mistake card, or the
 *  critical moments in `asked`): one item each, opening the drill. */
async function missedDrills(now: number, asked: Set<string>): Promise<DueItem[]> {
  const [attempts, cards] = await Promise.all([db.puzzleAttempts.toArray(), db.cards.toArray()]);
  const carded = new Set(cards.map((c) => c.id)), out: DueItem[] = [];
  for (const drill of DRILLS) {
    const mine = new Set(attempts.filter((a) => a.mode === drill && !carded.has(a.puzzleId)).map((a) => a.puzzleId));
    const due = new Set(mine.size ? [...timetable(drill, attempts, cards, now).due].filter((id) => mine.has(id)) : []);
    if (!due.size) continue;
    // still in the drill's list (its newest games), and in one drill only: a best move is asked once
    const left = (await LOAD[drill](now)).list.filter((c) => due.has(c.id) && !asked.has(c.id));
    if (drill !== 'threat') left.forEach((c) => asked.add(c.id));
    if (left.length) out.push({ kind: 'drills', id: drill, at: now, drill, n: left.length, tried: true });
  }
  return out;
}

async function gather(now: number, have: Have = {}): Promise<DueItem[][]> {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const moments = Promise.resolve(have.critical ?? loadCritical(now));
  const [paused, cards, rep, playouts, critical, missed, drills, ends, done] = await Promise.all([newPaused(now), dueCards(now), have.rep ?? loadRepertoire(now), listPlayouts(now),
    moments, dueMissed(now), moments.then((c) => missedDrills(now, new Set(c.list.map((x) => x.id)))), loadCards(), db.cards.filter((c) => (c.fsrs.last_review ?? 0) >= midnight).toArray()]);
  const answered = new Set((await db.mistakes.bulkGet(done.map((c) => c.mistakeId))).flatMap((m) => (m ? [positionOf(m.fen)] : [])));
  const firm = sureWrong(await db.puzzleAttempts.where('puzzleId').anyOf([...cards.map((c) => c.card.id), ...missed.map((m) => m.puzzle.id)]).toArray());
  // when each missed critical moment was last answered: it waits from the day after, in turn with the rest due again
  // shortcut: one solved since its miss waited longer than a day; give lib/puzzles/again.ts's `due` its times if the order matters
  const last = new Map<string, number>();
  for (const a of await db.puzzleAttempts.where('puzzleId').anyOf([...critical.due]).toArray()) last.set(a.puzzleId, Math.max(a.at, last.get(a.puzzleId) ?? 0));
  const again = (id: string) => ({ at: Math.min(now, new Date(last.get(id) ?? now).setHours(24, 0, 0, 0)), tried: true as const });
  const sure = (id: string) => (firm.has(id) ? { sure: true as const } : {});
  return oncePerPosition([
    cards.map(({ card, mistake }): DueItem => ({ kind: 'cards', id: card.id, at: card.due, mistake, ...(card.fsrs.reps > 0 && { tried: true as const }), ...sure(card.id) })),
    rep.due.map((line): DueItem => ({ kind: 'lines', id: line.id, at: rep.cards[line.id]?.due ?? now, line, ...(rep.cards[line.id] && { tried: true as const }) })),
    // just before a tournament and on its days nothing new (newPaused): only what was played before
    playouts.filter((p) => (p.card ? isDue(p.card, now) : !paused)).map((p): DueItem => ({ kind: 'playouts', id: p.id, at: p.card?.due ?? now, playout: p, ...(p.card && { tried: true as const }) })),
    critical.list.filter((c) => !paused || critical.due.has(c.id)).map((c): DueItem => ({ kind: 'critical', id: c.id, at: now, critical: c, ...(critical.due.has(c.id) && again(c.id)) })),
    missed.map((m): DueItem => ({ kind: 'missed', id: m.id, at: m.due, missed: m, tried: true, ...sure(m.puzzle.id) })),
    drills,
    SYLLABUS.filter((p) => stateOf(ends[p.id], now) === 'due').map((p): DueItem => ({ kind: 'endgames', id: p.id, at: ends[p.id].due, position: p, tried: true })),
  ], answered);
}

/** With a tournament coming or on (lib/plan/tournament.ts linesApart), without the repertoire lines: they have the plan's
 *  repertoire row (/puzzles/repertoire, the prep sheet's lines first), so no line is worked in two rows (V10). */
const queued = (lists: DueItem[][], apart: boolean) => (apart ? lists.map((l) => l.filter((i) => i.kind !== 'lines')) : lists);

/** What an item is worth today: a wrong answer you were sure of first, then a pattern you are training, then the win %
 *  the mistake cost. */
export function worth(i: DueItem, targets: readonly Tag[]): number {
  const tags = i.kind === 'cards' ? i.mistake.tags : i.kind === 'missed' ? tagsOf(i.missed.puzzle.themes) : [];
  const target = i.kind === 'drills' ? targets.some((t) => TAG_DRILL[t] === i.drill) : tags.some((t) => targets.includes(t));
  const cost = i.kind === 'cards' ? i.mistake.winDrop : i.kind === 'lines' ? i.line.drop : i.kind === 'playouts' ? i.playout.winDrop
    : i.kind === 'critical' && !i.critical.found ? i.critical.gap : 0;
  return (i.sure ? 1000 : 0) + (target ? 100 : 0) + cost;
}

/** The order when more is due than the day holds: what you tried before and is due again, the longest waiting first, so
 *  nothing waits for ever; then the new ones, the kinds in turn, each with its most worthwhile first. */
export function dayFirst(lists: DueItem[][], targets: readonly Tag[]): DueItem[] {
  const again = lists.flat().filter((i) => i.tried).sort((a, b) => Number(!!b.sure) - Number(!!a.sure) || a.at - b.at);
  return [...again, ...lists.flatMap((l) => l.filter((i) => !i.tried).sort((a, b) => worth(b, targets) - worth(a, targets)).map((item, i) => ({ item, i })))
    .sort((a, b) => a.i - b.i).map((x) => x.item)];
}

/** Everything due now, as the separate pages list it (the same lists as loadDue counts), mixed into one queue: by due
 *  time, or with more due than the plan's review row holds in a day (REVIEW_MAX), the longest waiting first, then what matters most. */
export async function loadQueue(now = Date.now()): Promise<DueItem[]> {
  const [lists, tour] = await Promise.all([gather(now), loadTournament(now)]);
  const mine = queued(lists, linesApart(tour));
  return mine.flat().length > REVIEW_MAX ? dayFirst(mine, (await loadTargets(undefined, now)).tags) : mixQueue(mine);
}
