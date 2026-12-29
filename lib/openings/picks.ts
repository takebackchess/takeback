// The openings offered to try (/openings/find) and the one the player kept. Apart from find.ts, which plays: the pages with
// a door to it need no more than this.
import { db } from '@/lib/db';
import { guide, type GuideId } from '@/lib/openings/guides';
import type { Side } from '@/lib/play/game';

/** One calm, one easy to set up, one open; for Black, all three against 1.e4. */
export const TRIO: Record<Side, readonly GuideId[]> = { w: ['italian', 'london', 'scotch'], b: ['caro-kann', 'french', 'sicilian'] };

/** Kept as a setting, so backups and the sync carry it. `seen`: the page was opened, so Today stops pointing at it. */
export type Picks = Partial<Record<Side, GuideId>> & { seen?: true };
const KEY = 'openingPick';
/** Anything stored that is no guide of that colour is dropped (a row can come from the sync). */
export function readPicks(v: unknown): Picks {
  const o = (v ?? {}) as Record<string, unknown>, of = (s: Side) => { const g = guide(typeof o[s] === 'string' ? (o[s] as string) : undefined); return g?.side === s ? { [s]: g.id } : {}; };
  return { ...of('w'), ...of('b'), ...(o.seen === true && { seen: true as const }) };
}
export const getPicks = async (): Promise<Picks> => readPicks((await db.settings.get(KEY))?.value);
export const addPicks = (p: Picks): Promise<Picks> => db.transaction('rw', db.settings, async () => {
  const value = { ...(await getPicks()), ...p };
  await db.settings.put({ key: KEY, value });
  return value;
});
