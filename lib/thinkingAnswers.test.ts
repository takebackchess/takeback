import { describe, expect, it } from 'vitest';
import type { ClockCell, ClockGroup } from '@/lib/clock';
import type { ThinkingRow } from '@/lib/thinking';
import type { AttemptRow } from '@/lib/types';
import { calcAnswer, candsAnswer, clockAnswer, depthAnswer, drillsAnswer, rushAnswer, selfAnswer, side } from './thinkingAnswers';

const cell = (moves: number, errors: number): ClockCell => ({ moves, errors, totalMs: moves * 1000 });
const group = (moves: number, secs: number): ClockGroup => ({ moves, totalMs: moves * secs * 1000, errors: 0, fastErrors: 0 });

it('side calls a share only when its range allows it: "about half" is narrow and close, a wide range is too few to say', () => {
  expect([side(9, 10), side(1, 10), side(2, 10)]).toEqual(['most', 'few', 'few']);
  expect([side(3, 10), side(5, 10), side(7, 10), side(9, 14)]).toEqual(['unsure', 'unsure', 'unsure', 'unsure']);
  expect([side(10, 20), side(50, 100), side(43, 100), side(560, 1000)]).toEqual(['half', 'half', 'half', 'half']);
  expect([side(70, 100), side(30, 100)]).toEqual(['most', 'few']);
});
it('never says "about half" beside a share under 35% or over 65%, nor "too few" from a hundred tries', () => {
  for (let of = 10; of <= 200; of++) for (let n = 0; n <= of; n++) {
    const s = side(n, of), p = n / of;
    if (s === 'half') expect(Math.abs(p - 0.5)).toBeLessThan(0.15);
    if (s === 'most') expect(p).toBeGreaterThan(0.5);
    if (s === 'few') expect(p).toBeLessThan(0.5);
    if (of >= 100) expect(s).not.toBe('unsure');
  }
});

describe('rushAnswer', () => {
  it('needs twenty moves that mattered', () => {
    expect(rushAnswer({ hardFast: cell(10, 9), hardSlow: cell(9, 0) })).toEqual({ v: 'few', n: 19, need: 20 });
  });
  it('says rushing costs you only on a clear difference', () => {
    expect(rushAnswer({ hardFast: cell(40, 22), hardSlow: cell(60, 15) })).toMatchObject({ v: 'costs', share: 0.4, fast: 0.55, slow: 0.25 });
    expect(rushAnswer({ hardFast: cell(40, 12), hardSlow: cell(60, 16) }).v).toBe('unclear');
    expect(rushAnswer({ hardFast: cell(20, 9), hardSlow: cell(20, 7) }).v).toBe('unclear'); // 45% and 35%: not "as often"
    expect(rushAnswer({ hardFast: cell(400, 120), hardSlow: cell(600, 174) }).v).toBe('even');
    expect(rushAnswer({ hardFast: cell(40, 6), hardSlow: cell(60, 27) }).v).toBe('less');
  });
  it('gives no error rate on a thin kind', () => {
    expect(rushAnswer({ hardFast: cell(5, 5), hardSlow: cell(95, 10) })).toMatchObject({ v: 'seldom', fast: undefined });
    expect(rushAnswer({ hardFast: cell(12, 6), hardSlow: cell(18, 3) }).v).toBe('some');
  });
});

describe('clockAnswer', () => {
  it('needs both kinds, then compares the averages', () => {
    expect(clockAnswer(group(19, 9), group(300, 9))).toMatchObject({ v: 'few', n: 19 });
    expect(clockAnswer(group(100, 30), group(400, 12)).v).toBe('more');
    expect(clockAnswer(group(100, 5), group(400, 12)).v).toBe('less');
    expect(clockAnswer(group(20, 14), group(400, 12)).v).toBe('unsure'); // a sixth longer on 20 moves says nothing yet
    expect(clockAnswer(group(200, 12), group(900, 12)).v).toBe('same');
    expect(clockAnswer(group(9000, 10.4), group(9000, 10)).v).toBe('same'); // clear, but both read 10 s
  });
  it('names the easy positions from half of the clock', () => {
    expect(clockAnswer(group(50, 9), group(50, 9), 0.6)).toMatchObject({ easy: 0.6 });
    expect(clockAnswer(group(50, 9), group(50, 9), 0.4)).not.toHaveProperty('easy');
  });
});

describe('depthAnswer', () => {
  const line = (depth: number, of: number, k = 0): AttemptRow => ({ puzzleId: 'x', mode: 'rated', solved: depth === of, timeMs: 1, at: k, depth, of });
  const many = (n: number, depth: number, of: number) => Array.from({ length: n }, (_, k) => line(depth, of, k));
  it('finds the first move you usually miss and the puzzle length to practise', () => {
    // 30 lines of three: all found two moves, five found the third
    expect(depthAnswer([...many(25, 2, 3), ...many(5, 3, 3)])).toMatchObject({ v: 'depth', depth: 2, next: 'few', train: 3 });
    expect(depthAnswer([...many(15, 2, 3), ...many(15, 3, 3)])).toMatchObject({ depth: 2, next: 'half', train: 3 });
    // 7 of 10 found the third: neither half nor most
    expect(depthAnswer([...many(20, 2, 2), ...many(3, 2, 3), ...many(7, 3, 3)])).toMatchObject({ depth: 2, next: 'unsure', train: 3 });
  });
  it('trains one longer when every length played is found, and never under two moves', () => {
    expect(depthAnswer(many(30, 2, 2))).toMatchObject({ depth: 2, next: undefined, train: 3 });
    expect(depthAnswer(many(30, 0, 3))).toMatchObject({ depth: 0, next: 'few', train: 2 });
    expect(depthAnswer(many(30, 6, 6))).toMatchObject({ depth: 6, train: 5 });
  });
  it('says too few under twenty lines, and leaves a length seen in under ten lines out', () => {
    expect(depthAnswer([...many(19, 1, 2), line(1, 1)])).toMatchObject({ v: 'few', n: 19 });
    expect(depthAnswer([...many(25, 2, 2), ...many(9, 2, 3)])).toMatchObject({ depth: 2, next: undefined, steps: [{ n: 34 }, { n: 34 }] });
  });
});

it('candsAnswer names the kind left off most only when it leads', () => {
  expect(candsAnswer({ judged: 9, listed: 9, kinds: [] }).v).toBe('few');
  expect(candsAnswer({ judged: 40, listed: 30, kinds: [['quiet', 6], ['check', 2]] })).toMatchObject({ v: 'most', kind: 'quiet' });
  expect(candsAnswer({ judged: 40, listed: 8, kinds: [['quiet', 6], ['check', 6]] })).toEqual({ v: 'few_listed', n: 40, share: 0.2 });
  expect([3, 5, 7].map((listed) => candsAnswer({ judged: 10, listed, kinds: [] }).v)).toEqual(['unsure', 'unsure', 'unsure']);
  expect(candsAnswer({ judged: 100, listed: 50, kinds: [] }).v).toBe('half');
});

it('calcAnswer compares only from twenty puzzles each way', () => {
  expect(calcAnswer({ board: { solved: 80, n: 100 }, calc: { solved: 5, n: 12 } })).toEqual({ v: 'few', n: 12, need: 20 });
  expect(calcAnswer({ board: { solved: 80, n: 100 }, calc: { solved: 15, n: 30 } }).v).toBe('cost');
  expect(calcAnswer({ board: { solved: 80, n: 100 }, calc: { solved: 23, n: 30 } }).v).toBe('unsure');
  expect(calcAnswer({ board: { solved: 13, n: 20 }, calc: { solved: 10, n: 20 } }).v).toBe('unsure'); // 65% and 50%: not "about as well"
  expect(calcAnswer({ board: { solved: 160, n: 200 }, calc: { solved: 158, n: 200 } }).v).toBe('same');
  expect(calcAnswer({ board: { solved: 50, n: 100 }, calc: { solved: 75, n: 100 } }).v).toBe('better');
});

it('selfAnswer reads the mistakes you marked', () => {
  expect(selfAnswer({ found: 5, missed: 4 }).v).toBe('few');
  expect([selfAnswer({ found: 15, missed: 5 }).v, selfAnswer({ found: 10, missed: 10 }).v, selfAnswer({ found: 4, missed: 16 }).v]).toEqual(['most', 'half', 'few_found']);
  expect([selfAnswer({ found: 7, missed: 3 }).v, selfAnswer({ found: 9, missed: 5 }).v]).toEqual(['unsure', 'unsure']);
});

it('drillsAnswer names a drill only when it clearly moved', () => {
  const row = (drill: ThinkingRow['drill'], b: [number, number], r: [number, number]): ThinkingRow =>
    ({ drill, total: b[0] + r[0], before: { n: b[0], pct: b[1] }, recent: { n: r[0], pct: r[1] } });
  expect(drillsAnswer([]).v).toBe('none');
  expect(drillsAnswer([row('threat', [5, 40], [5, 80])]).v).toBe('few');
  expect(drillsAnswer([row('threat', [20, 50], [20, 65])]).v).toBe('flat');
  expect(drillsAnswer([row('threat', [25, 40], [25, 84]), row('clock', [25, 80], [25, 30])])).toEqual({ v: 'moved', up: ['threat'], down: ['clock'] });
});
