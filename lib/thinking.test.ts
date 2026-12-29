import { describe, expect, it } from 'vitest';
import { State } from 'ts-fsrs';
import type { AttemptRow } from '@/lib/types';
import type { Cards, EndgameCard } from '@/lib/endgames/progress';
import { SYLLABUS } from '@/lib/endgames/syllabus';
import { calcSplit, endgameLearned, thinkingRows, WINDOW_MS } from './thinking';

const DAY = 864e5;
const now = new Date(2026, 10, 28, 12).getTime();
const a = (mode: AttemptRow['mode'], daysAgo: number, x: Partial<AttemptRow> = {}): AttemptRow =>
  ({ puzzleId: `${mode}-${daysAgo}`, mode, solved: false, timeMs: 1000, at: now - daysAgo * DAY, ...x });
const many = (n: number, f: (i: number) => AttemptRow) => Array.from({ length: n }, (_, i) => f(i));

describe('thinkingRows', () => {
  it('hides drills with no attempts and keeps the drill order', () => {
    expect(thinkingRows([a('rated', 1), a('judge', 1)], now)).toEqual([]);
    const rows = thinkingRows([a('compare', 1, { solved: true }), a('threat', 2, { solved: true })], now);
    expect(rows.map((r) => r.drill)).toEqual(['threat', 'compare']);
    expect(rows[0]).toMatchObject({ total: 1, recent: { n: 1, pct: 100 }, before: { n: 0 }, change: undefined });
  });

  it('splits at 30 and 60 days; older attempts count only in the total', () => {
    const xs = [a('threat', 29, { solved: true }), a('threat', 30), a('threat', 59, { solved: true }), a('threat', 61, { solved: true })];
    const [r] = thinkingRows(xs, now);
    expect(r.total).toBe(4);
    expect(r.recent).toEqual({ n: 1, pct: 100 });
    expect(r.before).toEqual({ n: 2, pct: 50 });
    expect(thinkingRows([a('threat', 0, { at: now - WINDOW_MS })], now)[0].before.n).toBe(1);
  });

  it('scores each drill its own way', () => {
    const rows = thinkingRows([
      a('positional', 1, { credit: 0.5 }), a('positional', 2, { credit: 1 }),
      a('defence', 1, { credit: 1 }), a('defence', 2, { credit: 0.5 }), // held only counts a full hold
      a('deep', 1, { points: 3, maxPoints: 4 }), a('deep', 2, { points: 0, maxPoints: 4 }),
      a('clock', 1, { solved: true, budgetMs: 5000 }), a('clock', 2, { budgetMs: 5000 }),
    ], now);
    expect(Object.fromEntries(rows.map((r) => [r.drill, r.recent.pct]))).toEqual({ positional: 75, defence: 50, deep: 38, clock: 50 });
  });

  it('marks a change only when both windows have five attempts', () => {
    const recent = many(5, (i) => a('threat', 1 + i, { solved: i < 4 }));
    const before = (solved: number) => many(5, (i) => a('threat', 31 + i, { solved: i < solved }));
    expect(thinkingRows([...recent, ...before(2)], now)[0].change).toBe('up');
    expect(thinkingRows([...recent, ...before(5)], now)[0].change).toBe('down');
    expect(thinkingRows([...recent, ...before(4)], now)[0].change).toBe('same');
    expect(thinkingRows([...recent, ...before(2).slice(1)], now)[0].change).toBeUndefined();
    expect(thinkingRows([...recent.slice(1), ...before(2)], now)[0].change).toBeUndefined();
  });

  it('compares no clock round with one from the old, harder drill', () => {
    const recent = many(5, (i) => a('clock', 1 + i, { solved: true }));
    const before = (x: Partial<AttemptRow>) => many(5, (i) => a('clock', 31 + i, x));
    expect(thinkingRows([...recent, ...before({})], now)[0].change).toBe('up');
    expect(thinkingRows([...recent, ...before({ budgetMs: 9000 })], now)[0].change).toBeUndefined();
  });
});

describe('endgameLearned', () => {
  const card = (state: State, due: number): EndgameCard =>
    ({ due, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 2, lapses: 0, state } as EndgameCard);

  it('undefined before the first position', () => expect(endgameLearned({}, now)).toBeUndefined());

  it('counts learned positions like the endgames page: in review and not yet due', () => {
    const [p1, p2, p3] = SYLLABUS;
    const cards: Cards = { [p1.id]: card(State.Review, now + DAY), [p2.id]: card(State.Review, now - DAY), [p3.id]: card(State.Learning, now + DAY) };
    expect(endgameLearned(cards, now)).toEqual({ started: 3, learned: 1, total: SYLLABUS.length });
  });
});

describe('calcSplit', () => {
  it('splits solves by calculation mode, leaving out the drills without one', () => {
    expect(calcSplit([a('rated', 1, { solved: true }), a('rated', 1), a('rated', 1, { solved: true, calc: true }), a('judge', 1, { solved: true }),
      a('repertoire', 1, { calc: true }), a('mistakes', 1, { calc: true })])).toEqual({ board: { solved: 1, n: 2 }, calc: { solved: 1, n: 2 } });
  });
  it('counts board solves made before the first calculated one', () => {
    // two rated puzzles solved with the board, then one in calculation mode
    expect(calcSplit([a('rated', 3, { solved: true }), a('rated', 2, { solved: true }), a('rated', 1, { solved: true, calc: true })]))
      .toEqual({ board: { solved: 2, n: 2 }, calc: { solved: 1, n: 1 } });
  });
});
