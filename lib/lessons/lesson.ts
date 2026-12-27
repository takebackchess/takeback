// Pattern lessons (Stage C of the training plan): about fifteen minutes on one weakness, in six steps. Try a position
// before any explanation; read what the pattern is, with the line that shows it; step through a solved example; solve
// three with help that fades; solve five mixed with other patterns; meet a new one a week later in Due today.
// This file is the lesson's shape and order, with no database in it (the Learn page lists the lessons on the server);
// lib/lessons/load.ts picks the positions.
import { TAG_THEMES, mainTag, noPattern, type Tag } from '@/lib/analysis/tags';
import { dayKey } from '@/lib/plan/day';
import type { Puzzle } from '@/lib/puzzles/data';
import type { MistakeRow } from '@/lib/types';

// The lessons as the Learn page lists them, in its groups; a lesson is named by its pattern's tag. The first three
// groups have puzzles on their themes: those fill a lesson up and give its example and its check. The last two
// (won positions, endings, the positional patterns) have no theme puzzles: their lessons are your own mistakes with the
// tag alone, OWN_MIN of them at least, with no example and no check; more practice is the pattern's own page
// (TAG_DRILL). The opening and the clock are trained on their pages only, so they have no lesson.
export const GROUPS = {
  tactics: ['missed_fork', 'missed_pin', 'missed_skewer', 'missed_discovered', 'hung_piece', 'quiet_move_missed'],
  mate: ['missed_mate', 'back_rank'],
  defending: ['allowed_tactic', 'defence'],
  technique: ['conversion', 'endgame_technique'],
  positional: ['wrong_trade', 'pawn_break', 'allowed_counterplay', 'passive_piece'],
} as const satisfies Record<string, readonly Tag[]>;
export const LESSONS = Object.values(GROUPS).flat();
export type LessonId = (typeof LESSONS)[number];
export const isLesson = (x: string): x is LessonId => (LESSONS as readonly string[]).includes(x);

const own = (tag: Tag) => ({ tags: [tag], themes: TAG_THEMES[tag] }); // the pattern's mistakes and its own puzzle themes
/** A lesson's pattern: the tags of your own mistakes it draws on, and the puzzle themes that fill it up. */
export const SOURCE: Record<LessonId, { tags: Tag[]; themes: string[] }> = {
  missed_fork: own('missed_fork'),
  missed_pin: own('missed_pin'),
  missed_skewer: own('missed_skewer'),
  missed_discovered: own('missed_discovered'),
  hung_piece: { tags: ['hung_piece', 'missed_capture'], themes: ['hangingPiece'] }, // a loose piece: yours left hanging, theirs not taken
  quiet_move_missed: own('quiet_move_missed'),
  missed_mate: own('missed_mate'),
  back_rank: own('back_rank'), // a mate you had on their last rank, or one you allowed on yours
  allowed_tactic: own('allowed_tactic'), // the move that does not let their tactic in
  defence: { tags: ['defence'], themes: ['defensiveMove'] },
  conversion: own('conversion'), // no themes, as the four below: your own positions only
  endgame_technique: own('endgame_technique'),
  wrong_trade: own('wrong_trade'),
  pawn_break: own('pawn_break'),
  allowed_counterplay: own('allowed_counterplay'),
  passive_piece: own('passive_piece'),
};
export const OWN_MIN = 3; // a lesson with no themes needs this many positions of yours on its pattern

/** The lesson on a pattern, if there is one. */
export const lessonFor = (tag: Tag) => LESSONS.find((id) => SOURCE[id].tags.includes(tag));

/** Whether puzzle themes are on the lesson's pattern: its own themes, or those its tags train. */
export const onPattern = (id: LessonId, themes: string[]) =>
  [...SOURCE[id].themes, ...SOURCE[id].tags.flatMap((t) => TAG_THEMES[t])].some((k) => themes.includes(k));

/** What a mistake from outside the lesson's pattern was about: its tactic or positional pattern, before the situation it
 *  was in (a won position, an ending), which can be the lesson's own. */
export const otherPattern = (tags: readonly Tag[]) => mainTag(tags.filter((t) => !noPattern([t]))) ?? mainTag(tags);

export const STEPS = ['try', 'explain', 'example', 'guided', 'mixed', 'check'] as const;
export type Step = (typeof STEPS)[number];
/** The steps a lesson shows: one from your own games alone has no solved example to step through. */
export const stepsOf = (id: LessonId): readonly Step[] => (SOURCE[id].themes.length ? STEPS : STEPS.filter((s) => s !== 'example'));
/** A step's name (learn.lesson.step.<name>): such a lesson holds no new position back, so its last step is no check. */
export const stepName = (id: LessonId, step: Step) => (step === 'check' && !SOURCE[id].themes.length ? 'end' : step);
export const GUIDED = 3; // the target square marked, then a question only, then nothing
export const HELPED = 2; // the guided positions that come with help: practice, never recorded
export const MIXED = 5;
export const MIXED_ON = 3; // of the mixed positions, those on the lesson's pattern

/** A position to solve: a mistake of yours with the engine's line (`why`: the game move, then the reply to it), or a
 *  puzzle. `on`: it is the lesson's pattern. */
export type Pos = { on: boolean } & ({ m: MistakeRow; solution: string[]; why?: string[] } | { p: Puzzle });
export type Lesson = { id: LessonId; strong: boolean; try?: Pos; example?: Puzzle; guided: Pos[]; mixed: Pos[]; check?: Puzzle };

/** The positions in their places. Of those on the pattern (your own first): one to try, GUIDED with fading help, the
 *  next MIXED_ON into the mix with the others, shuffled. Strong already: none to try or guide, the mix alone. With few
 *  on the pattern (a lesson from your own games alone can have three) the guided ones give way, so the mix keeps one. */
export function layOut(on: Pos[], off: Pos[], strong: boolean, rand = Math.random): Pick<Lesson, 'try' | 'guided' | 'mixed'> {
  const lead = strong ? 0 : 1 + Math.min(GUIDED, Math.max(0, on.length - 2));
  const mixed = [...on.slice(lead, lead + MIXED_ON), ...off.slice(0, MIXED - MIXED_ON)];
  for (let i = mixed.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [mixed[i], mixed[j]] = [mixed[j], mixed[i]]; }
  return { try: strong ? undefined : on[0], guided: strong ? [] : on.slice(1, lead), mixed };
}

export type At = { step: Step; n: number };

/** How many screens a step has in this lesson: none skips it (a strong player's lesson is the mix and the check). */
export const count = (l: Lesson, step: Step): number =>
  step === 'try' ? Number(!!l.try) : step === 'explain' ? Number(!l.strong) : step === 'example' ? Number(!!l.example)
    : step === 'guided' ? l.guided.length : step === 'mixed' ? l.mixed.length : 1;

/** Where the lesson goes next: the step's next position, else the next step that has any; null after the check. */
export function advance(l: Lesson, at: At): At | null {
  if (at.n + 1 < count(l, at.step)) return { step: at.step, n: at.n + 1 };
  const step = STEPS.slice(STEPS.indexOf(at.step) + 1).find((s) => count(l, s) > 0);
  return step ? { step, n: 0 } : null;
}

/** A lesson under way, as this device keeps it. `found`: the first try at each position of a step, in order;
 *  `day`: the day it was finished; `checkDue`: when its check comes up in Due today. */
export type Saved = At & { lesson: Lesson; found: Partial<Record<Step, boolean[]>>; day?: string; checkDue?: number };
export const LESSON_PREFIX = 'blindspot:lesson:';
export const lessonKey = (id: LessonId) => `${LESSON_PREFIX}${id}`;

export const begin = (lesson: Lesson): Saved => ({ lesson, step: STEPS.find((s) => count(lesson, s) > 0)!, n: 0, found: {} });

/** The lesson one screen on; reaching the check ends it (`day`). */
export function moveOn(s: Saved, now: number): Saved {
  const to = advance(s.lesson, s);
  return to ? { ...s, ...to, ...(to.step === 'check' && { day: dayKey(now) }) } : s;
}

/** What this device keeps of a lesson, when it can be played from: anything unreadable is no lesson. */
const sound = (p: Pos) => !!p && ('m' in p ? Array.isArray(p.solution) && p.solution.length > 0 : Array.isArray(p.p?.moves) && p.p.moves.length > 1);
function readSaved(raw: string | null, id: LessonId): Saved | null {
  let s: Saved | null;
  try { s = JSON.parse(raw ?? 'null'); } catch { return null; }
  const l = s?.lesson;
  if (!s || l?.id !== id || !STEPS.includes(s.step) || !Array.isArray(l.guided) || !Array.isArray(l.mixed) || typeof s.found !== 'object' || s.found === null
    || !(s.n >= 0 && s.n < count(l, s.step))
    || !(s.checkDue === undefined || (typeof s.checkDue === 'number' && Math.abs(s.checkDue) <= 8.64e15))) return null; // a date that prints
  // a position that would not set up would break the page on every visit: no lesson, so a new one is built
  if (![...(l.try ? [l.try] : []), ...l.guided, ...l.mixed].every(sound) || [l.example, l.check].some((p) => p && !Array.isArray(p.moves))) return null;
  return s;
}
const pastAnswered = (s: Saved, now: number) => ((s.found[s.step]?.length ?? 0) > s.n ? moveOn(s, now) : s);

/** The saved lesson to go on with: past a position already answered. A finished one stays for its day, then a new
 *  lesson starts. */
export function parseSaved(raw: string | null, id: LessonId, now: number): Saved | null {
  const s = readSaved(raw, id);
  if (s?.step === 'check') return s.day === dayKey(now) ? s : null;
  return s && pastAnswered(s, now);
}

/** A lesson's row on the Learn page, from the same saved lesson: under way (the step it is on), or finished (when its
 *  check is due). A lesson finished on an earlier day still reads as finished here; opening it starts a new one. */
export type Status = { step: Exclude<Step, 'check'> } | { step: 'check'; checkDue?: number };
export function statusOf(raw: string | null, id: LessonId, now: number): Status | null {
  const s = readSaved(raw, id);
  if (!s) return null;
  const to = s.step === 'check' ? s : pastAnswered(s, now);
  return to.step === 'check' ? { step: 'check', checkDue: to.checkDue } : { step: to.step };
}
