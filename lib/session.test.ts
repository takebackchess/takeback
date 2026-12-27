import { describe, expect, it } from 'vitest';
import type { DueItem } from '@/lib/plan/due';
import { clock, itemKey, mergeDone, missedMost, owedOf, paceOf, parseSession, parseWeek, pickSession, points, resumeSession, roundsOf, ruleOf, saveSession, triedKey, withDay, type Done } from './session';

const item = (kind: DueItem['kind'], id: string) => ({ kind, id, at: 0 }) as DueItem;

describe('session', () => {
  it('takes the first positions that play on the board, and leaves the hand-offs', () => {
    const q = [item('cards', 'a'), item('playouts', 'b'), item('critical', 'c'), item('endgames', 'd'), item('lines', 'e')];
    expect(pickSession(q).map((i) => i.id)).toEqual(['a', 'c', 'e']);
    expect(pickSession(q, 2).map((i) => i.id)).toEqual(['a', 'c']);
    expect(pickSession(q, -1)).toEqual([]);
  });

  it('keeps what two open tabs played: the stored tries, then this tab\'s own, each once', () => {
    const d = (key: string, more: Partial<Done> = {}): Done => ({ ms: 1, solved: true, key, ...more });
    const a = [d('cards:1'), d('cards:2', { solved: false, item: item('cards', '2') })];
    expect(mergeDone(a, [d('cards:3')]).map(triedKey)).toEqual(['cards:1', 'cards:2', 'cards:3']);
    expect(mergeDone(a, [d('cards:1', { ms: 9 }), d('cards:2', { retry: true })])).toEqual([...a, d('cards:2', { retry: true })]);
    expect(mergeDone([], a)).toEqual(a);
    expect(owedOf(a).map((o) => o.item.id)).toEqual(['2']);
    expect(owedOf(mergeDone(a, [d('cards:2', { retry: true })]))).toEqual([]);
  });

  it('writes think time as a clock', () => {
    expect(clock(4200)).toBe('0:04');
    expect(clock(92_000)).toBe('1:32');
  });

  it('reads the pace of the game move', () => {
    expect(paceOf(undefined)).toBeUndefined();
    expect(paceOf(4000)).toBe('rushed');
    expect(paceOf(30_000)).toBeUndefined();
    expect(paceOf(90_000)).toBe('long');
  });

  it('makes the rule from the commonest reason, then from a rushed miss', () => {
    expect(ruleOf([{ ms: 1, solved: true }])).toBeUndefined();
    expect(ruleOf([{ ms: 1, solved: false, why: 'reply' }, { ms: 1, solved: false, why: 'unseen' }, { ms: 1, solved: false, why: 'unseen' }])).toBe('unseen');
    expect(ruleOf([{ ms: 1, solved: false, why: 'reply' }, { ms: 1, solved: false, why: 'order' }])).toBe('reply');
    expect(ruleOf([{ ms: 1, solved: false, gameMs: 3000 }])).toBe('rushed');
    expect(ruleOf([{ ms: 1, solved: true, gameMs: 3000 }])).toBeUndefined();
  });

  it('keeps the session for the day only', () => {
    const now = new Date(2026, 11, 12, 10).getTime();
    const done = [{ ms: 5000, solved: true }];
    expect(parseSession(saveSession({ done }, now), now)).toEqual({ done });
    expect(parseSession(saveSession({ done, ended: true }, now), now)).toEqual({ done, ended: true });
    expect(parseSession(saveSession({ done, ended: true }, now), now + 24 * 3600_000)).toEqual({ done: [] });
    expect(parseSession('not json', now)).toEqual({ done: [] });
    expect(parseSession(null, now)).toEqual({ done: [] });
  });

  it('after a reload, never plays a position twice and keeps a retry a retry', () => {
    const [a, b, c, d] = [item('cards', 'a'), item('lines', 'b'), item('cards', 'c'), item('critical', 'd')];
    // a missed, b missed and retried, c found; a and b are still due in the queue
    const done: Done[] = [
      { ms: 1, solved: false, key: itemKey(a), item: a },
      { ms: 1, solved: false, key: itemKey(b), item: b },
      { ms: 1, solved: true, key: itemKey(c) },
      { ms: 1, solved: true, key: itemKey(b), retry: true },
    ];
    const now = new Date(2026, 11, 12, 10).getTime();
    const back = parseSession(saveSession({ done }, now), now).done;
    const { entries, more } = resumeSession(back, [a, b, d, item('playouts', 'e')]);
    expect(entries).toEqual([{ item: d }, { item: a, retry: true }]);
    expect(more).toBe(1); // the hand-off waits beyond the session
    // the retry of a, found: ½; b's retry came in before a's
    expect(roundsOf([...back, { ms: 1, solved: true, key: itemKey(a), retry: true }]).map((r) => r.pts)).toEqual([0.5, 0.5, 1]);
    expect(resumeSession([...back, { ms: 1, solved: false, key: itemKey(a), retry: true }], [a]).entries).toEqual([]);
  });
});

describe('missedMost', () => {
  it('counts first-pass misses by pattern; solved positions and retries count for nothing', () => {
    expect(missedMost([])).toBeUndefined();
    expect(missedMost([{ ms: 1, solved: true, tag: 'fork' }])).toBeUndefined();
    expect(missedMost([
      { ms: 1, solved: false, tag: 'pin' },
      { ms: 1, solved: false, tag: 'fork' },
      { ms: 1, solved: false, tag: 'fork' },
      { ms: 1, solved: false, tag: 'pin', retry: true },
      { ms: 1, solved: false },
    ])).toBe('fork');
  });

  it('scores the rounds as a wall chart does, and keeps the newest days of them', () => {
    const d = (solved: boolean, retry?: true) => ({ ms: 1000, solved, ...(retry && { retry }) });
    const rounds = roundsOf([d(true), d(false), d(false), d(true, true), d(false, true)]);
    expect(rounds.map((r) => r.pts)).toEqual([1, 0.5, 0]);
    expect([0, 0.5, 1, 1.5, 5].map(points)).toEqual(['0', '½', '1', '1½', '5']);
    const week = withDay(withDay([{ day: '2026-12-10', rounds: [] }], { day: '2026-12-12', rounds }), { day: '2026-12-11', rounds: [] }, 2);
    expect(week.map((r) => r.day)).toEqual(['2026-12-11', '2026-12-12']);
    expect(withDay(week, { day: '2026-12-12', rounds: [] })).toHaveLength(2);
    const later = withDay(week, { day: '2026-12-18', rounds: [] }); // the week ends with that day (266)
    expect(later.map((r) => r.day)).toEqual(['2026-12-12', '2026-12-18']);
    expect(parseWeek('nonsense')).toEqual([]);
    expect(parseWeek('[{"day":"2026-12-11","rounds":[null]}]')).toEqual([]); // from a damaged backup
    expect(parseWeek(JSON.stringify(week))).toEqual(week);
  });
});
