import { db } from '@/lib/db';
import { OTTO_KEY } from '@/lib/theme';
import { ahead, readBook, type OttoBook } from './play';

// Otto's comic in this browser: the pages drawn and what comes back. A setting, so backups and the sync carry it. Not in lib/settings.ts,
// which every page loads: this one brings chess.js.
const KEY = 'ottoBook';
export const getOtto = async () => readBook((await db.settings.get(KEY))?.value);
/** Stores the book, unless another tab is further on by now: that one stays, and is returned (338). */
export async function setOtto(value: OttoBook): Promise<OttoBook> {
  const kept = await db.transaction('rw', db.settings, async () => {
    const old = await getOtto();
    if (ahead(old, value)) return old;
    await db.settings.put({ key: KEY, value });
    return value;
  });
  try { localStorage.setItem(OTTO_KEY, '1'); } catch { /* storage blocked: the first panel shows for a moment */ }
  return kept;
}
