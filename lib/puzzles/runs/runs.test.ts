import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ladder, startRating } from './ladder';
import { stormStart, stormEvent, remainingMs, STORM_MS } from './storm';
import { ghostAt, pickGhost } from './ghost';
import { saveRun, bestRun, ghostRun } from './store';
import type { PuzzleRunRow } from '@/lib/types';

const row = (mode: PuzzleRunRow['mode'], score: number, at: number): Omit<PuzzleRunRow, 'id'> => ({ mode, score, misses: 0, combo: score, solves: [], at, durationMs: 1 });

describe('ladder', () => {
  it('climbs 50 per puzzle, capped at 3000', () => {
    expect(ladder(800, 0)).toBe(800);
    expect(ladder(800, 3)).toBe(950);
    expect(ladder(2900, 10)).toBe(3000);
  });
  it('start ratings', () => {
    expect(startRating('streak', 1500)).toBe(1200);
    expect(startRating('storm', 1000)).toBe(600);
    expect(startRating('race', 1234)).toBe(700);
  });
});

describe('storm', () => {
  const ev = (s: ReturnType<typeof stormStart>, type: 'solve' | 'miss' | 'tick', now: number) => stormEvent(s, { type, now });
  it('starts at 180s', () => expect(remainingMs(stormStart(0), 0)).toBe(STORM_MS));
  it('solve adds 3s', () => {
    const s = ev(stormStart(0), 'solve', 10_000);
    expect(s.deadline).toBe(183_000);
    expect(remainingMs(s, 10_000)).toBe(173_000);
  });
  it('bonus is capped at 180s remaining', () => expect(ev(stormStart(0), 'solve', 1_000).deadline).toBe(181_000));
  it('miss takes 10s', () => expect(ev(stormStart(0), 'miss', 0).deadline).toBe(170_000));
  it('tick past the deadline ends it', () => {
    expect(ev(stormStart(0), 'tick', 179_999).over).toBe(false);
    expect(ev(stormStart(0), 'tick', 180_000).over).toBe(true);
  });
  it('a miss that empties the clock ends it', () => {
    const s = ev(stormStart(0), 'miss', 175_000);
    expect(s.over).toBe(true);
    expect(remainingMs(s, 175_000)).toBe(0);
  });
  it('ignores events after over', () => {
    const o = ev(stormStart(0), 'tick', 200_000);
    expect(ev(o, 'solve', 200_001)).toBe(o);
    expect(ev(o, 'miss', 200_002)).toBe(o);
    expect(ev(stormStart(0), 'solve', 181_000).over).toBe(true);
  });
  it('tracks combo and solve times', () => {
    let s = stormStart(1000);
    s = ev(s, 'solve', 2000);
    s = ev(s, 'solve', 3000);
    s = ev(s, 'miss', 4000);
    s = ev(s, 'solve', 5000);
    expect([s.solved, s.misses, s.combo, s.bestCombo, s.solves]).toEqual([3, 1, 1, 2, [1000, 2000, 4000]]);
  });
});

describe('ghost', () => {
  it('counts solves at or before t', () => {
    expect(ghostAt([1000, 5000, 9000], 5000)).toBe(2);
    expect(ghostAt([], 99)).toBe(0);
    expect(ghostAt([9000, 1000], 2000)).toBe(1);
  });
  it('pickGhost: higher score, then earlier, ignores streak', () => {
    const r = (mode: PuzzleRunRow['mode'], score: number, at: number) => ({ ...row(mode, score, at), id: at });
    expect(pickGhost([r('streak', 99, 1), r('storm', 5, 2), r('race', 7, 4), r('storm', 7, 3)])!.at).toBe(3);
    expect(pickGhost([r('streak', 9, 1)])).toBeUndefined();
  });
});

describe('store', () => {
  it('bestRun and ghostRun', async () => {
    expect(await bestRun('streak')).toBeUndefined();
    for (const [s, at] of [[3, 1], [7, 2], [7, 3]]) await saveRun(row('streak', s, at));
    expect((await bestRun('streak'))!.at).toBe(2);
    expect(await ghostRun()).toBeUndefined();
    await saveRun(row('race', 4, 9));
    expect((await ghostRun())!.score).toBe(4);
  });
});
