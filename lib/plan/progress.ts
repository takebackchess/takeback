import type { AttemptRow, MemoryRunRow } from '@/lib/types';
import { dayKey } from './day';
import type { PlanItem } from './plan';

/** The attempt modes the review queue's puzzles record (app/[locale]/due). */
export const REVIEW_MODES = ['mistakes', 'repertoire', 'critical', 'missed'] as const;

/** `reviews`: endgame positions and play-outs reviewed today, which keep no attempt row; `selfReviews`: games reviewed
 *  yourself today. */
export function todayProgress(
  input: { attempts: AttemptRow[]; memoryRuns: MemoryRunRow[]; now: number; reviews?: number; selfReviews?: number; prep?: number /* the prep sheet read */; check?: number /* the opening check done */ },
  items: PlanItem[],
): { done: Record<PlanItem['kind'], number>; complete: boolean } {
  const today = dayKey(input.now);
  const count = (rows: { at: number; mode?: string }[], ...modes: string[]) =>
    rows.filter((r) => dayKey(r.at) === today && (!modes.length || modes.includes(r.mode!))).length;
  // with a repertoire row of its own (U12), its lines count there instead of in the due-today row
  const split = items.some((i) => i.kind === 'repertoire');
  const raw = { targeted: count(input.attempts, 'targeted'), rated: count(input.attempts, 'rated'),
    review: count(input.attempts, ...REVIEW_MODES.filter((m) => !split || m !== 'repertoire')) + (input.reviews ?? 0),
    repertoire: count(input.attempts, 'repertoire'), selfreview: input.selfReviews ?? 0, prep: input.prep ?? 0, check: input.check ?? 0, memory: count(input.memoryRuns),
    // a deep attempt is one whole exercise, so its count is exercises
    threat: count(input.attempts, 'threat'), positional: count(input.attempts, 'positional'), defence: count(input.attempts, 'defence'),
    deep: count(input.attempts, 'deep'), clock: count(input.attempts, 'clock') };
  const done = { ...raw };
  for (const i of items) done[i.kind] = Math.min(raw[i.kind], i.target);
  return { done, complete: items.every((i) => done[i.kind] >= i.target) };
}

/** Consecutive local days with any activity, ending today or yesterday. */
export function trainingStreak(timestamps: number[], now: number): number {
  const days = new Set(timestamps.map(dayKey));
  const d = new Date(now);
  let day = d.getDate();
  if (!days.has(dayKey(now))) day--;
  let n = 0;
  while (days.has(dayKey(new Date(d.getFullYear(), d.getMonth(), day - n).getTime()))) n++;
  return n;
}
