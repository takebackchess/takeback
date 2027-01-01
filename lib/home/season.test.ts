import { describe, expect, it } from 'vitest';
import type { Tag } from '@/lib/analysis/tags';
import type { OpportunityRow } from '@/lib/types';
import { patternGrid, weekOf } from './season';

const row = (gameId: string, date: number, available: Tag[], missed: Tag[] = []): OpportunityRow =>
  ({ gameId, ply: 10, date, phase: 'middlegame', bad: missed.length > 0, available, missed });

describe('weekOf', () => {
  it('lays out Monday to Sunday of the current week with the days that were played', () => {
    const wed = new Date(2026, 11, 16, 9).getTime(); // a Wednesday
    const week = weekOf(wed, [{ day: '2026-12-14', rounds: [{ pts: 1, ms: 5000 }] }, { day: '2026-12-07', rounds: [{ pts: 0, ms: 1000 }] }],
      [{ day: '2026-12-14', ms: 300_000 }, { day: '2026-12-15', ms: 15 * 60_000 + 59_000 }, { day: '2026-12-16', ms: 59_000 }]);
    expect(week.map((r) => r.day)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(week[0].rounds).toHaveLength(1);
    expect(week.slice(1).every((r) => r.rounds.length === 0)).toBe(true); // last week's row stays out
    expect(week.map((r) => r.min)).toEqual([5, 15, 0, 0, 0, 0, 0]); // whole minutes, as the Plan page shows them (462)
  });
  it('puts a Sunday at the end of its own week', () => {
    expect(weekOf(new Date(2026, 11, 20, 23).getTime(), [], [])[6].day).toBe('2026-12-20');
  });
});

describe('patternGrid', () => {
  it('marks each game 1 handled, 0 missed or blank, oldest first, over games where a shown pattern came up', () => {
    const opps = [
      row('a', 1, ['missed_fork'], ['missed_fork']),
      row('b', 2, ['missed_fork', 'back_rank']),
      row('b', 2, ['back_rank'], ['back_rank']), // the same game: missed once is missed
      row('c', 3, ['hung_piece']), // no shown pattern: no column
    ];
    expect(patternGrid(opps, ['missed_fork', 'back_rank'])).toEqual({
      games: [{ id: 'a', date: 1 }, { id: 'b', date: 2 }],
      rows: [{ tag: 'missed_fork', cells: [0, 1] }, { tag: 'back_rank', cells: [undefined, 0] }],
    });
  });
  it('keeps the newest n games', () => {
    const opps = Array.from({ length: 12 }, (_, i) => row(`g${i}`, i, ['missed_pin']));
    expect(patternGrid(opps, ['missed_pin'], 3).games.map((g) => g.id)).toEqual(['g9', 'g10', 'g11']);
  });
  it('says which games are undated, oldest of all', () => {
    const opps = [row('d', 5, ['missed_pin']), { ...row('u', 9, ['missed_pin']), undated: true as const }];
    expect(patternGrid(opps, ['missed_pin']).games).toEqual([{ id: 'u', date: 9, undated: true }, { id: 'd', date: 5 }]);
  });
});
