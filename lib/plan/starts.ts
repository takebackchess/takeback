import { db } from '@/lib/db';
import { TAGS, TAG_DRILL, type Tag } from '@/lib/analysis/tags';
import { loadCards } from '@/lib/endgames/progress';
import { loadResults } from '@/lib/puzzles/playout';
import type { CardWork } from '@/lib/skills';
import type { StoredCard } from '@/lib/types';

type Starts = Partial<Record<Tag, number>>;

export async function loadStarts(): Promise<Starts> {
  const raw = (await db.settings.get('trainingStarts'))?.value as Record<string, unknown> | undefined;
  // a renamed tag or a corrupt row must not break the plan, the home panel or the profile chart
  return Object.fromEntries(
    Object.entries(raw ?? {}).filter(([t, v]) => (TAGS as readonly string[]).includes(t) && typeof v === 'number'),
  ) as Starts;
}

/** Writes a start for each tag once; existing starts are never overwritten. */
export async function ensureStarts(tags: Tag[], now: number): Promise<Starts> {
  return db.transaction('rw', db.settings, async () => {
    const starts = await loadStarts();
    const fresh = tags.filter((t) => starts[t] === undefined);
    if (!fresh.length) return starts;
    const next = { ...starts, ...Object.fromEntries(fresh.map((t) => [t, now])) };
    await db.settings.put({ key: 'trainingStarts', value: next });
    return next;
  });
}

const played = (cards: StoredCard[]) => cards.flatMap((c) => (c.last_review === undefined ? [] : [c.last_review]));

/**
 * Work in the drills that keep cards, not attempts (TAG_DRILL), per pattern: when each card was last played. Every
 * syllabus position for the endgames drill; for play-outs, the positions whose mistake carries the pattern.
 * shortcut: a card keeps only its last review, so replays of one position count once; enough to tell work from none.
 */
export async function drillWork(): Promise<CardWork> {
  const [ends, outs] = await Promise.all([loadCards(), loadResults()]);
  const ids = Object.keys(outs);
  const mistakes = await db.mistakes.bulkGet(ids);
  const out: CardWork = {};
  for (const t of TAGS) {
    if (TAG_DRILL[t] === 'endgames') out[t] = played(Object.values(ends));
    if (TAG_DRILL[t] === 'playout') out[t] = played(ids.filter((_, i) => mistakes[i]?.tags.includes(t)).map((id) => outs[id]));
  }
  return out;
}
