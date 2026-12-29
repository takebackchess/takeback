// When an own-game drill asks a position again, worked out from the answers already saved: a miss brings it back on the
// spaced-repetition schedule, from the next day on; one solved with no miss rests. No new rows, so devices agree after a sync.
import { db } from '@/lib/db';
import { reviewStored } from '@/lib/srs';
import type { AttemptRow, CardRow, StoredCard } from '@/lib/types';

type Mode = AttemptRow['mode'];
/** The drills that ask for your best move: one position, one schedule, whichever of them asks. */
const BEST_MOVE: ReadonlySet<Mode> = new Set<Mode>(['mistakes', 'critical', 'clock', 'deep', 'defence', 'positional']);
export const RESTS_MS = 30 * 864e5; // solved and never missed: not asked again this long

/** `rest`: not asked now; `due`: missed before and due again, so first in line. */
export type Timetable = { rest: Set<string>; due: Set<string> };

/** One drill's timetable. A position's mistake card, once reviewed, is its schedule; without one the answers are replayed
 *  from the first miss. `rests`: how long a solved one rests. Nothing answered today is asked again today. */
export function timetable(mode: Mode, attempts: AttemptRow[], cards: CardRow[], now: number, rests = RESTS_MS): Timetable {
  const out: Timetable = { rest: new Set(), due: new Set() };
  const best = BEST_MOVE.has(mode), midnight = new Date(now).setHours(0, 0, 0, 0);
  const own = new Map(best ? cards.filter((c) => c.fsrs.reps > 0).map((c) => [c.id, c]) : []);
  const tries = new Map<string, AttemptRow[]>([...own.keys()].map((id) => [id, []]));
  for (const a of attempts) if (a.mode === mode || (best && BEST_MOVE.has(a.mode))) tries.set(a.puzzleId, [...(tries.get(a.puzzleId) ?? []), a]);
  for (const [id, all] of tries) {
    const card = own.get(id), list = all.sort((a, b) => a.at - b.at), miss = list.findIndex((a) => !a.solved);
    const last = Math.max(list.at(-1)?.at ?? 0, card?.fsrs.last_review ?? 0);
    const at = card ? card.due : miss < 0 ? undefined
      : list.slice(miss).reduce<StoredCard | undefined>((c, a) => reviewStored(c, a.solved, a.at), undefined)!.due;
    if (last >= midnight || (at === undefined ? now - last < rests : at > now)) out.rest.add(id);
    else if (miss >= 0) out.due.add(id);
  }
  return out;
}

/** What a drill's loader needs: its own answers so far, and the timetable. */
export async function loadTimetable(mode: Mode, now: number, rests?: number): Promise<Timetable & { attempts: AttemptRow[] }> {
  const [attempts, cards] = await Promise.all([db.puzzleAttempts.toArray(), db.cards.toArray()]);
  return { ...timetable(mode, attempts, cards, now, rests), attempts: attempts.filter((a) => a.mode === mode) };
}

/** The missed ones due again first; the drill's own order otherwise. */
export const dueFirst = <T extends { id: string }>(list: T[], due: Set<string>): T[] =>
  [...list].sort((a, b) => Number(due.has(b.id)) - Number(due.has(a.id)));
