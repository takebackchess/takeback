import { ACCURACY_V } from '@/lib/analysis/classify';
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { buildReport, holm, loadReport, upperTail } from './report';
import { TAGS } from '@/lib/analysis/tags';
import { Z_90, zDrop } from '@/lib/skills';
import { measured } from '@/lib/rates';
import type { AttemptRow, GameRow, OpportunityRow } from '@/lib/types';

const DAY = 864e5;
const NOW = new Date(2026, 10, 23, 15).getTime();
const ago = (days: number) => NOW - days * DAY;
const game = (id: string, date: number, acc?: number, color: 'white' | 'black' = 'white', importedAt = date): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: color, result: '*', date, pgn: '', importedAt, analysis: 'done',
  ...(acc !== undefined && { accuracy: { white: color === 'white' ? acc : 0, black: color === 'black' ? acc : 0, v: ACCURACY_V } }),
});
// an id in the measurement half (lib/rates.ts measured): the ledger's baseline counts only those
const inHalf = (id: string) => { let s = id; for (let k = 0; !measured(s); k++) s = `${id}~${k}`; return s; };
const opp = (date: number, missed: boolean, tag = 'missed_fork'): OpportunityRow =>
  ({ gameId: inHalf(`g${date}`), ply: 1, date, phase: 'middlegame', bad: missed, available: [tag], missed: missed ? [tag] : [] }) as OpportunityRow;
const att = (at: number, mode: AttemptRow['mode'], solved: boolean, ratingBefore?: number, ratingAfter?: number): AttemptRow =>
  ({ puzzleId: 'p', mode, solved, timeMs: 1, at, ratingBefore, ratingAfter });

beforeEach(async () => { await Promise.all([db.games.clear(), db.puzzleAttempts.clear(), db.opportunities.clear(), db.settings.clear(), db.puzzleRuns.clear()]); });

it('splits games, accuracy and puzzles into the last 7 days and the 7 before', () => {
  const r = buildReport({
    games: [game('a', ago(1), 80), game('b', ago(6), 90, 'black'), game('c', ago(10), 70), game('d', ago(20), 50), { ...game('e', ago(2)), analysis: 'pending' }],
    attempts: [att(ago(1), 'rated', true, 1500, 1520), att(ago(2), 'targeted', false), att(ago(9), 'rated', false, 1510, 1500)],
    opps: [], stamps: [NOW, ago(1)], rating: 1520, imported: 0,
  }, NOW);
  expect(r.week).toMatchObject({ games: 2, accuracy: 85, tries: 2, solved: 1 });
  expect(r.week.attempts).toMatchObject({ rated: 1, targeted: 1, theme: 0 });
  expect(r.prev).toMatchObject({ games: 1, accuracy: 70, tries: 1, solved: 0 });
  expect(r.ratingChange).toBe(20); // 1520 against 1500 at the end of the week before
  expect(r.streak).toBe(2);
  // the strong level has no daily streak, as on the plan
  expect(buildReport({ games: [], attempts: [], opps: [], stamps: [NOW, ago(1)], rating: 1520, imported: 0, strong: true }, NOW).streak).toBeUndefined();
});

it('says nothing it cannot measure', () => {
  const r = buildReport({ games: [game('a', ago(1))], attempts: [att(ago(9), 'rated', true, 1500, 1520)], opps: [], stamps: [], rating: 1520, imported: 0 }, NOW);
  expect(r.week.accuracy).toBeUndefined();
  expect(r.prev.games).toBe(0);
  expect(r.ratingChange).toBeUndefined(); // no rated attempt this week
  expect(r.patterns).toEqual([]);
  // a first rated week compares with the rating the first attempt started from
  expect(buildReport({ games: [], attempts: [att(ago(1), 'rated', true, 1500, 1540)], opps: [], stamps: [], rating: 1540, imported: 0 }, NOW).ratingChange).toBe(40);
  // the first import lifted a guessed 286 to 1900 in between: no puzzle earned that (362)
  expect(buildReport({ games: [], attempts: [att(ago(2), 'rated', false, 300, 286), att(ago(1), 'rated', true, 1900, 1920)], opps: [], stamps: [], rating: 1920, imported: 0 }, NOW).ratingChange).toBe(6);
});

it('an undated game counts as imported, never as played', () => {
  const r = buildReport({ games: [{ ...game('u', ago(0)), undated: true }], attempts: [], opps: [], stamps: [], rating: 1500, imported: 0 }, NOW);
  expect(r.week).toMatchObject({ games: 1, played: 0 });
});

it('counts games analysed by when they were imported, and games played by their date', () => {
  // eight over-the-board games from last month, entered today; one played and imported this week
  const otb = Array.from({ length: 8 }, (_, i) => game(`otb${i}`, ago(30 + i), 70, 'white', ago(0)));
  const r = buildReport({ games: [...otb, game('a', ago(1), 90)], attempts: [], opps: [], stamps: [], rating: 1500, imported: 0 }, NOW);
  expect(r.week).toMatchObject({ games: 9, played: 1 });
  expect(r.prev).toMatchObject({ games: 0, played: 0 });
});

it('W11: with no pattern compared, says about how many of your games until one can be', () => {
  // a fork chance in every other game, 10 games a week for 4 weeks: 20 games with it, 20 more needed, so about 40 games
  const ids = Array.from({ length: 40 }, (_, i) => `g${i}`);
  const opps = ids.map((id, i) => ({ ...opp(ago(i * 0.7), false), gameId: id, available: i % 2 ? [] : ['missed_fork'] }) as OpportunityRow);
  const r = buildReport({ games: [], attempts: [], opps, stamps: [], rating: 1500, imported: 0, recent: ids }, NOW);
  expect(r.compared).toBe(0);
  expect(r.toCompare).toBe(40);
  expect(buildReport({ games: [], attempts: [], opps: [], stamps: [], rating: 1500, imported: 0 }, NOW).toCompare).toBeUndefined(); // no pattern yet: no estimate
});

it('names a pattern only when its change passes the ledger test, on 20 games in both weeks', () => {
  const week = (tag: string, missed: number, prev = false, n = 20) =>
    Array.from({ length: n }, (_, i) => opp(ago((prev ? 7.2 : 0.2) + i * 0.25), i < missed, tag));
  const fork = [...week('missed_fork', 12, true), ...week('missed_fork', 3)]; // 60% -> 15%: clear
  const pin = [...week('missed_pin', 2, true), ...week('missed_pin', 9)]; // 10% -> 45%: clearly more
  const hung = [...week('hung_piece', 4, true), ...week('hung_piece', 7)]; // 20% -> 35%: 15 points on 20 games, within chance
  const mate = [...week('missed_mate', 0, true), ...week('missed_mate', 19, false, 19)]; // 19 games this week: too few
  const r = buildReport({ games: [], attempts: [], opps: [...fork, ...pin, ...hung, ...mate], stamps: [], rating: 1500, imported: 0 }, NOW);
  expect(r.patterns.map((p) => [p.tag, Math.round(p.delta * 100)])).toEqual([['missed_fork', -45], ['missed_pin', 35]]);
  expect(r.patterns[0]).toMatchObject({ before: { missed: 12, available: 20 }, after: { missed: 3, available: 20 } });
  expect(r.compared).toBe(3); // hung pieces compared, no clear change
  const quiet = buildReport({ games: [], attempts: [], opps: [...hung, ...mate], stamps: [], rating: 1500, imported: 0 }, NOW);
  expect([quiet.patterns, quiet.compared]).toEqual([[], 1]);
});

it('never calls a 15-point drop on 8 games fewer misses', () => {
  // the tester's week: 4 of 10 games the week before, 2 of 8 this week, 40% -> 25%
  const opps = [...Array.from({ length: 10 }, (_, i) => opp(ago(7.5 + i * 0.5), i < 4)), ...Array.from({ length: 8 }, (_, i) => opp(ago(0.5 + i * 0.5), i < 2))];
  const r = buildReport({ games: [], attempts: [], opps, stamps: [], rating: 1500, imported: 0 }, NOW);
  expect([r.patterns, r.compared]).toEqual([[], 0]);
});

it('the month view compares this month so far with as many days from the start of the month before', () => {
  // NOW is 23 November: 1-23 November against 1-23 October
  const r = buildReport({
    games: [game('a', ago(1), 80), game('b', ago(22), 90), game('c', ago(23), 70), game('d', ago(30), 75), game('e', ago(31), 70), game('f', ago(53), 60), game('g', ago(54), 50)],
    attempts: [], opps: [], stamps: [], rating: 1500, imported: 0,
  }, NOW, 'month');
  expect(r.span).toBe('month');
  const day = (ms: number) => [new Date(ms).getMonth(), new Date(ms).getDate()];
  expect([day(r.week.start), day(r.prev.start), day(r.prev.end)]).toEqual([[10, 1], [9, 1], [9, 24]]);
  expect(r.week).toMatchObject({ games: 2, accuracy: 85 });
  // 23 October and 1 October count; 31 and 24 October fall after the cut, 30 September before the month
  expect(r.prev).toMatchObject({ games: 2, accuracy: 65 });
  // the 30th of March against all 28 days of February, not into March
  const march = buildReport({ games: [], attempts: [], opps: [], stamps: [], rating: 1500, imported: 0 }, new Date(2027, 2, 30, 15).getTime(), 'month');
  expect([day(march.prev.start), day(march.prev.end)]).toEqual([[1, 1], [2, 1]]);
});

it('compares a pattern too thin in the periods by its last 20 games with it against the 20 before', () => {
  // 41 games a week apart, newest first: a fork chance in each, missed in the older 20 and found in the newer 20 (the
  // oldest game is past the 40 compared); a pin chance in every other game only
  const ids = Array.from({ length: 41 }, (_, i) => `g${i}`);
  const opps = ids.flatMap((id, i) => [{ ...opp(ago(i * 7), i >= 20), gameId: id }, ...(i % 2 ? [] : [{ ...opp(ago(i * 7), true, 'missed_pin'), gameId: id }])]);
  const r = buildReport({ games: [], attempts: [], opps, stamps: [], rating: 1500, imported: 0, recent: ids }, NOW);
  expect(r.patterns).toMatchObject([{ tag: 'missed_fork', by: 'games', before: { missed: 20, available: 20 }, after: { missed: 0, available: 20 } }]);
  expect(r.compared).toBe(1); // 21 pin games: not 20 on each side
  // fewer than 40 games with it: nothing could pass the test
  expect(buildReport({ games: [], attempts: [], opps, stamps: [], rating: 1500, imported: 0, recent: ids.slice(0, 39) }, NOW).compared).toBe(0);
});

it('decides per pattern: the periods for one common enough in both, the last games for the rest', () => {
  // hung pieces in 20 games each week; forks once a week for 40 weeks, missed in the older 20 and found in the newer 20
  const hung = Array.from({ length: 40 }, (_, i) => ({ ...opp(ago(0.2 + i * 0.3 + (i >= 20 ? 1 : 0)), false, 'hung_piece'), gameId: `h${i}` }));
  const forks = Array.from({ length: 40 }, (_, i) => ({ ...opp(ago(i * 7 + 0.1), i >= 20), gameId: `f${i}` }));
  const recent = [...hung, ...forks].sort((x, y) => y.date - x.date).map((o) => o.gameId);
  const r = buildReport({ games: [], attempts: [], opps: [...hung, ...forks], stamps: [], rating: 1500, imported: 0, recent }, NOW);
  expect(r.compared).toBe(2);
  expect(r.patterns).toMatchObject([{ tag: 'missed_fork', by: 'games', before: { missed: 20, available: 20 }, after: { missed: 0, available: 20 } }]);
});

it('holds the chance of naming any pattern by luck near 10% however many are compared', () => {
  expect(upperTail(Z_90)).toBeCloseTo(0.1, 4);
  expect(upperTail(1.96)).toBeCloseTo(0.025, 4);
  expect(holm([3, -2.6, 1.5])).toEqual([true, true, false]); // 2 tests each: 0.1/6, then 0.1/5, then 0.1/4
  // ten patterns of pure noise, 30% missed in both weeks, 20 games each: two hundred weeks
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const tags = TAGS.slice(0, 10);
  const weekOf = (shift = 0) => tags.flatMap((tag, k) => Array.from({ length: 40 }, (_, i) => {
    const prev = i >= 20, missed = tag === 'missed_fork' && shift ? (prev ? i < 34 : i < 2) : rand() < 0.3;
    return { ...opp(ago((prev ? 7.2 : 0.2) + (i % 20) * 0.25), missed, tag), gameId: `${k}-${i}` };
  }));
  let named = 0, unadjusted = 0;
  for (let w = 0; w < 200; w++) {
    const opps = weekOf();
    const r = buildReport({ games: [], attempts: [], opps, stamps: [], rating: 1500, imported: 0 }, NOW);
    expect(r.compared).toBe(10);
    if (r.patterns.length) named++;
    // the ledger's test on its own, per pattern and direction
    const rates = (tag: string, prev: boolean) => { const xs = opps.filter((o) => o.available[0] === tag && (o.date < ago(7) === prev));
      return { missed: xs.filter((o) => o.missed.length).length, available: xs.length }; };
    if (tags.some((t) => Math.abs(zDrop(rates(t, true), rates(t, false))) >= Z_90)) unadjusted++;
  }
  expect(named / 200).toBeLessThan(0.15);
  expect(unadjusted / 200).toBeGreaterThan(0.6); // what the report said before: a "change" most weeks
  // a real drop among the noise is still named: 70% -> 10%
  const real = buildReport({ games: [], attempts: [], opps: weekOf(1), stamps: [], rating: 1500, imported: 0 }, NOW);
  expect(real.patterns[0]).toMatchObject({ tag: 'missed_fork', by: 'period', before: { missed: 14, available: 20 }, after: { missed: 2, available: 20 } });
});

it('counts fixed patterns as the profile ledger does: of its rows, the patterns trained on purpose', () => {
  // imported 40 days ago: forks missed half the time in 20 games before, once in the 30 games since (confirmed at 30);
  // hung pieces only since; pins never trained
  const opps = [...Array.from({ length: 20 }, (_, i) => opp(ago(80 - i), i % 2 === 0)), ...Array.from({ length: 30 }, (_, i) => opp(ago(31 - i), i === 0)),
    ...Array.from({ length: 12 }, (_, i) => opp(ago(29 - i) + 1, i < 6, 'hung_piece')), ...Array.from({ length: 30 }, (_, i) => opp(ago(80 - i) + 2, i < 3, 'missed_pin'))];
  const planned = { missed_fork: ago(40), hung_piece: ago(40) };
  expect(buildReport({ games: [], attempts: [], opps, stamps: [], rating: 1500, imported: ago(40), planned }, NOW)).toMatchObject({ fixed: 1, judged: 2 });
});

it('counts speed runs, Repeat a set and endgame positions in the week they were played', () => {
  const run = (at: number, solves: number, misses: number) => ({ mode: 'storm' as const, score: solves, misses, combo: 0, solves: Array(solves).fill(1), at, durationMs: 1 });
  const cycle = { startedAt: ago(20), puzzles: [], at: ago(1), cycles: [
    { startedAt: ago(20), ms: 1, solved: 20, done: 25, finishedAt: ago(9) }, { startedAt: ago(3), ms: 1, solved: 2, done: 3 }] };
  const r = buildReport({ games: [], attempts: [att(ago(1), 'rated', true)], opps: [], stamps: [], rating: 1500, imported: 0,
    runs: [run(ago(1), 10, 3), run(ago(9), 5, 1)], cycle, endgames: [ago(0), ago(2), ago(8)] }, NOW);
  expect(r.week).toMatchObject({ runs: 13, cycle: 3, endgames: 2, tries: 1 + 13 + 3, solved: 1 + 10 + 2 });
  expect(r.prev).toMatchObject({ runs: 6, cycle: 25, endgames: 1, tries: 31, solved: 25 });
  // cycles of a set since replaced by a new one count as well
  const kept = { startedAt: ago(0), puzzles: [], at: ago(0), cycles: [], past: cycle.cycles.map((c) => ({ ...c, finishedAt: c.finishedAt ?? ago(1) })) };
  expect(buildReport({ games: [], attempts: [], opps: [], stamps: [], rating: 1500, imported: 0, cycle: kept }, NOW)).toMatchObject({ week: { cycle: 3 }, prev: { cycle: 25 } });
});

it('loads from the database', async () => {
  await db.games.bulkPut([game('a', ago(1), 88), game('old', ago(40), 60)]);
  await db.puzzleAttempts.bulkAdd([att(ago(0), 'theme', true), att(ago(8), 'mistakes', false)]);
  await db.puzzleRuns.add({ mode: 'streak', score: 4, misses: 1, combo: 4, solves: [1, 2, 3, 4], at: ago(30), durationMs: 1 }); // outside both weeks
  await db.settings.put({ key: 'endgame:x', value: { due: NOW, last_review: ago(1) } });
  const r = await loadReport(NOW);
  expect(r.week.endgames).toBe(1);
  expect(r.week.runs + r.prev.runs).toBe(0);
  expect(r.week).toMatchObject({ games: 1, accuracy: 88, tries: 1, solved: 1 });
  expect(r.prev).toMatchObject({ games: 0, tries: 1 });
  expect(r.streak).toBe(1);
  // an endgame review before the plan targets endgame technique is general practice, not training it
  expect(r).toMatchObject({ fixed: 0, judged: 0 }); // no opportunities: nothing measured yet
});

it('W7: counts a game waiting for your own review like any other once analysed', async () => {
  const { setFlag } = await import('@/lib/settings');
  await setFlag('selfReview', true);
  await db.games.put(game('held', ago(1), 70, 'white', Date.now() + 1000)); // imported after self-review was switched on
  const { heldBack } = await import('@/lib/review/self');
  expect(await heldBack()).toEqual(new Set(['held']));
  const r = await loadReport(Date.now() + 2000);
  expect(r.week.games).toBe(1);
});
