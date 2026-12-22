import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { setLevel } from '@/lib/settings';
import { eloUpdate, getRating, saveRating } from './rating';

beforeEach(async () => { await db.settings.clear(); });

describe('rating', () => {
  it('eloUpdate uses K=40 for first 20, then 20', () => {
    expect(eloUpdate(1500, 1500, true, 0)).toBe(1520);
    expect(eloUpdate(1500, 1500, false, 25)).toBe(1490);
  });
  it('defaults and persists', async () => {
    expect(await getRating()).toEqual({ rating: 1500, n: 0 });
    await saveRating({ rating: 1620, n: 3 });
    expect(await getRating()).toEqual({ rating: 1620, n: 3 });
  });
  it('seeds the first rating by level', async () => {
    for (const [level, rating] of [['new', 800], ['club', 1500], ['strong', 2000]] as const) {
      await setLevel(level);
      expect(await getRating()).toEqual({ rating, n: 0 });
    }
  });
  it('existing attempts win over the level seed', async () => {
    await saveRating({ rating: 1620, n: 3 });
    await setLevel('new');
    expect(await getRating()).toEqual({ rating: 1620, n: 3 });
  });
});
