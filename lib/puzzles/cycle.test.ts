import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { Puzzle } from './data';
import { after, away, boardMs, current, drawSet, loadSet, makeSet, nextCycle, order, parseSet, record, results, rng, saveProgress, saveSet, target, visibility } from './cycle';

// moves[0] is the setup move, so `yours` own moves need 1 + 2 * yours - 1 entries
const pz = (id: string, yours = 2): Puzzle => ({ id, fen: '8/8/8/8/8/8/8/8 w - - 0 1', moves: Array.from({ length: 2 * yours }, () => 'a1a2'), rating: 1500, themes: [] });

describe('drawSet', () => {
  it('takes multi-move lines first, then unseen ones, never more than the size', () => {
    const near = [pz('short', 1), pz('long1'), pz('seen')];
    const far = [pz('long2'), pz('long3', 3)];
    const set = drawSet([near, far], 4, 2, new Set(['seen']), rng(1));
    expect(set).toHaveLength(4);
    expect(new Set(set.slice(0, 3).map((p) => p.id))).toEqual(new Set(['long1', 'long2', 'long3']));
    expect(set[3].id).toBe('seen'); // a long one seen before beats a short one
  });
  it('gives what there is when the shards run short', () => {
    expect(drawSet([[pz('a'), pz('b', 1)]], 25, 2, new Set(), rng(2)).map((p) => p.id)).toEqual(['a', 'b']);
  });
});

describe('order', () => {
  const s = makeSet(Array.from({ length: 25 }, (_, i) => pz(`p${i}`)), 1_700_000_000_000);
  it('is the same for a cycle on every call, holds every puzzle once, and differs between cycles', () => {
    expect(order(s, 1).map((p) => p.id)).toEqual(order(s, 1).map((p) => p.id));
    expect(new Set(order(s, 2).map((p) => p.id)).size).toBe(25);
    expect(order(s, 2).map((p) => p.id)).not.toEqual(order(s, 1).map((p) => p.id));
  });
});

describe('cycles', () => {
  it('records time and first-try solves, finishes the cycle on the last puzzle, then compares cycles and halves the target', () => {
    let s = makeSet([pz('a'), pz('b')], 0);
    expect(target(s)).toBeUndefined();
    s = record(s, true, 60_000, 1);
    expect(current(s)).toEqual({ startedAt: 0, ms: 60_000, solved: 1, done: 1 });
    expect(nextCycle(s, 2)).toBe(s); // not finished yet
    s = record(s, false, 40_000, 3);
    expect(current(s).finishedAt).toBe(3);
    expect(record(s, true, 1, 4)).toBe(s); // a finished cycle takes no more
    expect(target(s)).toEqual({ of: 1, ms: 50_000 });

    s = nextCycle(s, 10);
    expect(current(s)).toEqual({ startedAt: 10, ms: 0, solved: 0, done: 0 });
    expect(results(s)).toHaveLength(1); // the open cycle isn't listed
    s = record(record(s, true, 30_000, 11), true, 45_000, 12);
    expect(results(s)).toEqual([
      { n: 1, ms: 100_000, solved: 1, total: 2 },
      { n: 2, ms: 75_000, solved: 2, total: 2, change: -0.25, gained: 1 },
    ]);
    expect(target(s)).toEqual({ of: 2, ms: 37_500 });
    expect(s.at).toBe(12); // the last change, for sync
  });
});

describe('time away', () => {
  it('counts the time the page was hidden, resumes when shown, and takes it off the board time', () => {
    let a = away(false, 0);
    a = visibility(a, true, 10);
    a = visibility(a, true, 15); // a second hide changes nothing
    a = visibility(a, false, 40);
    expect(a).toEqual({ ms: 30, since: null });
    expect(boardMs(100, a, 50)).toBe(70);
    a = visibility(a, true, 60); // still hidden when the answer comes
    expect(boardMs(100, a, 80)).toBe(50);
    expect(boardMs(10, away(true, 0), 500)).toBe(0); // never below zero
  });
});

describe('storage', () => {
  it('round-trips the set and drops rows of the wrong shape', async () => {
    const s = record(makeSet([pz('a'), pz('b')], 5), true, 1000, 6);
    await saveSet(s);
    expect(await loadSet()).toEqual(s);
    expect(parseSet({ startedAt: 1, puzzles: [], cycles: [] })).toBeUndefined();
    expect(parseSet({ ...s, cycles: [{ ...current(s), done: 3 }] })).toBeUndefined();
    expect(parseSet('x')).toBeUndefined();
    const { at: _at, ...old } = s; // written before rows carried a time
    void _at;
    expect(parseSet(old)).toEqual(old);
    expect(parseSet({ ...s, at: 'x' })).toBeUndefined();
  });
  it('two tabs: a tab that is behind never puts the other one\'s progress back', async () => {
    const s = makeSet([pz('a'), pz('b'), pz('c')], 5);
    await saveSet(s);
    const one = record(s, true, 1000, 6), two = record(one, true, 1000, 7);
    expect(await saveProgress(one)).toEqual(one);
    expect(await saveProgress(two)).toEqual(two);
    expect(await saveProgress(record(s, false, 500, 8))).toEqual(two); // the other tab, still on the first puzzle
    expect(await loadSet()).toEqual(two);
    const over = record(two, true, 1000, 9), second = record(nextCycle(over, 10), true, 100, 11);
    await saveProgress(second);
    expect(await saveProgress(over)).toEqual(second);
    // a set drawn in the other tab replaces this one for good
    const drawn = makeSet([pz('d')], 4);
    await saveSet(drawn);
    expect(await saveProgress(record(second, true, 1, 12))).toEqual(drawn);
  });
});

it('a new set keeps what was played on the ones before it, for the report', () => {
  const first = nextCycle(record(record(makeSet([pz('a'), pz('b')], 5), true, 1000, 6), false, 1000, 7), 8);
  const second = after(first, makeSet([pz('c')], 20));
  expect(second.past).toMatchObject([{ done: 2, solved: 1, finishedAt: 7 }]); // the empty cycle that was next is no training
  const third = after(record(record(second, true, 500, 21), true, 500, 22), makeSet([pz('d')], 30));
  expect(third.past?.map((c) => c.done)).toEqual([2, 1]);
  expect(parseSet(third)).toEqual(third);
  expect(after(undefined, makeSet([pz('d')], 30)).past).toBeUndefined();
});
