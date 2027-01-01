import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import type { Tag } from '@/lib/analysis/tags';
import { measured } from '@/lib/rates';
import type { AttemptRow, GameRow, MemoryRunRow, OpportunityRow } from '@/lib/types';
import { dayKey } from './day';
import { SHOWN_KEY } from './tournament';
import { loadPlanData } from './load';
import { makePlan, REVIEW_MAX, rowCap } from './plan';
import { todayProgress, trainingStreak } from './progress';
import { drillWork, ensureStarts, loadStarts } from './starts';
import { DRILLS, type Thinking } from './drills';
import { DEFAULT_MS, sessionEstimate } from './estimate';
import { SYLLABUS } from '@/lib/endgames/syllabus';
import { saveSelf } from '@/lib/review/self';

const at = (d: number, h = 12, m = 0) => new Date(2026, 10, d, h, m).getTime();
const NOW = at(13, 15);
let n = 0;
// games in the selection half (lib/rates.ts measured), which the targets rank on
const sel = (id: string) => { let s = id; for (let k = 0; measured(s); k++) s = `${id}~${k}`; return s; };
const opp = (tag: Tag, missed: boolean, date: number): OpportunityRow =>
  ({ gameId: sel(`g${n++}`), ply: 1, date, phase: 'middlegame', bad: missed, available: [tag], missed: missed ? [tag] : [] });
const many = (tag: Tag, total: number, missed: number, date: number) =>
  Array.from({ length: total }, (_, i) => opp(tag, i < missed, date));
const att = (mode: AttemptRow['mode'], t: number) => ({ puzzleId: 'p', mode, solved: true, at: t }) as unknown as AttemptRow;
const mem = (t: number) => ({ pieces: 4, seconds: 10, source: 'real', accuracy: 1, at: t }) as MemoryRunRow;
const min = (m: number) => m * 60_000;

// a half-hour day, as these tests were written for; never chosen, so nothing counts as the player's own pick
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); await db.settings.put({ key: 'budget', value: 30 }); });

describe('makePlan', () => {
  it('adds one review row for everything due, capped', () => {
    const p = makePlan({ opps: [], review: 12 });
    expect(p.items.map((i) => [i.kind, i.target, i.href])).toEqual([['review', REVIEW_MAX, '/due'], ['memory', 1, '/memory']]);
    const r = todayProgress({ attempts: [att('repertoire', NOW), att('critical', NOW), att('mistakes', NOW), att('critical', NOW - 864e5)], memoryRuns: [], now: NOW, reviews: 2 }, p.items);
    expect(r.done.review).toBe(5); // three puzzles today, plus endgame and play-out reviews
  });
  it('asks for games when there are none', () => {
    const p = makePlan({ opps: [] });
    expect(p.needsGames).toBe(true);
    expect(p.items.map((i) => i.kind)).toEqual(['memory']);
  });
  it('targets the weakest tag', () => {
    const p = makePlan({ opps: many('missed_fork', 12, 5, at(1)) });
    expect(p.tags[0]).toBe('missed_fork');
    expect(p.items[0]).toMatchObject({ kind: 'targeted', target: 10, href: '/puzzles/targeted' });
  });
  it('gives rated puzzles when there are games but no pattern to target yet', () => {
    const p = makePlan({ opps: many('missed_fork', 2, 0, at(1)) });
    expect(p.tags).toEqual([]);
    expect(p.items.map((i) => i.kind)).toEqual(['rated', 'memory']);
    expect(p.items[0]).toMatchObject({ target: 5, href: '/puzzles/rated' });
  });
  it('targets a pattern with a drill of its own without a targeted-puzzles row', () => {
    const p = makePlan({ opps: many('conversion', 12, 5, at(1)) });
    expect(p.tags).toEqual(['conversion']); // the plan page links it to its drill
    expect(p.items.map((i) => i.kind)).toEqual(['rated', 'memory']);
  });
  it("adds the day's thinking drill, before the memory drill", () => {
    const p = makePlan({ opps: [], review: 7, thinking: 'deep' });
    expect(p.items.map((i) => [i.kind, i.target, i.href])).toEqual([['review', 7, '/due'], ['deep', 1, '/puzzles/deep'], ['memory', 1, '/memory']]);
    expect(makePlan({ opps: [], thinking: 'threat' }).items[0]).toMatchObject({ kind: 'threat', target: 5, href: '/puzzles/threat' });
  });
  it('adds the review row only when something is due', () => {
    expect(makePlan({ opps: [], review: 0 }).items.some((i) => i.kind === 'review')).toBe(false);
  });
  it('adds no self-review row below the strong level', () => {
    expect(makePlan({ opps: [], selfReview: 'g1', level: 'club' }).items.some((i) => i.kind === 'selfreview')).toBe(false);
  });
});

describe('makePlan at the strong level (T18)', () => {
  const strong = { opps: many('missed_fork', 12, 5, at(1)), review: 3, selfReview: 'g/1', thinking: 'deep' as const, level: 'strong' as const };
  it('leads with the deep exercise, adds a self-review row, and asks for fewer targeted puzzles', () => {
    const p = makePlan(strong);
    expect(p.items.map((i) => [i.kind, i.target])).toEqual([['deep', 1], ['review', 3], ['selfreview', 1], ['targeted', 6], ['memory', 1]]);
    expect(p.items.find((i) => i.kind === 'selfreview')?.href).toBe('/games/g%2F1?self=1');
  });
  it('keeps the due-today row, shrunk, on a deep day with 15 minutes', () => {
    const p = makePlan({ ...strong, review: 10, budget: { ms: min(15), pace: DEFAULT_MS } });
    expect(p.items.map((i) => [i.kind, i.target])).toEqual([['deep', 1], ['review', 2]]);
  });
  it('keeps the thinking drill when the cap or the budget bites', () => {
    const p = makePlan({ ...strong, thinking: 'threat', review: 10, budget: { ms: min(15), pace: DEFAULT_MS } });
    expect(p.items.map((i) => i.kind)).toContain('threat');
    expect(p.items.map((i) => i.kind)).not.toContain('memory');
  });
});

describe('makePlan time budget (T19)', () => {
  const busy = { opps: many('missed_fork', 12, 5, at(1)), review: 10, thinking: 'threat' as const };
  const total = (items: { kind: keyof typeof DEFAULT_MS; target: number }[]) => items.reduce((s, i) => s + i.target * DEFAULT_MS[i.kind], 0);
  it('leaves a plan that fits alone', () => {
    expect(makePlan({ ...busy, budget: { ms: min(30), pace: DEFAULT_MS } }).items).toEqual(makePlan(busy).items);
  });
  it('drops the least valuable rows first, then shrinks the next', () => {
    const p = makePlan({ ...busy, budget: { ms: min(15), pace: DEFAULT_MS } });
    expect(p.items.map((i) => [i.kind, i.target])).toEqual([['targeted', 10], ['review', 4]]);
    expect(total(p.items)).toBeLessThanOrEqual(min(15));
  });
  it('never trims a row worked on today', () => {
    const p = makePlan({ ...busy, worked: new Set(['memory'] as const), budget: { ms: min(15), pace: DEFAULT_MS } });
    expect(p.items.find((i) => i.kind === 'memory')).toMatchObject({ target: 1 });
  });
});

describe('makePlan: the budget changes the lesson (U11)', () => {
  const none = Object.fromEntries(Object.keys(DEFAULT_MS).map((k) => [k, 0])) as Record<keyof typeof DEFAULT_MS, number>;
  // rows as [kind, target, minutes left]; 45 minutes adds the day's second drill (lib/plan/load.ts todaysThinking)
  const lesson = (input: Parameters<typeof makePlan>[0], budget: number) => {
    const items = makePlan({ ...input, extra: budget >= 45 ? input.extra : undefined, budget: { ms: min(budget), pace: DEFAULT_MS } }).items;
    const e = sessionEstimate(items, none, DEFAULT_MS);
    expect(e.total).toBe(items.reduce((n, i) => n + e.left[i.kind]!, 0)); // the rows add up to the header
    return { rows: items.map((i) => [i.kind, i.target, e.left[i.kind]]), total: e.total };
  };
  const tactics = many('missed_fork', 12, 5, at(1));
  it('club: 15, 30 and 45 minutes', () => {
    const club = { opps: tactics, review: 6, thinking: 'threat' as const, extra: ['deep' as const] };
    expect(lesson(club, 15)).toEqual({ rows: [['targeted', 10, 10], ['review', 4, 5]], total: 15 });
    expect(lesson(club, 30)).toEqual({ rows: [['targeted', 10, 10], ['review', 6, 8], ['threat', 5, 4], ['memory', 1, 3]], total: 25 });
    expect(lesson(club, 45)).toEqual({ rows: [['targeted', 15, 15], ['review', 6, 8], ['threat', 8, 6], ['deep', 1, 12], ['memory', 1, 3]], total: 44 });
  });
  it('strong: 15, 30 and 45 minutes', () => {
    const strong = { opps: tactics, review: 6, selfReview: 'g', thinking: 'threat' as const, extra: ['deep' as const], level: 'strong' as const };
    expect(lesson(strong, 15)).toEqual({ rows: [['review', 6, 8], ['threat', 5, 4]], total: 12 });
    expect(lesson(strong, 30)).toEqual({ rows: [['review', 6, 8], ['selfreview', 1, 10], ['targeted', 6, 6], ['threat', 5, 4]], total: 28 });
    expect(lesson(strong, 45)).toEqual({ rows: [['deep', 1, 12], ['review', 6, 8], ['selfreview', 1, 10], ['targeted', 9, 9], ['threat', 8, 6]], total: 45 });
  });
  it('45 minutes: the review cap rises to 15 and a sixth row fits', () => {
    const p = makePlan({ opps: [opp('missed_fork', false, at(1))], review: 30, thinking: 'positional', extra: ['deep'], level: 'strong', selfReview: 'g',
      budget: { ms: min(45), pace: { ...DEFAULT_MS, deep: 60_000, selfreview: 60_000 } } });
    expect(p.items.map((i) => [i.kind, i.target])).toEqual([['deep', 1], ['review', 15], ['selfreview', 1], ['rated', 8], ['positional', 8], ['memory', 1]]);
  });
});

describe('makePlan: 60 and 90 minutes (V18)', () => {
  const tactics = many('missed_fork', 12, 5, at(1));
  it('adds a row per 15 minutes above 30, seven at most', () => {
    expect([undefined, 15, 30, 45, 60, 90].map((m) => rowCap(m && min(m)))).toEqual([5, 5, 5, 6, 7, 7]);
  });
  it('grows the targets with the budget and fits it, with a third drill at 90', () => {
    const strong = { opps: tactics, review: 40, selfReview: 'g', thinking: 'threat' as const, level: 'strong' as const };
    const p60 = makePlan({ ...strong, extra: ['deep'], budget: { ms: min(60), pace: DEFAULT_MS } }).items;
    expect(p60.map((i) => [i.kind, i.target])).toEqual([['deep', 1], ['review', 20], ['selfreview', 1], ['targeted', 5], ['threat', 10]]);
    const p90 = makePlan({ ...strong, extra: ['deep', 'positional'], budget: { ms: min(90), pace: DEFAULT_MS } }).items;
    expect(p90).toHaveLength(7);
    expect(p90.map((i) => i.kind)).toEqual(expect.arrayContaining(['threat', 'deep', 'positional']));
    expect(p90.find((i) => i.kind === 'review')?.target).toBe(20); // targets stop growing at 60 minutes
    for (const [p, m] of [[p60, 60], [p90, 90]] as const) expect(p.reduce((s, i) => s + i.target * DEFAULT_MS[i.kind], 0)).toBeLessThanOrEqual(min(m));
  });
});

describe('makePlan: drill rows never ask for more positions than there are (V18)', () => {
  it('caps each drill at its count', () => {
    const p = makePlan({ opps: [], thinking: 'positional', extra: ['threat', 'defence'], counts: { positional: 4, threat: 30, defence: 0 }, budget: { ms: min(90), pace: DEFAULT_MS } });
    expect(p.items.filter((i) => DRILLS.includes(i.kind as Thinking)).map((i) => [i.kind, i.target])).toEqual([['threat', 10], ['positional', 4], ['defence', 1]]);
  });
});

describe('makePlan: a classical game reviewed yourself (V18)', () => {
  const strong = { opps: many('missed_fork', 12, 5, at(1)), review: 10, selfReview: 'c1', thinking: 'deep' as const, level: 'strong' as const };
  const pace = { ...DEFAULT_MS, selfreview: min(40) };
  it('leads the plan, and keeps its whole time while the other rows shrink', () => {
    const p = makePlan({ ...strong, longSelf: true, budget: { ms: min(60), pace } }).items;
    expect(p[0]).toEqual({ kind: 'selfreview', target: 1, href: '/games/c1?self=1' });
    expect(p.map((i) => [i.kind, i.target])).toEqual([['selfreview', 1], ['deep', 1], ['review', 6]]);
  });
  it("past the day's time, stays whole beside the first other row and the queue, one unit each", () => {
    for (const m of [15, 30]) {
      expect(makePlan({ ...strong, longSelf: true, budget: { ms: min(m), pace } }).items.map((i) => [i.kind, i.target])).toEqual([['selfreview', 1], ['deep', 1], ['review', 1]]);
      expect(makePlan({ ...strong, thinking: 'threat', longSelf: true, budget: { ms: min(m), pace } }).items.map((i) => [i.kind, i.target]))
        .toEqual([['selfreview', 1], ['review', 1], ['threat', 1]]);
    }
  });
  it('without a budget, still comes first', () => {
    expect(makePlan({ ...strong, longSelf: true }).items.map((i) => i.kind)).toEqual(['selfreview', 'deep', 'review', 'targeted', 'memory']);
  });
  it('a rapid game keeps its place, and an event close keeps its rows ahead', () => {
    expect(makePlan({ ...strong, budget: { ms: min(45), pace: DEFAULT_MS } }).items[0].kind).toBe('deep');
    const soon = makePlan({ ...strong, longSelf: true, repertoire: 3, tournament: { phase: 'soon' } }).items;
    expect(soon[0].kind).toBe('repertoire');
  });
  it('W3: with an event close or on, stays as a labelled first pass unless the day has only 15 minutes', () => {
    const first = { ...DEFAULT_MS, selfreview: min(15) };
    for (const phase of ['soon', 'during'] as const) {
      const p = makePlan({ ...strong, longSelf: true, repertoire: 3, tournament: { phase }, budget: { ms: min(30), pace: first } }).items;
      expect(p.find((i) => i.kind === 'selfreview')).toEqual({ kind: 'selfreview', target: 1, href: '/games/c1?self=1', label: 'plan.item.selfFirstPass' });
    }
    // rapid: no first-pass label; 15 minutes: sized like any other row, so the queue and repertoire keep it out
    expect(makePlan({ ...strong, tournament: { phase: 'soon' }, budget: { ms: min(30), pace: DEFAULT_MS } }).items.find((i) => i.kind === 'selfreview')?.label).toBeUndefined();
    expect(makePlan({ ...strong, longSelf: true, repertoire: 3, tournament: { phase: 'during' }, budget: { ms: min(15), pace: first } }).items.some((i) => i.kind === 'selfreview')).toBe(false);
  });
});

describe('todayProgress', () => {
  const items = makePlan({ opps: many('missed_fork', 12, 5, at(1)) }).items;
  it('counts by local day', () => {
    const r = todayProgress({ attempts: [att('targeted', at(12, 23, 30)), att('targeted', at(13, 9)), att('targeted', at(13, 0, 10))], memoryRuns: [mem(at(13, 8))], now: NOW }, items);
    expect(r.done).toMatchObject({ targeted: 2, memory: 1 });
    expect(r.complete).toBe(false);
  });
  it("counts today's attempts in the thinking drill's mode, and today's self-reviews", () => {
    const its = makePlan({ opps: [], thinking: 'deep', selfReview: 'g', level: 'strong' }).items;
    const r = todayProgress({ attempts: [att('deep', at(13, 9)), att('deep', at(12, 9)), att('threat', at(13, 9))], memoryRuns: [], now: NOW, selfReviews: 3 }, its);
    expect(r.done).toMatchObject({ deep: 1, threat: 1, selfreview: 1 /* capped at its target */ });
  });
  it('caps at target and completes', () => {
    const attempts = Array.from({ length: 12 }, () => att('targeted', at(13, 9)));
    const r = todayProgress({ attempts, memoryRuns: [mem(at(13, 9))], now: NOW }, items);
    expect(r.done.targeted).toBe(10);
    expect(r.complete).toBe(true);
  });
});

describe('trainingStreak', () => {
  it('handles gaps', () => {
    expect(trainingStreak([at(13, 9), at(12, 9)], NOW)).toBe(2);
    expect(trainingStreak([at(11, 9)], NOW)).toBe(0);
    expect(trainingStreak([at(13, 9)], NOW)).toBe(1);
    expect(trainingStreak([at(12, 9), at(11, 9)], NOW)).toBe(2);
  });
});

describe('starts', () => {
  it('never overwrites', async () => {
    await ensureStarts(['missed_pin'], 1);
    expect(await ensureStarts(['missed_pin', 'missed_fork'], 2)).toEqual({ missed_pin: 1, missed_fork: 2 });
    expect(await loadStarts()).toEqual({ missed_pin: 1, missed_fork: 2 });
  });
});

describe('loadPlanData', () => {
  it('works on an empty profile', async () => {
    const d = await loadPlanData(NOW);
    expect(d.plan.needsGames).toBe(true);
    expect(d.streak).toBe(0);
    expect(d.starts).toEqual({});
    expect(d.week).toMatchObject({ sessions: 0, target: 5 });
    expect(d.week.days.map((x) => x.ms)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(d.budget).toBe(30);
  });
  it('assembles plan, progress, streak and starts', async () => {
    await db.opportunities.bulkAdd(many('missed_fork', 12, 5, at(1)));
    await db.puzzleAttempts.add(att('targeted', at(13, 9)));
    await db.puzzleRuns.add({ mode: 'streak', score: 1, misses: 0, combo: 0, solves: [], at: at(12, 9), durationMs: 1 });
    const d = await loadPlanData(NOW);
    expect(d.progress.done.targeted).toBe(1);
    expect(d.streak).toBe(2);
    expect(Object.keys(d.starts)).toEqual(['missed_fork']);
    expect(dayKey(NOW)).toBe('2026-11-13');
  });
  it('counts due endgame positions in the review row, and those reviewed today in its progress', async () => {
    const [a, b] = SYLLABUS.map((p) => p.id);
    await db.settings.bulkPut([{ key: `endgame:${a}`, value: { due: NOW - 1 } }, { key: `endgame:${b}`, value: { due: NOW + 864e5, last_review: at(13, 9) } }]);
    const d = await loadPlanData(NOW);
    expect(d.plan.items.find((i) => i.kind === 'review')?.target).toBe(2);
    expect(d.progress.done.review).toBe(1);
    expect(d.due.endgames).toBe(1);
    expect(d.plan.items.some((i) => DRILLS.includes(i.kind as Thinking))).toBe(false); // no games: no positions
  });
  it('counts a card failed today once: done for today, not due again (415)', async () => {
    const fen = '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1';
    await db.mistakes.add({ id: 'g1:10', gameId: 'g1', ply: 10, fen, playedUci: 'e2e3', bestUci: 'e1d2', tags: [], winDrop: 30, phase: 'endgame', cls: 'mistake' } as never);
    await db.cards.add({ id: 'g1:10', mistakeId: 'g1:10', due: NOW - 1000, fsrs: { due: NOW - 1000, last_review: at(13, 9), reps: 3 } } as never);
    await db.puzzleAttempts.bulkAdd([{ ...att('mistakes', at(13, 9)), puzzleId: 'g1:10', solved: false }, { ...att('critical', at(13, 10)), puzzleId: 'k1' }]);
    const d = await loadPlanData(NOW);
    expect(d.due.cards).toBe(0);
    expect(d.plan.items.find((i) => i.kind === 'review')?.target).toBe(2); // the failed card, plus the critical moment solved today
  });
  it('marks a finished day, which counts as a session this week', async () => {
    await db.memoryRuns.add(mem(at(13, 9)));
    const d = await loadPlanData(NOW);
    expect(d.progress.complete).toBe(true);
    expect(await db.settings.get('plan:done:2026-11-13')).toBeDefined();
    expect(d.week.sessions).toBe(1);
  });
  it('marks an earlier day done that was finished after the plan was last opened (U10)', async () => {
    const before = await loadPlanData(at(12, 8));
    expect(before.progress.complete).toBe(false);
    await db.memoryRuns.add(mem(at(12, 20))); // the last row, done without opening the plan again
    const d = await loadPlanData(NOW);
    expect(await db.settings.get('plan:done:2026-11-12')).toBeDefined();
    expect(d.week.sessions).toBe(1);
  });
  it('V18: a weekly target of 3 at the strong level until one is chosen', async () => {
    await db.settings.put({ key: 'level', value: 'strong' });
    expect((await loadPlanData(NOW)).week.target).toBe(3);
    await db.settings.put({ key: 'weekTarget', value: 5 });
    expect((await loadPlanData(NOW)).week.target).toBe(5);
  });
  it('V18: a classical game to review leads the plan, paced by its length, also once it is done', async () => {
    await db.settings.bulkPut([{ key: 'level', value: 'strong' }, { key: 'budget', value: 30 }]);
    await db.games.add({ id: 'c1', analysis: 'done', date: at(12), speed: 'classical', userColor: 'white', pgn: '' } as unknown as GameRow);
    const fen = '8/8/8/4k3/8/8/4P3/4K3 b - - 0 1';
    await db.moves.bulkAdd(Array.from({ length: 70 }, (_, i) => ({ gameId: 'c1', ply: i + 1, fen, san: 'Kd5', uci: 'e5d5' }) as never));
    await db.opportunities.bulkAdd(many('missed_fork', 12, 5, at(1)));
    const d = await loadPlanData(NOW);
    expect(d.plan.items[0]).toEqual({ kind: 'selfreview', target: 1, href: '/games/c1?self=1' });
    expect(d.estimate.left.selfreview).toBe(35);
    await saveSelf('c1', [], {}, at(13, 10));
    expect((await loadPlanData(NOW + 1000)).plan.items[0].kind).toBe('selfreview');
  });
  it('W2: a game with no speed (an over-the-board PGN) is paced as a classical one', async () => {
    await db.settings.bulkPut([{ key: 'level', value: 'strong' }, { key: 'budget', value: 30 }]);
    await db.games.add({ id: 'otb', analysis: 'done', date: at(12), userColor: 'white', pgn: '' } as unknown as GameRow);
    await db.moves.bulkAdd(Array.from({ length: 50 }, (_, i) => ({ gameId: 'otb', ply: i + 1, fen: '', san: 'Kd5', uci: 'e5d5' }) as never));
    const d = await loadPlanData(NOW);
    expect(d.plan.items[0].href).toBe('/games/otb?self=1');
    expect(d.estimate.left.selfreview).toBe(25);
  });
  it("V18: a self-review row shown this morning keeps its own game's pace and place when a classical game comes in", async () => {
    await db.settings.put({ key: 'level', value: 'strong' });
    await db.games.add({ id: 'r1', analysis: 'done', date: at(10), speed: 'rapid' } as GameRow);
    await db.settings.put({ key: `endgame:${SYLLABUS[0].id}`, value: { due: NOW - 1 } }); // a due-today row, listed before it
    expect((await loadPlanData(NOW)).plan.items.find((i) => i.kind === 'selfreview')?.href).toBe('/games/r1?self=1');
    await db.games.add({ id: 'c1', analysis: 'done', date: at(12), speed: 'classical' } as GameRow);
    const d = await loadPlanData(NOW + 1000);
    expect(d.plan.items.find((i) => i.kind === 'selfreview')?.href).toBe('/games/r1?self=1');
    expect(d.plan.items.map((i) => i.kind)).toEqual(['review', 'selfreview', 'memory']);
    expect(d.estimate.left.selfreview).toBe(10);
  });
  it('adds a self-review row for the newest serious game at the strong level, kept once it is done', async () => {
    await db.settings.put({ key: 'level', value: 'strong' });
    await db.games.bulkAdd([
      { id: 'r1', analysis: 'done', date: at(10), speed: 'rapid' } as GameRow,
      { id: 'b1', analysis: 'done', date: at(12), speed: 'blitz' } as GameRow,
    ]);
    const first = await loadPlanData(NOW);
    expect(first.streak).toBeUndefined(); // U10: the week is the measure at this level
    expect(first.plan.items.find((i) => i.kind === 'selfreview')).toEqual({ kind: 'selfreview', target: 1, href: '/games/r1?self=1' });
    await saveSelf('r1', [], {}, at(13, 10));
    const d = await loadPlanData(NOW + 1000);
    expect(d.plan.items.find((i) => i.kind === 'selfreview')?.href).toBe('/games/r1?self=1');
    expect(d.progress.done.selfreview).toBe(1);
  });
});

describe('loadPlanData keeps the day', () => {
  it("keeps today's rows once shown, and starts over the next day", async () => {
    const [a] = SYLLABUS.map((p) => p.id);
    await db.settings.put({ key: `endgame:${a}`, value: { due: NOW - 1 } });
    const first = await loadPlanData(NOW);
    const shown = first.plan.items;
    expect(shown.map((i) => i.kind)).toEqual(['review', 'memory']);
    await db.settings.put({ key: `endgame:${a}`, value: { due: NOW + 7 * 864e5 } }); // no longer due, not reviewed today
    const d = await loadPlanData(NOW + 1000);
    expect(d.plan.items).toEqual(shown);
    expect(Object.keys(d.estimate.left)).toEqual(Object.keys(first.estimate.left)); // the time estimate follows the kept rows
    expect((await loadPlanData(NOW + 864e5)).plan.items.map((i) => i.kind)).toEqual(['memory']);
  });
  it('keeps the rows worked on when the budget changes mid-day, and sizes the rest again (U11)', async () => {
    await db.opportunities.bulkAdd(many('missed_fork', 12, 5, at(1)));
    await db.settings.bulkPut(SYLLABUS.slice(0, 3).map((p) => ({ key: `endgame:${p.id}`, value: { due: NOW - 1 } })));
    expect((await loadPlanData(NOW)).plan.items.map((i) => [i.kind, i.target])).toEqual([['targeted', 10], ['review', 3], ['memory', 1]]);
    await db.puzzleAttempts.add({ ...att('critical', at(13, 14)), puzzleId: 'k1' }); // the due-today row worked on
    await db.settings.put({ key: 'budget', value: 45 });
    // targeted puzzles grow with the budget; the due-today row keeps its target (it would be 4 now)
    expect((await loadPlanData(NOW + 1000)).plan.items.map((i) => [i.kind, i.target])).toEqual([['targeted', 15], ['review', 3], ['memory', 1]]);
  });
  it("45 minutes adds a second thinking drill, the deep exercise first, kept in the day's pick", async () => {
    // the pick's kept count (20 threat positions) is read, not loaded again
    await db.settings.bulkPut([{ key: 'plan:thinking', value: { day: dayKey(NOW), drill: 'threat', n: { threat: 20 } } }, { key: 'budget', value: 45 }]);
    await db.puzzleAttempts.add(att('deep', at(13, 9))); // so the deep exercise counts as available without positions
    expect((await loadPlanData(NOW)).plan.items.map((i) => [i.kind, i.target])).toEqual([['threat', 8], ['deep', 1], ['memory', 1]]);
    expect((await db.settings.get('plan:thinking'))?.value).toEqual({ day: dayKey(NOW), drill: 'threat', extra: 'deep', n: { threat: 20, deep: 1 } });
    await db.settings.put({ key: 'budget', value: 30 });
    expect((await loadPlanData(NOW + 1000)).plan.items.map((i) => i.kind)).toEqual(['threat', 'deep', 'memory']); // deep was worked on: kept
  });
  it("V18: a drill with fewer positions than its target asks for those; a pick of none isn't written again", async () => {
    await db.settings.bulkPut([{ key: 'plan:thinking', value: { day: dayKey(NOW), drill: 'positional', n: { positional: 3 } } }, { key: 'budget', value: 60 }]);
    expect((await loadPlanData(NOW)).plan.items.find((i) => i.kind === 'positional')?.target).toBe(3);
    await db.settings.bulkPut([{ key: 'plan:thinking', value: { day: dayKey(NOW), drill: null, extra: null } }, { key: 'budget', value: 45 }, { key: SHOWN_KEY, value: null }]);
    const put = vi.spyOn(db.settings, 'put');
    await loadPlanData(NOW + 1000);
    expect(put.mock.calls.filter(([r]) => r.key === 'plan:thinking')).toEqual([]);
    put.mockRestore();
  });
  it('sizes the day again when the time budget changes', async () => {
    await db.opportunities.bulkAdd(many('missed_fork', 12, 5, at(1)));
    await db.settings.bulkPut(SYLLABUS.slice(0, 3).map((p) => ({ key: `endgame:${p.id}`, value: { due: NOW - 1 } })));
    expect((await loadPlanData(NOW)).plan.items.map((i) => i.kind)).toEqual(['targeted', 'review', 'memory']); // about 17 minutes
    await db.settings.put({ key: 'budget', value: 15 });
    expect((await loadPlanData(NOW + 1000)).plan.items.map((i) => [i.kind, i.target])).toEqual([['targeted', 10], ['review', 1]]); // endgame positions take about 3 minutes each
  });
});

describe('loadPlanData reads kept rows', () => {
  it('rebuilds each link from the kind and drops unknown rows', async () => {
    await db.settings.put({ key: 'plan:shown', value: { day: dayKey(NOW), items: [
      { kind: 'review', target: 1, href: 'https://example.invalid/' }, { kind: 'nope', target: 1, href: '/x' }, { kind: 'rated', target: 'x' },
      { kind: 'selfreview', target: 1, href: 'https://example.invalid/games/x?self=1' }] } });
    const items = (await loadPlanData(NOW)).plan.items;
    expect(items.find((i) => i.kind === 'review')).toEqual({ kind: 'review', target: 1, href: '/due' });
    expect(items.find((i) => i.kind === 'selfreview')?.href).toBe('/games');
    expect(items.map((i) => i.kind)).not.toContain('rated');
  });
});

describe('loadStarts', () => {
  it('ignores unknown tags and non-numeric values', async () => {
    await db.settings.put({ key: 'trainingStarts', value: { bogus: 1, missed_fork: 'x', missed_pin: 5 } });
    expect(await loadStarts()).toEqual({ missed_pin: 5 });
    await expect(loadPlanData()).resolves.toBeDefined();
  });
  it('reads card-drill work per pattern: every syllabus position, the play-outs of its mistakes; never a start', async () => {
    await db.mistakes.bulkPut([{ id: 'm1', tags: ['conversion'] }, { id: 'm2', tags: ['defence'] }] as never);
    await db.settings.bulkPut([
      { key: 'trainingStarts', value: { missed_pin: 5 } },
      { key: 'endgame:a', value: { due: 1, last_review: 30 } }, { key: 'endgame:b', value: { due: 1 } },
      { key: 'playout:m1', value: { due: 1, last_review: 40 } }, { key: 'playout:m2', value: { due: 1, last_review: 10 } },
    ]);
    // m2 is a defence slip: defence keeps attempts in its own drill, not cards
    expect(await drillWork()).toEqual({ endgame_technique: [30], conversion: [40] });
    expect(await loadStarts()).toEqual({ missed_pin: 5 }); // drill work alone starts nothing
  });
});

describe('makePlan shown rows', () => {
  const opp = (i: number): OpportunityRow => ({ gameId: `g${i}`, ply: i, date: 0, phase: 'middlegame', bad: false, available: [], missed: [] });
  const busy = { opps: [opp(1)], review: 3, thinking: 'threat' as const };
  it("keeps the rows shown today: the review row stays with its target when nothing is due any more", () => {
    const shown = makePlan(busy).items;
    expect(shown.map((i) => i.kind)).toEqual(['rated', 'review', 'threat', 'memory']);
    expect(makePlan({ ...busy, review: 0, shown }).items).toEqual(shown);
    // a short plan takes new rows into its free places
    const short = makePlan({ ...busy, shown: shown.slice(0, 2) }).items;
    expect(short).toHaveLength(4);
    expect(short).toEqual(expect.arrayContaining(shown.slice(0, 2)));
  });  it('V10: the repertoire row joins a full plan shown before its lines came due: they are in no other row', () => {
    const tournament = { phase: 'soon' as const };
    const full = makePlan({ ...busy, extra: ['positional' as const], review: 3, tournament }).items;
    expect(full).toHaveLength(5);
    const later = makePlan({ ...busy, extra: ['positional' as const], review: 3, repertoire: 4, tournament, shown: full }).items;
    expect(later.find((i) => i.kind === 'repertoire')).toMatchObject({ target: 4, href: '/puzzles/repertoire' });
    expect(later).toEqual(expect.arrayContaining(full));
    // one repertoire move counts in exactly one row: its own when it has one, else the due-today row
    const move = { attempts: [att('repertoire', NOW)], memoryRuns: [], now: NOW };
    expect(todayProgress(move, later).done).toMatchObject({ repertoire: 1, review: 0 });
    expect(todayProgress(move, full).done).toMatchObject({ review: 1 });
  });
});
