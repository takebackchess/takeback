import { describe, expect, it } from 'vitest';
import { eloUpdate } from '@/lib/puzzles/rating';
import { measured, selection } from '@/lib/rates';
import { datedGames, firstGames, pace, plainTrend, SETTLE_DAYS, themeRatings, toGoAt, trainingStarts, transfer, wilson, zDrop } from '@/lib/skills';
import type { AttemptRow, OpportunityRow } from '@/lib/types';

const att = (o: Partial<AttemptRow>): AttemptRow =>
  ({ puzzleId: 'p', mode: 'rated', solved: true, timeMs: 1, at: 0, ratingBefore: 1500, puzzleRating: 1500, themes: ['fork'], ...o });

const DAY = 864e5;
// an id in the measurement half (lib/rates.ts measured): the baseline counts only those
const inHalf = (id: string, m = true) => { let s = id; for (let k = 0; measured(s) !== m; k++) s = `${id}~${k}`; return s; };
// one opportunity per game; game i is played on day i, `miss` decides whether the fork was missed
const opp = (i: number, miss: boolean): OpportunityRow =>
  ({ gameId: inHalf(`g${i}`), ply: 1, date: i * DAY, phase: 'middlegame', bad: miss, available: ['missed_fork'], missed: miss ? ['missed_fork'] : [] });
const IMPORTED = 100 * DAY; // the first import: games before day 100 are the baseline, from day 100 + SETTLE_DAYS the new ones

describe('themeRatings', () => {
  it('replays eloUpdate in time order per tag, seeded from the overall rating', () => {
    const r = themeRatings([att({ at: 2, solved: false, puzzleRating: 1600 }), att({ at: 1, ratingBefore: 1700 })]);
    expect(r.missed_fork).toEqual({ rating: eloUpdate(eloUpdate(1700, 1500, true, 0), 1600, false, 1), n: 2 });
    expect(r.missed_pin).toBeUndefined();
  });
  it('goes with the overall rating when the first import lifts it from a guess (362)', () => {
    const r = themeRatings([att({ at: 1, ratingBefore: 300, ratingAfter: 286, solved: false, puzzleRating: 400 }), att({ at: 2, ratingBefore: 1900, ratingAfter: 1904, puzzleRating: 1500 })]);
    const first = eloUpdate(300, 400, false, 0);
    expect(r.missed_fork).toEqual({ rating: eloUpdate(first + 1900 - 286, 1500, true, 1), n: 2 });
  });
  it('feeds every tag a theme maps to, and skips attempts without themes or puzzle rating', () => {
    const r = themeRatings([att({ themes: ['hangingPiece', 'defensiveMove'] }), att({ themes: undefined }), att({ puzzleRating: undefined, mode: 'mistakes' })]);
    expect(Object.keys(r).sort()).toEqual(['allowed_tactic', 'missed_capture']); // one theme moves one pattern
  });
});

describe('trainingStarts', () => {
  it('is the first targeted or theme puzzle on the pattern, or the plan targeting it, never before the import', () => {
    const s = trainingStarts([att({ at: IMPORTED + 5 * DAY, mode: 'theme' }), att({ at: IMPORTED + 9 * DAY, mode: 'targeted' }), att({ at: 1, themes: ['pin'], mode: 'theme' })],
      IMPORTED, { missed_skewer: IMPORTED + 3 * DAY });
    expect(s.missed_fork).toEqual({ start: IMPORTED + 5 * DAY, work: 2 });
    expect(s.missed_pin).toEqual({ start: IMPORTED, work: 1 }); // its puzzle came before the import
    expect(s.missed_skewer).toEqual({ start: IMPORTED + 3 * DAY, work: 0 });
    expect(s.hung_piece).toBeUndefined(); // never trained
  });
  it('leaves out rated puzzles that happen to carry the theme', () => {
    expect(trainingStarts([att({ at: IMPORTED })], IMPORTED)).toEqual({});
  });
  it("counts work in a pattern's own drill only from the plan's targeting it on: before, the daily rotation is general practice", () => {
    const drill = (mode: AttemptRow['mode'], day: number) => att({ at: IMPORTED + day * DAY, mode, themes: undefined });
    const attempts = [drill('defence', 1), drill('threat', 2), drill('threat', 5), drill('threat', 6)];
    const cards = { endgame_technique: [IMPORTED + DAY], conversion: [IMPORTED + 3 * DAY, IMPORTED + 4 * DAY] };
    expect(trainingStarts(attempts, IMPORTED, {}, cards)).toEqual({}); // nothing planned: no rows
    // hung pieces planned on day 5: the two threat attempts from then count, the earlier one doesn't, nor moves the start
    expect(trainingStarts(attempts, IMPORTED, { hung_piece: IMPORTED + 5 * DAY, conversion: IMPORTED + 4 * DAY }, cards))
      .toEqual({ hung_piece: { start: IMPORTED + 5 * DAY, work: 2 }, conversion: { start: IMPORTED + 4 * DAY, work: 1 } });
  });
});

describe('transfer', () => {
  const plan = { missed_fork: IMPORTED };
  it('splits into the games before training began and those SETTLE_DAYS or more after; the week between counts in neither', () => {
    const opps = [...Array.from({ length: 10 }, (_, i) => opp(90 + i, true)), ...Array.from({ length: 30 }, (_, i) => opp(100 + i, i < 10))];
    const { earlier, recent, since } = transfer(opps, [], IMPORTED, plan).missed_fork!;
    expect(since).toBe(IMPORTED);
    expect(earlier).toEqual({ missed: 10, available: 10 });
    expect(recent).toEqual({ missed: 3, available: 30 - SETTLE_DAYS }); // days 107 to 129; 107 to 109 missed
    expect(transfer(opps, [], IMPORTED).missed_fork).toBeUndefined(); // not trained
  });
  it('counts a game once, missed if any of its chances was', () => {
    const opps = [opp(90, false), { ...opp(90, true), ply: 2 }, { ...opp(90, false), ply: 3 }];
    expect(transfer(opps, [], IMPORTED, plan).missed_fork!.earlier).toEqual({ missed: 1, available: 1 });
  });
  it('gives nothing new on the first import alone', () => {
    const opps = Array.from({ length: 70 }, (_, i) => opp(i, i < 20));
    expect(transfer(opps, [], IMPORTED, plan).missed_fork!.recent).toEqual({ missed: 0, available: 0 });
    expect(transfer(opps, [], Infinity, plan).missed_fork!.earlier).toEqual({ missed: 0, available: 30 }); // no games imported yet: the last 30
  });
  it('leaves out games with no date: their date is only when they were imported', () => {
    const opps = Array.from({ length: 30 }, (_, i) => ({ ...opp(100 + i, true), undated: true as const }));
    const t = transfer(opps, [], IMPORTED, plan).missed_fork!;
    expect(t.recent.available + t.earlier.available).toBe(0);
  });
});

describe('the two halves', () => {
  it('puts each game in one half for good, about half of them in each, also for ids a character apart', () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `pgn:${i}`);
    const share = ids.filter(measured).length / ids.length;
    expect(share).toBeGreaterThan(0.45);
    expect(share).toBeLessThan(0.55);
    expect(ids.map(measured)).toEqual(ids.map(measured));
    const rows = ids.map((id) => ({ ...opp(0, false), gameId: id }));
    expect(selection(rows).every((r) => !measured(r.gameId))).toBe(true);
  });
  it('leaves selection-half games out of the baseline; the games since count whichever half they are in', () => {
    const sel = (i: number, miss: boolean) => ({ ...opp(i, miss), gameId: inHalf(`s${i}`, false) });
    const opps = [...Array.from({ length: 20 }, (_, i) => sel(80 + i, true)), ...Array.from({ length: 10 }, (_, i) => opp(70 + i, false)),
      ...Array.from({ length: 10 }, (_, i) => sel(110 + i, false))];
    expect(transfer(opps, [], IMPORTED, { missed_fork: IMPORTED }).missed_fork).toMatchObject({ earlier: { missed: 0, available: 10 }, recent: { missed: 0, available: 10 } });
  });
  it('firstGames: the oldest n games from a time on, and the end of their window', () => {
    const games = Array.from({ length: 30 }, (_, i) => opp(100 + i, i < 3)).reverse(); // newest first, as datedGames gives them
    expect(firstGames(games, 'missed_fork', 20, 100 * DAY)).toEqual({ rate: { missed: 3, available: 20 }, end: 119 * DAY + 1 });
    expect(firstGames(games, 'missed_fork', 20, 200 * DAY)).toEqual({ rate: { missed: 0, available: 0 }, end: 200 * DAY });
  });
});

describe('zDrop and wilson', () => {
  it('a one-sided two-proportion z, positive when the rate fell', () => {
    expect(zDrop({ missed: 2, available: 40 }, { missed: 6, available: 40 })).toBeCloseTo(-1.49, 2);
    expect(zDrop({ missed: 20, available: 40 }, { missed: 2, available: 20 })).toBeGreaterThan(1.28);
    expect(zDrop({ missed: 20, available: 40 }, { missed: 2, available: 20 }, 0.5)).toBeLessThan(0); // a drop smaller than the shift
    expect(zDrop({ missed: 0, available: 20 }, { missed: 0, available: 20 })).toBe(0);
  });
  it('the 80% Wilson interval: 3 of 20 is 7-28%', () => {
    const [lo, hi] = wilson({ missed: 3, available: 20 });
    expect([Math.round(lo * 100), Math.round(hi * 100)]).toEqual([7, 28]);
    expect(wilson({ missed: 0, available: 10 })[0]).toBeCloseTo(0);
  });
});

describe('V15: pace', () => {
  const NOW = 400 * DAY;
  // a game a week for the last 26 weeks, the fork in every other one; a busy weekend 30 weeks ago, outside them
  const weekly = Array.from({ length: 26 }, (_, i) => ({ ...opp(0, false), gameId: `w${i}`, date: NOW - i * 7 * DAY, available: i % 2 ? [] : ['missed_fork'] }) as OpportunityRow);
  const weekend = Array.from({ length: 10 }, (_, i) => ({ ...opp(0, false), gameId: `e${i}`, date: NOW - 30 * 7 * DAY + i }));
  it('counts games with a chance a week over the last 26 weeks, or since the first game if that is less', () => {
    expect(pace(datedGames([...weekly, ...weekend]), 'missed_fork', NOW)).toEqual({ week: 13 / 26, share: 0.5, games: 13 });
    // four games over the last three weeks: three weeks, not 26
    expect(pace(datedGames(weekly.slice(0, 4)), 'missed_fork', NOW)).toEqual({ week: 2 / 3, share: 0.5, games: 2 });
    expect(pace([], 'missed_fork', NOW)).toEqual({ week: 0, share: 0, games: 0 });
  });
  it('says a date only when it is near and rests on enough games; otherwise your games', () => {
    const p = { week: 0.5, share: 0.5, games: 13 };
    expect(toGoAt(4, p)).toEqual({ weeks: 8, mine: 8, dated: true });
    expect(toGoAt(14, p)).toEqual({ weeks: 28, mine: 28, dated: false }); // over three months off
    expect(toGoAt(2, { week: 1, share: 0.5, games: 3 })?.dated).toBe(false); // near, but on three games
    expect(toGoAt(4, { week: 0, share: 0, games: 0 })).toBeUndefined();
  });
});

describe('V16: plainTrend', () => {
  // one game on day i, with an error no pattern explains (`err`) or none; in the measurement half unless `m` is false
  const g = (i: number, err: boolean, m = true): OpportunityRow =>
    ({ gameId: inHalf(`p${i}`, m), ply: 1, date: i * DAY, phase: 'middlegame', bad: err, available: ['missed_fork'], missed: [] });
  // before: 40 games, an error in every other one (the last 30: 15); 10 selection-half games, all with one, count nowhere
  const before = [...Array.from({ length: 40 }, (_, i) => g(i, i % 2 === 0)), ...Array.from({ length: 10 }, (_, i) => g(40 + i, true, false))];
  const START = 100 * DAY;
  it('counts per game against the measurement half before training, and judges the first 20 games since once', () => {
    // since: 25 games from day 110, errors in the first two, the first with two of them; a game inside the settling
    // week counts nowhere, and a missed fork is a pattern, not a plain error
    const since = Array.from({ length: 25 }, (_, i) => g(110 + i, i < 2));
    const twice = { ...since[0], ply: 2 }, fork = { ...g(140, true), missed: ['missed_fork'] } as OpportunityRow;
    const r = plainTrend([...before, ...since, twice, fork, g(100 + SETTLE_DAYS - 1, true)], START);
    // a clear drop at the look on the first 20 games: holding until 30 games since
    expect(r).toEqual({ before: { missed: 15, available: 30 }, since: { missed: 2, available: 26 }, trend: 'holding' });
    // still clear at 30 and on all 35 since: fewer
    const kept = Array.from({ length: 35 }, (_, i) => g(110 + i, i < 2));
    expect(plainTrend([...before, ...kept], START).trend).toBe('fewer');
    // reversed: the next games all have one; holding at 25, then no clear change at 30 (12 of 30) and on all 40 (22)
    const reversed = Array.from({ length: 40 }, (_, i) => g(110 + i, i < 2 || i >= 20));
    expect(plainTrend([...before, ...reversed.slice(0, 25)], START).trend).toBe('holding');
    expect(plainTrend([...before, ...reversed], START)).toMatchObject({ since: { missed: 22, available: 40 }, trend: 'same' });
    expect(plainTrend([...before, ...since.slice(0, 19)], START).trend).toBe('measuring');
    expect(plainTrend([...before, ...since], 15 * DAY).trend).toBe('nobase'); // 15 games before day 15
    expect(plainTrend([...before, ...Array.from({ length: 20 }, (_, i) => g(110 + i, i < 12))], START).trend).toBe('same'); // 50% to 60%
    expect(plainTrend([...before, ...Array.from({ length: 20 }, (_, i) => g(110 + i, i < 17))], START).trend).toBe('more'); // to 85%
  });
});
