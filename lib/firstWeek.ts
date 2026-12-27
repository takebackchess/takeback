// The first week (Today and the Guide page): ten things a new player does once in the real feature, over seven days,
// each ticked from what the device already stores. Apart from lib/guide.ts, so the home page ships these message keys
// and not the whole guide's. Texts: guide.week.<id> (what to do), guide.why.<id> (what it is for, in Otto's words) and
// guide.do.<id> (said on arrival, components/guide/Arrival.tsx).
import { db } from '@/lib/db';
import { LESSONS, lessonKey, statusOf } from '@/lib/lessons/lesson';
import type { StepNo } from '@/lib/guide';
import { againstBot } from '@/lib/names';
import { targetThemes } from '@/lib/puzzles/targets';
import { countedOpportunities } from '@/lib/stats';

/** In the order a new player meets them; the days are an order too, not dates. `step`: the step of the loop
 *  (lib/guide.ts LOOP, from 1) it belongs to. `look`: a page to look at, which stores nothing of its own: opening it
 *  from here is the thing done. */
export const FIRST_WEEK = [
  { id: 'games', day: 1, href: '/import', step: 1 },
  { id: 'review', day: 1, href: '/games', step: 2 },
  { id: 'due', day: 2, href: '/due', step: 5 },
  { id: 'targeted', day: 2, href: '/puzzles/targeted', step: 4 },
  { id: 'lesson', day: 3, href: '/learn', step: 4 },
  { id: 'focus', day: 3, href: '/puzzles/rated', step: 4 },
  { id: 'opening', day: 4, href: '/openings', step: 4, look: true }, // or a line practised in the repertoire
  { id: 'thinking', day: 5, href: '/profile/thinking', step: 2, look: true },
  { id: 'masters', day: 6, href: '/masters/lessons/opera', step: 4 },
  { id: 'blindfold', day: 7, href: '/blindfold', step: 4 },
] as const satisfies readonly { id: string; day: number; href: string; step: StepNo; look?: true }[];

export type WeekId = (typeof FIRST_WEEK)[number]['id'];
export type Status = 'done' | 'skipped' | 'open';
/** `next`: the first step still open (undefined: none is). `step`: where the player is in the loop now. */
export type Progress = { status: Status[]; next: number | undefined; step: StepNo };

const NEEDS_GAMES: ReadonlySet<WeekId> = new Set(['games', 'review', 'targeted', 'thinking']);
const TODAY: StepNo = 3; // with the first week behind, every day starts at "Know what to do today"

/** The player is at the loop step of the first thing still open, whatever was done out of order after it. */
export function guideProgress(done: ReadonlySet<WeekId>, skipped: ReadonlySet<WeekId> = new Set()): Progress {
  const status = FIRST_WEEK.map((w): Status => (done.has(w.id) ? 'done' : skipped.has(w.id) ? 'skipped' : 'open'));
  const next = status.indexOf('open');
  return next < 0 ? { status, next: undefined, step: TODAY } : { status, next, step: FIRST_WEEK[next].step };
}

const MARK = 'guide:'; // settings rows, so they sync: `guide:<step id>`, 'seen' or 'skipped'
const rows = (prefix: string) => db.settings.where('key').startsWith(prefix).count();
const tried = (...modes: string[]) => db.puzzleAttempts.filter((a) => modes.includes(a.mode)).first();

/** A step with no stored work of its own was opened, or one was skipped. What was seen stays seen. */
export const markStep = (id: WeekId, as: 'seen' | 'skipped') => db.transaction('rw', db.settings, async () => {
  if ((await db.settings.get(MARK + id))?.value !== 'seen') await db.settings.put({ key: MARK + id, value: as });
});

/** Reads the signals; nothing is written. Call it in an effect: it reads storage and the clock. */
export async function loadGuideProgress(now = Date.now()): Promise<Progress> {
  const [marks, games, self, opened, due, targeted, repairs, lines, guesses, lessons, blind] = await Promise.all([
    db.settings.where('key').startsWith(MARK).toArray(),
    db.games.filter((g) => !againstBot(g)).first(), // brought in: a game against a bot here is not one
    rows('selfreview:'), rows('engineseen:'), // lib/review/self.ts: a game reviewed yourself, or its engine review opened
    tried('mistakes', 'missed'), // a mistake card or a missed puzzle answered: only the review queue (and a lesson, on a card of yours) asks those
    tried('targeted'),
    rows('repair:'), rows('repertoire:'), // lib/openings: a repaired position, or a line's card (written at its first practice)
    db.masterGuesses.count(), rows('gameLesson:'), // lib/masters/lessons.ts: a game lesson begun
    db.blindfoldRuns.count(),
  ]);
  let lesson = false;
  // the lessons live on this device only (components/learn/Lesson.tsx), so this step is the device's, not the account's
  try { lesson = LESSONS.some((id) => statusOf(localStorage.getItem(lessonKey(id)), id, now) !== null); } catch { /* storage blocked: no lesson kept here */ }
  const stored: Partial<Record<WeekId, boolean>> = {
    games: !!games, review: self + opened > 0, due: !!due, targeted: !!targeted, lesson, opening: repairs + lines > 0, masters: guesses + lessons > 0, blindfold: blind > 0,
  };
  const marked = (as: string) => FIRST_WEEK.map((w) => w.id).filter((id) => marks.some((m) => m.key === MARK + id && m.value === as));
  const skipped = new Set(marked('skipped'));
  // with no game at all, brought in or played here, the steps that read your games have nothing to show: they go with the
  // first one until there is one, and the review queue until a puzzle was missed
  if (skipped.has('games') && !(await db.games.count())) {
    for (const id of ['review', 'targeted', 'thinking'] as const) skipped.add(id);
    if (!(await rows('missed:'))) skipped.add('due');
  }
  const did = new Set([...marked('seen'), ...FIRST_WEEK.map((w) => w.id).filter((id) => stored[id])]);
  const p = guideProgress(did, skipped);
  // a beginner with no game anywhere: bringing them in waits until everything else is done (335)
  if (p.next !== undefined && NEEDS_GAMES.has(FIRST_WEEK[p.next].id) && (await db.settings.get('level'))?.value === 'new' && !(await db.games.count())) {
    const back = await db.settings.where('key').startsWith('missed:').filter((r) => ((r.value as { due?: number } | null)?.due ?? Infinity) <= now).count();
    const next = p.status.findIndex((s, i) => s === 'open' && !NEEDS_GAMES.has(FIRST_WEEK[i].id) && (back > 0 || FIRST_WEEK[i].id !== 'due'));
    if (next >= 0) return { ...p, next, step: FIRST_WEEK[next].step };
  }
  // too few games to name a weak spot with puzzles: its page could only say so, and the step comes back once there is one
  if (p.next === FIRST_WEEK.findIndex((w) => w.id === 'targeted') && !(await countedOpportunities().then((o) => targetThemes(o).themes.length, () => 0)))
    return guideProgress(did, skipped.add('targeted'));
  return p;
}
