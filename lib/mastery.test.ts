import { expect, it } from 'vitest';
import { firstImport, ledger, overallRating, verdict } from './mastery';
import { measured } from './rates';
import { CONFIRM_GAMES, MIN_GAMES, provenDrop, RECENT_GAMES, SETTLE_DAYS } from './skills';
import type { Tag } from './analysis/tags';
import type { AttemptRow, OpportunityRow } from './types';

const DAY = 864e5;
// training began on day 100 (the first import); games from day 100 + SETTLE_DAYS on are the new ones
const START = 100 * DAY, NEW = START + SETTLE_DAYS * DAY;
// an id in the measurement half (`m`), else the selection half (lib/rates.ts measured)
const inHalf = (id: string, m = true) => { let s = id; for (let k = 0; measured(s) !== m; k++) s = `${id}~${k}`; return s; };
// n games a day apart from `from`, each one chance at the fork, missed in the first `missed` of them; in the
// measurement half unless `m` is false, so every game before training is in the baseline
const games = (n: number, missed: number, from: number, m = true): OpportunityRow[] =>
  Array.from({ length: n }, (_, i) => ({ gameId: inHalf(`g${from + i * DAY}`, m), ply: 1, date: from + i * DAY, phase: 'middlegame', bad: i < missed,
    available: ['missed_fork'], missed: i < missed ? ['missed_fork'] : [] }) as OpportunityRow);
const forks = (n: number, solved: boolean, rating: number, at = 0, mode: AttemptRow['mode'] = 'theme'): AttemptRow[] =>
  Array.from({ length: n }, (_, i) => ({ puzzleId: `p${i}`, mode, solved, timeMs: 1, at: at + i, puzzleRating: rating, themes: ['fork'], ratingBefore: 1500 }));
const planned: Partial<Record<Tag, number>> = { missed_fork: START }; // the plan targeted the fork from the start
const row = (a: AttemptRow[], o: OpportunityRow[], overall = 1500, p = planned) => ledger(a, o, overall, START, p).find((r) => r.tag === 'missed_fork');
// the games you came in with: the first 20 of 40 missed; the baseline is the last 30 of them, 10 missed (33%)
const before = games(40, 20, 0);

it('lists only patterns trained on purpose: targeted or theme puzzles, or the plan', () => {
  expect(ledger([], before, 1500, START)).toEqual([]); // measured in games, never trained
  expect(ledger(forks(1, true, 1500, 0, 'rated'), before, 1500, START)).toEqual([]); // a rated puzzle that carries the theme
  expect(row(forks(1, true, 1500), before, 1500, {})).toMatchObject({ work: 1 });
  expect(row(forks(1, true, 1500, 0, 'targeted'), before, 1500, {})).toMatchObject({ work: 1 });
  expect(row([], before)).toMatchObject({ work: 0, start: START }); // planned, no work yet
});

it('5% before and 15% since is never fixed, nor better', () => {
  const r = row([], [...games(40, 2, 0), ...games(40, 6, NEW)])!;
  expect(r.judgement).not.toBe('fixed');
  expect(r.judgement).not.toBe('better');
  expect(r.judgement).toBe('worse'); // the last 30 from before: 0 missed; then 15%, a rise clear at 90%
  // at or above the rate before, however low, is no change
  expect(row([], [...games(20, 3, 0), ...games(40, 6, NEW)])?.judgement).toBe('same'); // 15% to 15%: measured, no clear change
  expect(row([], [...games(20, 3, 0), ...games(19, 3, NEW)])?.judgement).toBe('measuring'); // one game short of measured
});

it('pace: games with a chance at the pattern per week over the last 26 weeks, or since the first game, only given a now', () => {
  const o = [...before, ...games(16, 0, NEW)]; // a game a day from NEW
  expect(row([], o)?.pace).toBeUndefined();
  const now = NEW + 15 * DAY; // the first game, on day 0, is under 26 weeks back: the pace runs from it
  const r = ledger([], o, 1500, START, planned, {}, now).find((x) => x.tag === 'missed_fork')!;
  expect(r.pace).toEqual({ week: 56 / (now / (7 * DAY)), share: 1, games: 56 });
});

it('one game supplying five chances counts once', () => {
  const five = (date: number, missed: number): OpportunityRow[] => Array.from({ length: 5 }, (_, ply) =>
    ({ gameId: `x${date}`, ply, date, phase: 'opening', bad: ply < missed, available: ['missed_fork'], missed: ply < missed ? ['missed_fork'] : [] }));
  const r = row([], [...before, ...five(NEW, 1), ...five(NEW + DAY, 0)])!;
  expect(r.since).toEqual({ missed: 1, available: 2 });
});

it('measuring right after the first import, however good the trend in those games', () => {
  const imported = [...before, ...games(30, 3, 50 * DAY)]; // the 30 latest games miss 3, but came in with the import
  expect(row([], imported)).toMatchObject({ judgement: 'measuring', since: { available: 0 } });
  // the first week after the training began counts in neither side
  expect(row([], [...before, ...games(SETTLE_DAYS, 0, START)])).toMatchObject({ since: { available: 0 } });
});

it('fixed needs a clear drop at 20 games that still holds at 30; early from 10 games since', () => {
  expect(row([], [...before, ...games(20, 2, NEW)])?.judgement).toBe('holding'); // 33% to 10%: clear at the look, not confirmed
  expect(row([], [...before, ...games(30, 2, NEW)])?.judgement).toBe('fixed'); // and still clear at 30
  expect(row([], [...before, ...games(19, 0, NEW)])?.judgement).toBe('better'); // clear, but one game short of the look: early
  expect(row([], [...before, ...games(10, 0, NEW)])?.judgement).toBe('better');
  expect(row([], [...before, ...games(9, 0, NEW)])?.judgement).toBe('measuring');
  // 33% to 23%: lower, not clear. Past 20 games that is no clear change, never "better" for good
  expect(row([], [...before, ...games(30, 7, NEW)])?.judgement).toBe('same');
  expect(row([], [...before, ...games(60, 14, NEW)])?.judgement).toBe('same');
});

it('a low rate alone proves nothing: 18% to 15% over 20 games is not fixed', () => {
  const r = row([], [...games(22, 4, 0), ...games(20, 3, NEW)])!;
  expect(r.before).toEqual({ missed: 4, available: 22 });
  expect(r.judgement).toBe('same'); // lower, but a one-sided test is nowhere near 90%
  expect(row([], [...games(19, 4, 0), ...games(30, 0, NEW)])?.judgement).toBe('nobase'); // 19 games from before: no baseline
});

it('the baseline is the last 30 games with a chance before training: older games from a weaker period are left out', () => {
  // 30 old games all missed, then 30 at 20%; since: 20%. Every game before would make it 60% to 20%, fixed.
  const o = [...games(30, 30, 0), ...games(30, 6, 40 * DAY), ...games(20, 4, NEW)];
  expect(row([], o)).toMatchObject({ before: { missed: 6, available: 30 }, judgement: 'same' });
  // games without a chance at the pattern don't use up the window
  const other = games(30, 0, 70 * DAY).map((x) => ({ ...x, gameId: `p${x.gameId}`, available: ['missed_pin'], missed: [] }) as OpportunityRow);
  expect(row([], [...o, ...other])?.before).toEqual({ missed: 6, available: 30 });
});

it('fixed needs the drop to beat the untrained patterns over the same windows', () => {
  const pin = (o: OpportunityRow[]) => o.map((x) => ({ ...x, gameId: inHalf(`p${x.gameId}`), available: ['missed_pin'], missed: x.missed.length ? ['missed_pin'] : [] }) as OpportunityRow);
  const fork = [...before, ...games(30, 2, NEW)]; // 33% to 7%: fixed on its own
  expect(row([], fork)?.judgement).toBe('fixed');
  expect(row([], [...fork, ...pin(fork)])?.judgement).toBe('same'); // the untrained pin fell as far: drift, not training
  expect(row([], [...fork, ...pin([...before, ...games(20, 6, NEW)])])?.judgement).toBe('fixed'); // the pin stayed at 30%
  // an untrained pattern that got worse doesn't make the trained one look better than its own test
  // (30% to 15%: z = 1.22, just short; credited with the pin's rise it would pass)
  expect(row([], [...games(30, 9, 0), ...games(20, 3, NEW), ...pin([...games(30, 3, 0), ...games(20, 10, NEW)])])?.judgement).toBe('same');
});

it('worse needs 20 games a side and a clear rise', () => {
  expect(row([], [...games(30, 6, 0), ...games(30, 15, NEW)])?.judgement).toBe('worse'); // 20% to 50%
  expect(row([], [...games(30, 6, 0), ...games(15, 10, NEW)])?.judgement).toBe('measuring'); // too few games since to say worse
});

it('games decide: a theme rating below the overall is a note on the row, never the verdict; it shows from 10 puzzles', () => {
  const good = [...before, ...games(30, 2, NEW)];
  expect(row(forks(12, false, 1500), good)).toMatchObject({ judgement: 'fixed', behind: true });
  expect(row(forks(12, true, 1500), good)).toMatchObject({ judgement: 'fixed' });
  expect(row(forks(12, true, 1500), good)?.behind).toBeUndefined();
  expect(row(forks(12, true, 1500), good)?.rating).toBeGreaterThan(1500);
  expect(row(forks(3, true, 1500), good)?.rating).toBeUndefined(); // still the overall rating it started from: a dash
});

it('training begins at the first targeted or theme puzzle, or the plan, never before the import', () => {
  const o = [...before, ...games(30, 2, NEW)];
  expect(row(forks(3, true, 1500, START + 30 * DAY), o, 1500, {})?.since.available).toBe(0); // those games came before its training
  expect(row(forks(3, true, 1500, START + 30 * DAY), o, 1500, planned)?.judgement).toBe('fixed'); // the plan targeted it earlier
  expect(row([], o, 1500, { missed_fork: START - 50 * DAY })?.start).toBe(START);
});

it('rows go fixed, holding, early, worse, no change, measuring, no baseline', () => {
  const as = (tag: string, o: OpportunityRow[]) => o.map((x) => ({ ...x, gameId: inHalf(`${tag}${x.gameId}`), available: [tag], missed: x.missed.length ? [tag] : [] }) as OpportunityRow);
  const skewers = forks(12, false, 1500).map((x) => ({ ...x, themes: ['skewer'] }));
  const o = [
    ...as('hung_piece', games(30, 12, NEW)),
    ...as('missed_mate', [...before, ...games(5, 0, NEW)]),
    ...as('missed_discovered', [...games(30, 6, 0), ...games(30, 15, NEW)]),
    ...as('missed_capture', [...before, ...games(30, 10, NEW)]),
    ...as('missed_skewer', [...before, ...games(20, 2, NEW)]),
    ...as('missed_pin', [...before, ...games(10, 0, NEW)]),
    ...before, ...games(30, 2, NEW),
  ];
  const all = { missed_fork: START, missed_pin: START, missed_discovered: START, missed_mate: START, hung_piece: START, missed_capture: START };
  expect(ledger(skewers, o, 1500, START, all).map((r) => [r.tag, r.judgement])).toEqual([
    ['missed_fork', 'fixed'], ['missed_skewer', 'holding'], ['missed_pin', 'better'], ['missed_discovered', 'worse'],
    ['missed_capture', 'same'], ['missed_mate', 'measuring'], ['hung_piece', 'nobase'],
  ]);
});

it('V1: a pattern picked for looking worst in the selection half is not credited when its measurement half was average', () => {
  // before training: the selection half misses the fork in 21 of 30 games (70%), the measurement half in 6 of 30 (20%,
  // as it really is) and earlier; since: 20% again. Against the last 30 games of both halves (all selection, 70%),
  // that would read as a clear drop.
  const meas = games(30, 6, 0), sel = games(30, 21, 30 * DAY, false);
  expect(row([], [...sel, ...meas, ...games(30, 6, NEW)])).toMatchObject({ before: { missed: 6, available: 30 }, judgement: 'same' });
  // the selection-half games never enter the baseline, however recent
  expect(row([], [...meas, ...games(10, 10, 60 * DAY, false), ...games(30, 6, NEW)])?.before).toEqual({ missed: 6, available: 30 });
});

it('V1: one look at 20 games since: the verdict does not move from game 20 to 29 except to confirm at 30', () => {
  const at = (since: OpportunityRow[]) => row([], [...before, ...since])!.judgement;
  // a clear drop in the first 20 (2 missed), then every game missed: holding through game 29, never re-judged
  const slipping = [...games(20, 2, NEW), ...games(10, 10, NEW + 20 * DAY)];
  for (let n = 20; n < 30; n++) expect(at(slipping.slice(0, n)), `game ${n}`).toBe('holding');
  expect(at(slipping)).toBe('same'); // not confirmed at 30: no clear change
  const holding = [...games(20, 2, NEW), ...games(10, 0, NEW + 20 * DAY)];
  for (let n = 20; n < 30; n++) expect(at(holding.slice(0, n)), `game ${n}`).toBe('holding');
  expect(at(holding)).toBe('fixed');
  // and once fixed, it goes back when later games stop showing it
  expect(at([...holding, ...games(30, 30, NEW + 30 * DAY)])).toBe('same');
  // no clear drop at the look (7 of 20): perfect games after it don't turn it into a drop before 30
  const late = [...games(20, 7, NEW), ...games(10, 0, NEW + 20 * DAY)];
  for (let n = 20; n < 30; n++) expect(at(late.slice(0, n)), `game ${n}`).toBe('same');
});

it('says a verdict: no clear change says lower or higher; a share link never reads as progress', () => {
  const b = { missed: 10, available: 30 };
  const r = (judgement: string, missed: number, available: number) => ({ judgement, before: b, since: { missed, available } });
  expect(verdict(r('same', 5, 20))).toEqual({ v: 'lower', vars: { n: 20, total: 20 } });
  expect(verdict(r('same', 9, 20))).toEqual({ v: 'higher', vars: { n: 20, total: 20 } });
  expect(verdict(r('same', 10, 30)).v).toBe('same');
  expect(verdict(r('holding', 2, 24))).toEqual({ v: 'holding', vars: { n: 24, total: 20, count: 6 } });
  expect(verdict(r('better', 1, 12)).v).toBe('better');
  // frozen, on a share link: early and unconfirmed read as still measuring
  expect(verdict(r('better', 1, 12), true)).toEqual({ v: 'measuring', vars: { n: 12, total: 20 } });
  expect(verdict(r('holding', 2, 24), true)).toEqual({ v: 'measuring', vars: { n: 24, total: 30 } });
  // links stored under older rules: 'rating' had its drop proven in games (games decide now); 'better' at 40 games
  expect(verdict(r('rating', 2, 30), true).v).toBe('fixed');
  expect(verdict(r('better', 8, 40), true).v).toBe('lower');
});

it('takes training start from the earliest import, and the overall rating from the latest rated attempt', () => {
  expect(firstImport([{ importedAt: 5 }, { importedAt: 2 }])).toBe(2);
  expect(firstImport([])).toBe(Infinity);
  expect(overallRating([])).toBe(1500);
  expect(overallRating([{ puzzleId: 'a', mode: 'rated', solved: true, timeMs: 1, at: 1, ratingAfter: 1600 }, { puzzleId: 'b', mode: 'rated', solved: true, timeMs: 1, at: 2, ratingAfter: 1620 }])).toBe(1620);
});

it('W9: the power the ledger copy states (profile.ledger.power): a drop of a third about 1 time in 4, no change rarely Fixed', () => {
  // the rule's Fixed, drift 0: RECENT_GAMES before, a drop at the look (MIN_GAMES) that still passes at CONFIRM_GAMES
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rate = (p: number, n: number) => ({ missed: Array.from({ length: n }, rnd).filter((x) => x < p).length, available: n });
  const fixed = (from: number, to: number, runs = 4000) => {
    let n = 0;
    for (let i = 0; i < runs; i++) {
      const before = rate(from, RECENT_GAMES), first = rate(to, MIN_GAMES), rest = rate(to, CONFIRM_GAMES - MIN_GAMES);
      const all = { missed: first.missed + rest.missed, available: CONFIRM_GAMES };
      if (provenDrop(before, first) && provenDrop(before, all)) n++;
    }
    return n / runs;
  };
  expect(fixed(0.3, 0.2)).toBeGreaterThan(0.2);
  expect(fixed(0.3, 0.2)).toBeLessThan(0.33);
  expect(fixed(0.3, 0.3)).toBeLessThan(0.1);
});
