import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { State } from 'ts-fsrs';
import { db } from '@/lib/db';
import { SYLLABUS } from './syllabus';
import { loadCards, nextPosition, loadKnown, markKnown, NEW_PER_DAY, queue, recordEndgame, stateOf, testOutcome, testPositions, unmarkKnown, yourEndings, yoursFirst, type Cards, type EndgameCard } from './progress';

const DAY = 86_400_000;
const now = new Date(2026, 10, 28, 12).getTime();

describe('endgame cards', () => {
  beforeEach(() => Promise.all([db.settings.clear(), db.games.clear(), db.opportunities.clear()]));

  it('one settings row per position, merged by key', async () => {
    await recordEndgame('opp-1', true, now);
    await recordEndgame('luc-1', false, now);
    const rows = await db.settings.toArray();
    expect(rows.map((r) => r.key).sort()).toEqual(['endgame:luc-1', 'endgame:opp-1']);
    const cards = await loadCards();
    expect(Object.keys(cards).sort()).toEqual(['luc-1', 'opp-1']);
    expect(cards['opp-1'].due).toBeGreaterThan(cards['luc-1'].due); // a pass waits longer than a fail
    expect(cards['opp-1'].introducedAt).toBe(now);
  });

  it('keeps the first attempt time and ignores rows not shaped like a card', async () => {
    await recordEndgame('opp-1', false, now);
    await recordEndgame('opp-1', true, now + DAY);
    await db.settings.put({ key: 'endgame:junk', value: { nope: 1 } });
    const cards = await loadCards();
    expect(cards['opp-1'].introducedAt).toBe(now);
    expect(cards['opp-1'].reps).toBe(2);
    expect(cards.junk).toBeUndefined();
  });

  it('says new, due, learning or learned', async () => {
    const c = await recordEndgame('opp-1', true, now);
    expect(stateOf(undefined, now)).toBe('new');
    expect(stateOf(c, now)).toBe('learning'); // a first pass: not learned before one on another day
    expect(stateOf({ ...c, reps: 2 }, now)).toBe('learned');
    expect(stateOf({ ...c, reps: 3, state: State.Relearning }, now)).toBe('learning'); // missed last time
    expect(stateOf(c, c.due)).toBe('due');
  });
});

describe('queue', () => {
  const card = (due: number, introducedAt: number) => ({ due, introducedAt } as Cards[string]);
  it('due positions first, most overdue first, then new ones up to the daily cap', () => {
    const cards: Cards = { [SYLLABUS[3].id]: card(now - DAY, now - 9 * DAY), [SYLLABUS[5].id]: card(now - 2 * DAY, now - 9 * DAY), [SYLLABUS[0].id]: card(now + DAY, now - 9 * DAY) };
    const q = queue(cards, now);
    expect(q.slice(0, 2).map((p) => p.id)).toEqual([SYLLABUS[5].id, SYLLABUS[3].id]);
    expect(q.slice(2).map((p) => p.id)).toEqual(SYLLABUS.filter((p) => !cards[p.id]).slice(0, NEW_PER_DAY).map((p) => p.id));
  });
  it('positions first played today use up the new ones', () => {
    const cards: Cards = Object.fromEntries(SYLLABUS.slice(0, 2).map((p) => [p.id, card(now + DAY, now - 1000)]));
    expect(queue(cards, now)).toHaveLength(NEW_PER_DAY - 2);
    const full: Cards = Object.fromEntries(SYLLABUS.slice(0, NEW_PER_DAY + 1).map((p) => [p.id, card(now + DAY, now - 1000)]));
    expect(queue(full, now)).toHaveLength(0);
  });
  it('a chapter tested out of brings no new positions, but its due ones stay', () => {
    const opp = SYLLABUS.find((p) => p.type === 'kp-opposition')!;
    const cards: Cards = { [opp.id]: card(now - DAY, now - 9 * DAY) };
    const q = queue(cards, now, SYLLABUS, NEW_PER_DAY, new Set(['kp-opposition']));
    expect(q[0].id).toBe(opp.id);
    expect(q.slice(1).some((p) => p.type === 'kp-opposition')).toBe(false);
    expect(q).toHaveLength(1 + NEW_PER_DAY);
  });
});

describe('strong level order', () => {
  const kind = (p: (typeof SYLLABUS)[number]) => (p.type.startsWith('kp-') ? 'pawn' : p.type.startsWith('rook-') ? 'rook' : 'other');
  it('the endings your games reach come first, worst against your chances on entry first; the rest keep the syllabus order', () => {
    // pawn endings score more points but lose more than expected on entry: rook endings, entered worse, come second
    const list = yoursFirst(SYLLABUS, { rook: { games: 10, points: 3, vsEntry: 1 }, pawn: { games: 4, points: 3, vsEntry: -1 } });
    expect(kind(list[0])).toBe('pawn');
    expect(list[0].id).toBe(SYLLABUS.find((p) => p.type.startsWith('kp-'))!.id);
    const firstRook = list.findIndex((p) => kind(p) === 'rook');
    expect(list.slice(0, firstRook).every((p) => kind(p) === 'pawn')).toBe(true);
    expect(list.filter((p) => kind(p) === 'pawn').map((p) => p.id)).toEqual(SYLLABUS.filter((p) => kind(p) === 'pawn').map((p) => p.id));
  });
  it('a kind of ending from fewer than 3 games keeps its syllabus place', () => {
    expect(yoursFirst(SYLLABUS, { rook: { games: 2, points: 0, vsEntry: -2 } }).map((p) => p.id)).toEqual(SYLLABUS.map((p) => p.id));
  });
  it('with no endings in your games, the syllabus order', () => {
    expect(yoursFirst(SYLLABUS, {}).map((p) => p.id)).toEqual(SYLLABUS.map((p) => p.id));
  });
});

describe('test out of a chapter', () => {
  beforeEach(() => db.settings.clear());
  it('three positions, one per idea before any mirrored twin', () => {
    const chapter = SYLLABUS.filter((p) => p.type === 'kp-opposition');
    expect(testPositions(chapter).map((p) => p.id)).toEqual(['opp-1', 'opp-2', 'opp-3']);
    const lucena = SYLLABUS.filter((p) => p.type === 'rook-lucena'); // one idea: its positions in order
    expect(testPositions(lucena).map((p) => p.id)).toEqual(lucena.slice(0, 3).map((p) => p.id));
    expect(testPositions(SYLLABUS.filter((p) => p.type === 'queen-vs-rook'))).toHaveLength(1);
  });
  it('past the daily new positions, the next one skips a known chapter', () => {
    const now = Date.now(), played = SYLLABUS.slice(0, NEW_PER_DAY);
    const cards = Object.fromEntries(played.map((p) => [p.id, { introducedAt: now, due: now + 86_400_000 }])) as unknown as Cards;
    const known = new Set([SYLLABUS[NEW_PER_DAY].type]);
    const next = nextPosition(cards, now, played.at(-1)!, NEW_PER_DAY, SYLLABUS, known);
    expect(next).toBeDefined();
    expect(!cards[next!.id] && known.has(next!.type)).toBe(false);
  });
  it('passed only when every position is passed; the first fail ends it', () => {
    expect(testOutcome([], 3)).toBe('going');
    expect(testOutcome([true, true], 3)).toBe('going');
    expect(testOutcome([true, false], 3)).toBe('failed');
    expect(testOutcome([true, true, true], 3)).toBe('passed');
    expect(testOutcome([true], 1)).toBe('passed');
  });
  it('a known chapter is a settings row of its own, apart from the cards', async () => {
    await markKnown('kp-opposition', now);
    await recordEndgame('opp-1', true, now);
    expect([...await loadKnown()]).toEqual(['kp-opposition']);
    expect(Object.keys(await loadCards())).toEqual(['opp-1']);
    // undone: the row stays (sync carries the newer value) and the chapter is no longer known
    await unmarkKnown('kp-opposition', now + 1);
    expect([...await loadKnown()]).toEqual([]);
    expect(await db.settings.get('endgame-known:kp-opposition')).toBeDefined();
  });
});

describe('yourEndings', () => {
  beforeEach(() => Promise.all([db.settings.clear(), db.games.clear(), db.opportunities.clear(), db.moves.clear()]));
  it('counts each game once per kind of ending it reached, with your points and against your win % on entering it', async () => {
    const g = (id: string, userColor: 'white' | 'black', result: '1-0' | '0-1' | '1/2-1/2' | '*') =>
      ({ id, source: 'pgn' as const, white: 'a', black: 'b', userColor, result, date: 1, pgn: '', importedAt: 0, analysis: 'done' as const });
    await db.games.bulkPut([g('a', 'white', '1-0'), g('b', 'black', '1-0'), g('c', 'white', '1/2-1/2'), g('d', 'white', '*')]);
    const o = (gameId: string, ply: number, endgame?: 'rook' | 'pawn') => ({ gameId, ply, date: 1, phase: 'endgame' as const, endgame, bad: false, available: [], missed: [] });
    await db.opportunities.bulkPut([o('a', 60, 'rook'), o('a', 62, 'rook'), o('a', 80, 'pawn'), o('b', 61, 'rook'), o('c', 70, 'pawn'), o('d', 70, 'pawn'), o('c', 20)]);
    // your win % before your first move of each ending: a: rook 80 (not the later 30), pawn 90; b: rook 20; c: pawn 50
    const m = (gameId: string, ply: number, winBefore: number) => ({ gameId, ply, fen: '', san: 'a3', uci: 'a2a3', winBefore });
    await db.moves.bulkPut([m('a', 60, 80), m('a', 62, 30), m('a', 80, 90), m('b', 61, 20), m('c', 70, 50), m('d', 70, 50)]);
    const y = await yourEndings();
    expect(y.rook).toMatchObject({ games: 2, points: 1 });
    expect(y.rook!.vsEntry).toBeCloseTo((1 - 0.8) + (0 - 0.2)); // a won from 80%, b lost from 20%
    expect(y.pawn).toMatchObject({ games: 2, points: 1.5 });
    expect(y.pawn!.vsEntry).toBeCloseTo((1 - 0.9) + (0.5 - 0.5));
  });
});

it('a position passed late in the day is asked from the start of its day, not from that hour (249)', () => {
  const late = new Date(2026, 5, 10, 23, 30).getTime();
  const card = { due: new Date(2026, 5, 14, 23, 30).getTime(), last_review: late, scheduled_days: 4, reps: 3, state: 2 } as EndgameCard;
  expect(stateOf(card, new Date(2026, 5, 13, 23, 59).getTime())).toBe('learned');
  expect(stateOf(card, new Date(2026, 5, 14, 0, 1).getTime())).toBe('due');
  expect(stateOf({ ...card, due: late + 600_000, scheduled_days: 0 }, late)).not.toBe('due'); // answered today: tomorrow at the earliest (415)
});
