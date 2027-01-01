import { describe, expect, it } from 'vitest';
import { BUDGETS, type Budget } from '@/lib/settings';
import type { OpportunityRow } from '@/lib/types';
import { isOver, lengthMs, partAt, partCount, partsOf, type Known } from './run';

const MIN = 60_000, NOW = Date.UTC(2026, 11, 29);
/** A player who needs `pace` for each position, from the first to the one the clock runs out on. */
function play(minutes: Budget, pace: number, extra = 0) {
  const c = { minutes, extra }, parts = partCount(minutes), met: number[] = [];
  let ms = 0;
  while (!isOver(ms, c)) { met.push(partAt(ms, c, parts)); ms += pace; }
  return { ms, met, over: ms - lengthMs(c) };
}

describe('a session by the clock', () => {
  it('ends within one position of the minutes chosen, at any pace', () => {
    for (const m of BUDGETS) for (const s of [20, 40, 90]) {
      const { over, met } = play(m, s * 1000);
      expect(over, `${m} min at ${s} s`).toBeGreaterThanOrEqual(0);
      expect(over, `${m} min at ${s} s`).toBeLessThan(s * 1000);
      expect(new Set(met), `${m} min at ${s} s: every part comes`).toEqual(new Set(Array.from({ length: partCount(m) }, (_, i) => i)));
      expect(met).toEqual([...met].sort());
    }
  });
  it('gives each part the same share', () => {
    const c = { minutes: 30 as Budget, extra: 0 };
    expect([0, 9.9, 10, 19.9, 20, 29.9].map((m) => partAt(m * MIN, c, 3))).toEqual([0, 0, 1, 1, 2, 2]);
  });
  it('starts over with the first part when 5 minutes are added', () => {
    const c = { minutes: 15 as Budget, extra: 10 };
    expect([14, 15, 19, 20, 24].map((m) => partAt(m * MIN, c, 2))).toEqual([1, 0, 0, 1, 1]);
    expect(play(15, 40_000, 5).over).toBeLessThan(40_000);
  });
});

const opp = (o: Partial<OpportunityRow>): OpportunityRow => ({ gameId: 'g', ply: 1, date: NOW - 86_400_000, phase: 'middlegame', bad: false, available: [], missed: [], ...o });
const known = (k: Partial<Known>): Known => ({ games: true, opps: [], due: { own: 0, missed: 0, lines: 0 }, tags: [], ...k });
const kinds = (k: Partial<Known>) => partsOf(known(k), NOW).map((p) => p.kind);

describe('the parts of a session', () => {
  const full = known({ due: { own: 6, missed: 2, lines: 2, left: 6 }, tags: ['hung_piece', 'missed_fork', 'missed_pin'],
    opps: [opp({ missed: ['missed_fork'] }), opp({ missed: ['missed_fork'], date: NOW - 90 * 86_400_000 }), opp({ bad: true, endgame: 'rook', spentMs: 3000 }), opp({ bad: true, spentMs: 60_000 })] });
  it('says why from your games, and counts only what they show', () => {
    expect(partsOf(full, NOW).map((p) => [p.kind, p.why.key, p.why.vars?.count])).toEqual([
      ['mistakes', 'plan.why.own', 6], ['pattern', 'plan.why.missed.month', 1], ['opening', 'plan.why.left', 2],
      ['ending', 'plan.why.ending.month', 1], ['think', 'plan.why.hasty.month', 1]]);
  });
  it('counts all your games when the last month shows nothing', () => {
    expect(partsOf(known({ tags: ['missed_fork'], opps: [opp({ missed: ['missed_fork'], date: NOW - 90 * 86_400_000 })] }), NOW)[0].why)
      .toEqual({ key: 'plan.why.missed.all', vars: { count: 1 } });
  });
  it('still has parts with little known', () => {
    expect(kinds({})).toEqual(['level', 'memory', 'think', 'ending', 'pattern']); // always five: an hour has a part for each
    expect(kinds({ tags: ['missed_fork', 'missed_pin', 'missed_skewer'] })).toEqual(['pattern', 'pattern', 'level', 'memory', 'think']);
    expect(kinds({ games: false })).toEqual(['level', 'pattern', 'ending', 'memory', 'think']);
  });
  it('puts openings first before a tournament', () => {
    expect(partsOf({ ...full, event: true }, NOW).map((p) => p.kind)).toEqual(['opening', 'mistakes', 'pattern', 'ending', 'think']);
  });
});
