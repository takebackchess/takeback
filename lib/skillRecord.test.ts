import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Tag } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { withLeads } from '@/lib/plan/drills';
import { measured } from '@/lib/rates';
import type { AttemptRow, OpportunityRow } from '@/lib/types';
import { thinkingOrder } from '@/lib/plan/drills';
import { dayKey } from '@/lib/plan/day';
import { leadDrills, loadTargets, reasonSteer, trainingForm } from './skillRecord';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const NOW = at(13);
const tries = (mode: AttemptRow['mode'], solved: boolean[], t = at(1), more: Partial<AttemptRow> = {}) =>
  solved.map((s, i) => ({ puzzleId: `${mode}${i}`, mode, solved: s, timeMs: 1, at: t + i, ...more }) as AttemptRow);
const games = (tag: Tag, missed: number, of: number): OpportunityRow[] => Array.from({ length: of }, (_, i) => {
  let gameId = `${tag}${i}`; while (measured(gameId)) gameId += '~';
  return { gameId, ply: 1, date: at(1), phase: 'middlegame', bad: i < missed, available: [tag], missed: i < missed ? [tag] : [] };
});
const F = false, T = true;

describe('leadDrills', () => {
  it('a target trained in a drill leads, with the games behind it', () => {
    expect(leadDrills(['missed_fork', 'defence'], games('defence', 6, 14), [], NOW)).toEqual([{ drill: 'defence', why: { tag: 'defence', missed: 6, of: 14 } }]);
  });
  it('a drill you miss at least half of leads after the targets, the worst first', () => {
    const recent = [...tries('positional', [F, F, F, T, T]), ...tries('deep', [F, F, F, F, T]), ...tries('threat', [F, T, T, T, T])];
    expect(leadDrills(['time_trouble'], games('time_trouble', 3, 12), recent, NOW).map((l) => l.drill)).toEqual(['clock', 'deep', 'positional']);
    expect(leadDrills([], [], recent, NOW)[0].why).toEqual({ missed: 4, of: 5 });
  });
  it('says nothing from fewer than five tries, and reads only the newest ten', () => {
    expect(leadDrills([], [], tries('defence', [F, F, F, F]), NOW)).toEqual([]);
    const better = [...tries('defence', Array(10).fill(F), at(1)), ...tries('defence', Array(10).fill(T), at(5))];
    expect(leadDrills([], [], better, NOW)).toEqual([]);
  });
  it('a reason you gave several times for your own mistakes leads its drill the next day, and says so', () => {
    const tomorrow = at(14), order = thinkingOrder(dayKey(tomorrow));
    expect(order[0]).not.toBe('threat'); // the rotation alone would not open with it
    const leads = leadDrills([], [], [], tomorrow, ['reply', 'idea', 'reply', 'judged', 'reply']);
    expect(leads).toEqual([{ drill: 'threat', why: { reason: 'reply', missed: 3, of: 5 } }]);
    expect(withLeads(order, leads.map((l) => l.drill), false)[0]).toBe('threat');
    expect(leadDrills([], [], [], tomorrow, ['reply', 'reply'])).toEqual([]); // twice is not several
    expect(leadDrills([], [], [], tomorrow, ['judged', 'judged', 'judged', 'idea', 'idea', 'idea'])).toEqual([]); // no drill of theirs in the plan
    // the games' own evidence still comes first, and the most said reason before the next
    expect(leadDrills(['defence'], games('defence', 6, 14), [], tomorrow, ['reply', 'reply', 'reply', 'early', 'early', 'early', 'early']).map((l) => l.drill)).toEqual(['defence', 'deep', 'threat']);
    // only the newest ten count
    expect(leadDrills([], [], [], tomorrow, [...Array(10).fill('idea'), 'reply', 'reply', 'reply'])).toEqual([]);
  });
  it('rests a drill worked on both days before, so it never leads a third day in a row', () => {
    const on = (...days: number[]) => days.flatMap((d) => tries('defence', [F, F, F], at(d)));
    expect(leadDrills(['defence'], games('defence', 6, 14), on(11, 12), NOW)).toEqual([]);
    expect(leadDrills(['defence'], games('defence', 6, 14), on(10, 12), NOW)).toHaveLength(1);
  });
});

describe('reasonSteer', () => {
  it('sends each reason to its drills, and "idea" to the lesson on the mistake\'s pattern where one exists', () => {
    expect(reasonSteer('reply').map((s) => s.href)).toEqual(['/puzzles/threat']);
    expect(reasonSteer('judged').map((s) => s.href)).toEqual(['/puzzles/judge', '/puzzles/compare']);
    expect(reasonSteer('early').map((s) => s.href)).toEqual(['/puzzles/deep']);
    expect(reasonSteer('fast').map((s) => s.href)).toEqual(['/puzzles/deep']);
    expect(reasonSteer('idea', ['time_trouble', 'missed_fork', 'hung_piece'])).toEqual([{ href: '/learn/missed_fork', to: 'lesson' }]);
    expect(reasonSteer('idea', ['time_trouble'])).toEqual([]);
    // a lesson that puzzles can fill comes before one from your own games alone, which may have too few positions
    expect(reasonSteer('idea', ['endgame_technique', 'defence'])).toEqual([{ href: '/learn/defence', to: 'lesson' }]);
    expect(reasonSteer('idea', ['conversion', 'wrong_trade'])).toEqual([{ href: '/learn/conversion', to: 'lesson' }]);
  });
});

describe('withLeads', () => {
  it('puts the leads ahead of the rotation, but keeps a deep day deep', () => {
    expect(withLeads(['threat', 'positional', 'defence', 'deep'], ['defence'], false)).toEqual(['defence', 'threat', 'positional', 'deep']);
    expect(withLeads(['deep', 'threat', 'positional', 'defence'], ['clock'], true)).toEqual(['deep', 'clock', 'threat', 'positional', 'defence']);
  });
});

describe('trainingForm', () => {
  it('joins every trainer by pattern: puzzle themes, own drills, and the mistakes behind your cards', () => {
    const attempts = [...tries('targeted', [T, F], at(1), { themes: ['fork'] }), ...tries('defence', [T]), ...tries('mistakes', [F]),
      ...tries('positional', [T], at(1), { tag: 'pawn_break' }), ...tries('judge', [F])];
    expect(trainingForm(attempts, new Map<string, Tag[]>([['mistakes0', ['missed_fork', 'back_rank']]]))).toEqual({
      missed_fork: { missed: 2, available: 3 }, back_rank: { missed: 1, available: 1 },
      defence: { missed: 0, available: 1 }, pawn_break: { missed: 0, available: 1 },
    });
  });
});

describe('loadTargets', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  it('reads the running season, and not one past its end or with an unknown pattern', async () => {
    const opps = [...games('missed_fork', 9, 12), ...games('missed_pin', 3, 12)];
    expect((await loadTargets(opps, NOW)).tags).toEqual(['missed_fork', 'missed_pin']);
    await db.settings.put({ key: 'season', value: { start: 1, end: NOW + 1, tags: ['missed_pin', 'gone'] } });
    expect((await loadTargets(opps, NOW)).tags).toEqual(['missed_pin', 'missed_fork']);
    expect((await loadTargets(opps, NOW + 2)).tags).toEqual(['missed_fork', 'missed_pin']);
  });
});
