import { describe, expect, it } from 'vitest';
import type { AttemptRow } from '@/lib/types';
import { DEFAULT_MS, fitBudget, LONG_SELF_MS, longSelfMs, paceMs, sessionEstimate } from './estimate';
import type { PlanItem } from './plan';

const att = (mode: AttemptRow['mode'], timeMs: number, at = 0) => ({ puzzleId: 'p', mode, solved: true, timeMs, at }) as AttemptRow;
const item = (kind: PlanItem['kind'], target: number): PlanItem => ({ kind, target, href: '/' });
const none = { targeted: 0, rated: 0, review: 0, repertoire: 0, selfreview: 0, prep: 0, check: 0, memory: 0, threat: 0, positional: 0, defence: 0, deep: 0, clock: 0 };
const due = { cards: 0, lines: 0, playouts: 0, critical: 0, endgames: 0, pending: 0 };

describe('paceMs', () => {
  it('uses defaults without history, and for memory always', () => {
    expect(paceMs([])).toEqual(DEFAULT_MS);
    expect(paceMs([att('targeted', 5000), att('targeted', 5000)]).targeted).toBe(DEFAULT_MS.targeted); // too few
  });
  it('takes the median of the newest attempts in the mode', () => {
    const p = paceMs([att('targeted', 10_000), att('targeted', 20_000), att('targeted', 900_000), att('mistakes', 30_000), att('mistakes', 40_000), att('mistakes', 50_000), att('mistakes', 0)]);
    expect(p.targeted).toBe(20_000); // one idle attempt doesn't drag it up
    expect(p.review).toBe(40_000); // nothing due: a mistake card's pace; zero times are left out
    expect(p.rated).toBe(DEFAULT_MS.rated);
  });
  it("paces the due-today row by each due kind's own pace, weighted by how many are due (U11)", () => {
    expect(paceMs([], { ...due, cards: 2, lines: 4, critical: 1, playouts: 1, endgames: 1, pending: 9 }).review)
      .toBe((2 * 75_000 + 4 * 30_000 + 120_000 + 2 * 180_000) / 9);
    const lines = [20_000, 20_000, 20_000].map((ms) => att('repertoire', ms));
    expect(paceMs(lines, { ...due, lines: 10 }).review).toBe(20_000);
    expect(paceMs(lines).repertoire).toBe(20_000);
    expect(paceMs([], { ...due, endgames: 3 }).review).toBe(180_000);
  });
  it('paces the thinking drills by their own attempts, from three up; self-review always by default', () => {
    expect(DEFAULT_MS).toMatchObject({ threat: 45_000, positional: 90_000, defence: 90_000, deep: 720_000, selfreview: 600_000, repertoire: 30_000 });
    const p = paceMs([att('deep', 300_000), att('deep', 600_000), att('deep', 400_000), att('threat', 20_000), att('threat', 30_000)]);
    expect(p.deep).toBe(400_000);
    expect(p.threat).toBe(DEFAULT_MS.threat);
    expect(p.selfreview).toBe(DEFAULT_MS.selfreview);
  });
  it('only the 20 newest count', () => {
    const old = Array.from({ length: 30 }, (_, i) => att('rated', 100_000, i));
    const fresh = Array.from({ length: 20 }, (_, i) => att('rated', 10_000, 100 + i));
    expect(paceMs([...old, ...fresh]).rated).toBe(10_000);
  });
});

describe('sessionEstimate', () => {
  it('gives whole minutes per row, at least one until done, and their sum as the total', () => {
    const items = [item('targeted', 10), item('review', 1), item('repertoire', 1), item('memory', 1)];
    const e = sessionEstimate(items, { ...none, targeted: 4, memory: 1 }, DEFAULT_MS);
    expect(e.left).toEqual({ targeted: 6, review: 1 /* 75 s */, repertoire: 1 /* 30 s */, memory: 0 });
    expect(e.total).toBe(8);
    expect(sessionEstimate([item('deep', 1), item('review', 2)], none, DEFAULT_MS)).toEqual({ left: { deep: 12, review: 3 }, total: 15 });
  });
});

describe('fitBudget', () => {
  const pace = { ...DEFAULT_MS, targeted: 60_000, review: 60_000, memory: 180_000 };
  it('shrinks from the least valuable row, dropping it at zero', () => {
    expect(fitBudget([item('targeted', 10), item('review', 10), item('memory', 1)], pace, 15 * 60_000).map((i) => [i.kind, i.target]))
      .toEqual([['targeted', 10], ['review', 5]]);
  });
  it('keeps one unit of the first row, and never touches a fixed one', () => {
    expect(fitBudget([item('deep', 2), item('memory', 1)], DEFAULT_MS, 60_000, (i) => i.kind === 'memory').map((i) => [i.kind, i.target]))
      .toEqual([['deep', 1], ['memory', 1]]);
  });
  it('shrinks the due-today row but never drops it', () => {
    expect(fitBudget([item('deep', 1), item('review', 10), item('memory', 1)], DEFAULT_MS, 12 * 60_000).map((i) => [i.kind, i.target]))
      .toEqual([['deep', 1], ['review', 1]]);
  });
  it('leaves a plan that fits as it is', () => {
    const items = [item('targeted', 5)];
    expect(fitBudget(items, pace, 30 * 60_000)).toEqual(items);
  });
  it('shrinks the repertoire row but never drops it', () => {
    expect(fitBudget([item('prep', 1), item('repertoire', 10), item('review', 4)], DEFAULT_MS, 11 * 60_000).map((i) => [i.kind, i.target]))
      .toEqual([['prep', 1], ['repertoire', 1], ['review', 1]]);
  });
});

describe('longSelfMs (V18)', () => {
  it('is about a minute a move, 20 to 60 minutes, and 40 when the length is unknown', () => {
    expect([0, 20, 70, 81, 200].map((plies) => longSelfMs(plies) / 60_000)).toEqual([40, 20, 35, 41, 60]);
    expect(LONG_SELF_MS).toBe(40 * 60_000);
  });
});
