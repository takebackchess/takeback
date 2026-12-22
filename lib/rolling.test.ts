import { expect, it } from 'vitest';
import { blocks, rolling, WINDOW } from './rolling';
import { wilson } from '@/lib/rates';
import type { OpportunityRow } from '@/lib/types';

const DAY = 864e5;
const row = (game: number, missed: boolean, tag = 'missed_fork', extra: Partial<OpportunityRow> = {}): OpportunityRow =>
  ({ gameId: `g${game}`, ply: 1, date: game * DAY, phase: 'middlegame', bad: missed, available: [tag], missed: missed ? [tag] : [], ...extra }) as OpportunityRow;

it('is the miss rate over each run of 20 games with a chance, from the 20th on, with its range', () => {
  expect(WINDOW).toBe(20);
  // 30 games: missed in the first 10, found in the rest
  const opps = Array.from({ length: 30 }, (_, i) => row(i + 1, i < 10));
  const pts = rolling(opps, 'missed_fork');
  expect(pts.map((p) => p.game)).toEqual(Array.from({ length: 11 }, (_, i) => 20 + i));
  expect(pts.map((p) => p.rate.missed)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  expect(pts.every((p) => p.rate.available === 20)).toBe(true);
  expect(pts[0]).toMatchObject({ date: 20 * DAY, range: wilson({ missed: 10, available: 20 }) });
  expect(pts[0].range[0]).toBeLessThan(0.5);
  expect(pts[0].range[1]).toBeGreaterThan(0.5);
});

it('counts a game once however often the pattern came up in it, and skips games without it or a date', () => {
  const opps = [
    ...Array.from({ length: 20 }, (_, i) => row(i + 1, i === 0)),
    { ...row(1, false), ply: 9 }, // a second chance in game 1, found: still one game, missed once
    row(21, true, 'hung_piece'), // another pattern
    row(22, true, 'missed_fork', { undated: true }),
  ];
  expect(rolling(opps, 'missed_fork').map((p) => [p.game, p.rate.missed])).toEqual([[20, 1]]);
});

it('draws nothing below 20 games with the pattern', () => {
  expect(rolling(Array.from({ length: 19 }, (_, i) => row(i + 1, true)), 'missed_fork')).toEqual([]);
  expect(rolling([], 'missed_fork')).toEqual([]);
});

it('the table takes blocks that do not overlap, back from the newest', () => {
  const pts = rolling(Array.from({ length: 65 }, (_, i) => row(i + 1, i % 2 === 0)), 'missed_fork');
  expect(blocks(pts).map((p) => p.game)).toEqual([65, 45, 25]);
});
