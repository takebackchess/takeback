import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { recordEndgame } from '@/lib/endgames/progress';
import { SYLLABUS } from '@/lib/endgames/syllabus';
import type { EndgameCard } from '@/lib/endgames/progress';
import { deepDays, endgameCounts, extraDrills, isDeepDay, isoWeekday, loadEndgameCounts, pickThinking, THINKING, thinkingCount, thinkingOrder, type Thinking } from './drills';

const DAY = 864e5;
const [A, B, C] = SYLLABUS.map((p) => p.id);
const card = (due: number, last_review?: number) => ({ due, last_review }) as EndgameCard;

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe('thinkingOrder', () => {
  it('starts on a different drill each day and comes back after four', () => {
    const days = ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'].map((d) => thinkingOrder(d)[0]);
    expect(new Set(days.slice(0, 4))).toEqual(new Set(THINKING));
    expect(days[4]).toBe(days[0]);
  });
  it('always lists every drill once, and is the same for the same day', () => {
    expect([...thinkingOrder('2026-03-01')].sort()).toEqual([...THINKING].sort());
    expect(thinkingOrder('2026-03-01')).toEqual(thinkingOrder('2026-03-01'));
  });
});

describe('the strong level (T18)', () => {
  const week = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']; // Monday to Sunday
  it('has two deep days a week, Wednesday and Saturday, from the day key alone', () => {
    expect(week.filter((d) => isDeepDay(d))).toEqual(['2026-11-25', '2026-11-28']);
    expect(['2026-12-02', '2026-12-05'].every((d) => isDeepDay(d))).toBe(true);
  });
  it('leads with the deep exercise on those days, and puts it last on the others', () => {
    for (const d of week) {
      const order = thinkingOrder(d, true);
      expect([...order].sort()).toEqual([...THINKING].sort());
      expect(isDeepDay(d) ? order[0] : order.at(-1)).toBe('deep');
    }
  });
});

describe('training days (V18)', () => {
  const week = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']; // Monday to Sunday
  it('reads the weekday from the day key', () => {
    expect(week.map(isoWeekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it('puts the deep day on the first day picked, and a second, the middle one, from four days on', () => {
    expect(deepDays([])).toEqual([3, 6]); // none picked: Wednesday and Saturday, as before
    expect(deepDays([5, 2])).toEqual([2]);
    expect(deepDays([2, 4, 7])).toEqual([2]);
    expect(deepDays([6, 1, 4, 2])).toEqual([1, 4]);
    expect(deepDays([1, 2, 3, 4, 5, 6, 7])).toEqual([1, 4]);
    expect(deepDays([0, 8, 2.5])).toEqual([3, 6]); // nothing usable
  });
  it('leads with the deep exercise on those days only', () => {
    expect(week.filter((d) => isDeepDay(d, [2, 5]))).toEqual(['2026-11-24']);
    for (const d of week) expect(thinkingOrder(d, true, [2, 5])[0] === 'deep').toBe(d === '2026-11-24');
    expect(week.filter((d) => thinkingOrder(d, true, [])[0] === 'deep')).toEqual(['2026-11-25', '2026-11-28']);
  });
});

describe('extraDrills (U11, V18)', () => {
  it('adds a drill per 45 minutes, two at most', () => {
    expect([15, 30, 45, 60, 90].map(extraDrills)).toEqual([0, 0, 1, 1, 2]);
  });
});

describe('pickThinking', () => {
  it("takes today's drill when it has positions", async () => {
    expect(await pickThinking(['defence', 'deep', 'threat', 'positional'], async () => true)).toBe('defence');
  });
  it('skips drills with nothing to do, checking no further than needed', async () => {
    const asked: Thinking[] = [];
    const has = new Set<Thinking>(['threat', 'positional']);
    const k = await pickThinking(['defence', 'deep', 'threat', 'positional'], async (x) => { asked.push(x); return has.has(x); });
    expect(k).toBe('threat');
    expect(asked).toEqual(['defence', 'deep', 'threat']);
  });
  it('is none when no drill has positions', async () => {
    expect(await pickThinking([...THINKING], async () => false)).toBeUndefined();
  });
  it("counts a drill done today though its list is now empty, and finds nothing on an empty profile", async () => {
    const count = thinkingCount(Date.now(), (k) => (k === 'deep' ? 1 : k === 'threat' ? 2 : 0));
    expect(await count('deep')).toBe(1);
    expect(await count('threat')).toBe(2);
    expect(await count('positional')).toBe(0);
  });
});

describe('endgameCounts', () => {
  const NOW = new Date(2026, 10, 29, 15).getTime(), MIDNIGHT = new Date(2026, 10, 29).getTime();
  it('counts due positions, today\'s reviews, and either', () => {
    const cards = { [A]: card(NOW - DAY), [B]: card(NOW + DAY, NOW - 3600e3), [C]: card(NOW - 1, NOW - 60e3), unknown: card(0) };
    expect(endgameCounts(cards, NOW, MIDNIGHT)).toEqual({ due: 2, today: 2, dueOrToday: 3 });
  });
  it('a review yesterday is not today', () => {
    expect(endgameCounts({ [A]: card(NOW + DAY, MIDNIGHT - 1) }, NOW, MIDNIGHT)).toEqual({ due: 0, today: 0, dueOrToday: 0 });
  });
  it('reads the stored rows', async () => {
    const now = Date.now();
    await recordEndgame(A, true, now);
    const c = await loadEndgameCounts(now);
    expect(c.today).toBe(1);
    expect(c.dueOrToday).toBe(1);
  });
});
