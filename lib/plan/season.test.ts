import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { measured } from '@/lib/rates';
import { loadSeasons, outcome, proposeSeason, SEASON_CAP_WEEKS, seasonCandidates, seasonCount, seasonFinish, seasonResults, startSeason } from './season';
import type { OpportunityRow } from '@/lib/types';

const DAY = 24 * 3600 * 1000;
// an id in the measurement half (`m`), else the selection half (lib/rates.ts measured)
const inHalf = (id: string, m: boolean) => { let s = id; for (let k = 0; measured(s) !== m; k++) s = `${id}~${k}`; return s; };
// one game per day from `from`, each with a fork, a pin and a hung-piece chance; misses as given per game index. Even
// games are in the selection half, which picks the season's patterns; odd ones in the measurement half, the baseline.
const games = (n: number, from: number, miss: (i: number) => string[]): OpportunityRow[] =>
  Array.from({ length: n }, (_, i) => ({ gameId: inHalf(`g${from}-${i}`, i % 2 === 1), ply: 1, date: from + i * DAY, phase: 'middlegame', bad: false,
    available: ['missed_fork', 'missed_pin', 'hung_piece'], missed: miss(i) }) as OpportunityRow);
const pair = (i: number) => Math.floor(i / 2); // the same for a selection game and the measurement game after it
const fork50 = (i: number) => (pair(i) % 2 ? ['missed_fork'] : []); // 50% in each half
const START = 70 * DAY; // after 60 games, 30 in each half

beforeEach(async () => { await db.settings.clear(); });

it('picks the two worst patterns of the selection half, baselined on the measurement half before', () => {
  const opps = games(60, 0, (i) => [...fork50(i), ...(pair(i) % 5 === 0 ? ['missed_pin'] : [])]);
  const s = proposeSeason(opps, START)!;
  expect(s.tags).toEqual(['missed_fork', 'missed_pin']);
  expect(seasonResults(s, opps).results[0].before).toEqual({ missed: 15, available: 30 });
  expect(proposeSeason(games(5, 0, () => ['missed_fork']), START)).toBeNull();
});

it('V1: picks on the selection half only; the measurement half, however bad, picks nothing', () => {
  // the pin is missed in every measurement-half game and never in the selection half: no leak, no season on it
  const opps = games(60, 0, (i) => [...fork50(i), ...(i % 2 ? ['missed_pin'] : [])]);
  expect(proposeSeason(opps, START)?.tags).toEqual(['missed_fork']);
  // the provisional positional tags are never a season, however often missed
  const trades = opps.map((o) => ({ ...o, available: [...o.available, 'wrong_trade'], missed: [...o.missed, 'wrong_trade'] }) as OpportunityRow);
  expect(proposeSeason(trades, START)?.tags).toEqual(['missed_fork']);
});

it('a season started before the split keeps its all-games baseline, so it is not closed unjudged midway', () => {
  const opps = games(30, 0, fork50); // 15 measurement-half games: too few for a split baseline
  const legacy = { start: START, end: START + SEASON_CAP_WEEKS * 7 * DAY, tags: ['missed_fork' as const] };
  expect(seasonResults(legacy, opps).results[0].before.available).toBe(30);
  expect(seasonResults({ ...legacy, split: true }, opps).results[0].before.available).toBe(15);
  expect(proposeSeason(games(60, 0, fork50), START)?.split).toBe(true);
});

it('waits for 20 analysed games and a pattern with a chance in 10 of the selection half, however many chances one game holds', () => {
  expect(proposeSeason(games(19, 0, () => ['missed_fork']), START)).toBeNull();
  // two games with 30 chances each at an opening pattern: plenty of chances, two games
  const busy = Array.from({ length: 60 }, (_, i) => ({ gameId: `b${i % 2}`, ply: i, date: 25 * DAY, phase: 'opening', bad: true,
    available: ['opening_error'], missed: ['opening_error'] }) as OpportunityRow);
  expect(proposeSeason([...games(20, 0, () => []), ...busy], START)).toBeNull();
  expect(proposeSeason(games(40, 0, (i) => (i < 2 ? ['missed_fork'] : [])), START)?.tags).toEqual(['missed_fork']);
});

it('scores the first 20 games with each pattern during the season, once, by the ledger test', () => {
  const base = games(60, 0, fork50); // 50%
  const s = proposeSeason(base, START)!;
  const during = games(20, START + DAY, (i) => (i === 0 ? ['missed_fork'] : []));
  const { results, games: n } = seasonResults(s, [...base, ...during, ...games(5, s.end, () => ['missed_fork'])]); // after its end
  expect(n).toBe(20);
  expect(results[0]).toMatchObject({ tag: 'missed_fork', before: { missed: 15, available: 30 }, after: { missed: 1, available: 20 }, improved: true });
  // one look: games with it after its first 20 change nothing, however they go
  const more = games(15, START + 30 * DAY, () => ['missed_fork']);
  expect(seasonResults(s, [...base, ...during, ...more]).results[0]).toMatchObject({ after: { missed: 1, available: 20 }, improved: true });
  // under 20 games in the season: too few to say, however good
  expect(seasonResults(s, [...base, ...during.slice(0, 12)]).results[0].improved).toBeUndefined();
  expect(seasonCount(seasonResults(s, [...base, ...during.slice(0, 12)]).results)).toBe(12);
});

it('improved needs the clear drop: 50% to 35% over 20 games is no clear change, though once it counted', () => {
  const base = games(60, 0, fork50);
  const s = proposeSeason(base, START)!;
  const during = games(20, START + DAY, (i) => (i < 7 ? ['missed_fork'] : [])); // z = 1.05
  expect(seasonResults(s, [...base, ...during]).results[0]).toMatchObject({ after: { missed: 7, available: 20 }, improved: false });
  // and a drop every other pattern made too is drift: the pin and the hung piece fell as far, untrained
  const drift = (miss: (i: number) => boolean) => (i: number) => (miss(i) ? ['missed_fork', 'missed_pin', 'hung_piece'] : []);
  const all = [...games(60, 0, drift((i) => pair(i) % 2 === 1)), ...games(20, START + DAY, drift((i) => i === 0))];
  const s2 = { ...s, tags: ['missed_fork' as const] };
  expect(seasonResults(s2, all).results[0]).toMatchObject({ after: { missed: 1, available: 20 }, improved: false });
});

it('closes a season at its cap into the history with its result', async () => {
  const opps = games(60, 0, fork50);
  const s = proposeSeason(opps, START)!;
  expect(s.end - s.start).toBe(SEASON_CAP_WEEKS * 7 * DAY);
  await startSeason(s);
  expect((await loadSeasons(opps, START + DAY)).current).toEqual(s);
  const after = await loadSeasons(opps, s.end + 1);
  expect(after.current).toBeNull();
  expect(after.history).toHaveLength(1);
  expect(after.history[0].tags).toEqual(s.tags);
  expect((await loadSeasons(opps, s.end + 2)).history).toHaveLength(1); // closed once
});

it('stopping leaves a tombstone, so a synced copy of the season can not bring it back', async () => {
  const { stopSeason } = await import('./season');
  const opps = games(60, 0, fork50);
  await startSeason(proposeSeason(opps, START)!);
  await stopSeason();
  expect((await db.settings.get('season'))?.value).toBeNull();
  expect((await loadSeasons(opps, START + DAY)).current).toBeNull();
});

it('offers only patterns with a baseline it can judge: 20 earlier games with a chance in the measurement half', () => {
  // 50 games: the fork came up (and was missed) in 28 of them, 14 in each half; the pin in all 50, missed in 10
  const opps = games(50, 0, (i) => [...(i < 28 ? ['missed_fork'] : []), ...(i < 10 ? ['missed_pin'] : [])])
    .map((o, i) => ({ ...o, available: [...(i < 28 ? ['missed_fork' as const] : []), 'missed_pin' as const] }));
  expect(proposeSeason(opps, START)?.tags).toEqual(['missed_pin']); // the fork, though worse, could never be judged
  const forkOnly = opps.map((o) => ({ ...o, available: o.available.filter((t) => t === 'missed_fork'), missed: o.missed.filter((t) => t === 'missed_fork') }));
  expect(proposeSeason(forkOnly, START)).toBeNull();
});

it('ends a running season none of whose patterns has a baseline, unjudged, without waiting six weeks', async () => {
  const opps = games(30, 0, fork50);
  // offered under the old rule: it starts before every game, so nothing earlier to measure against
  await startSeason({ start: -DAY, end: 41 * DAY, tags: ['missed_fork'] });
  const { current, history } = await loadSeasons(opps, 10 * DAY);
  expect(current).toBeNull();
  expect(history[0]).toMatchObject({ unjudged: true, end: 10 * DAY });
  expect(history[0].results[0].improved).toBeUndefined();
  // too few games read (a database still filling): it keeps running
  await db.settings.clear();
  await startSeason({ start: -DAY, end: 41 * DAY, tags: ['missed_fork'] });
  expect((await loadSeasons(opps.slice(0, 10), 10 * DAY)).current).not.toBeNull();
});

it('the control leaves out every pattern being trained, not only the season ones', () => {
  // the fork and the hung piece both fall from 50% to 5%; no pin in these games
  const both = (miss: (i: number) => boolean) => (i: number) => (miss(i) ? ['missed_fork', 'hung_piece'] : []);
  const opps = [...games(60, 0, both((i) => pair(i) % 2 === 1)), ...games(20, START + DAY, both((i) => i === 0))]
    .map((o) => ({ ...o, available: o.available.filter((t) => t !== 'missed_pin') }));
  const s = { start: START, end: START + 42 * DAY, tags: ['missed_fork' as const] };
  expect(seasonResults(s, opps).results[0].improved).toBe(false); // an untrained hung piece falling as far is drift
  expect(seasonResults(s, opps, ['hung_piece']).results[0].improved).toBe(true); // trained too: no control left
});

it('is counted in games: it ends once each pattern it can judge came up in 20 games during it, however long that took', async () => {
  const base = games(60, 0, (i) => (pair(i) % 2 ? ['missed_fork', 'missed_pin'] : [])); // both at 50%
  const s = proposeSeason(base, START)!;
  await startSeason(s);
  // a game every 5 days: the fork in each, the pin only in every other one
  const during = Array.from({ length: 30 }, (_, i) => ({ gameId: `d${i}`, ply: 1, date: START + DAY + i * 5 * DAY, phase: 'middlegame', bad: false,
    available: ['missed_fork', ...(i % 2 ? [] : ['missed_pin'])], missed: [] }) as OpportunityRow);
  const twenty = [...base, ...during.slice(0, 20)]; // fork 20, pin 10: not done, and well past six weeks
  expect((await loadSeasons(twenty, START + 101 * DAY)).current).not.toBeNull();
  expect(seasonCount(seasonResults(s, twenty).results)).toBe(10);
  // ten more with the pin, on days 180 to 189: the next look closes it, well before the cap
  const all = [...twenty, ...games(10, 180 * DAY, () => []).map((o) => ({ ...o, available: ['missed_pin' as const] }))];
  const done = await loadSeasons(all, 190 * DAY);
  expect(done.current).toBeNull();
  expect(done.history[0]).toMatchObject({ end: 190 * DAY, results: [{ tag: 'missed_fork', improved: true }, { tag: 'missed_pin', improved: true }] });
});

it('a six-week season still running keeps its start and runs on to the games, up to the cap', async () => {
  const opps = games(60, 0, fork50);
  const old = { start: START, end: START + 42 * DAY, tags: ['missed_fork' as const] }; // stored when seasons ran six weeks
  await startSeason(old);
  const { current, history } = await loadSeasons(opps, START + 50 * DAY); // past its six weeks, no games in it yet
  expect(history).toEqual([]);
  expect(current).toEqual({ ...old, end: old.start + SEASON_CAP_WEEKS * 7 * DAY });
  expect((await db.settings.get('season'))?.value).toEqual(current); // stored converted
  expect((await loadSeasons(opps, old.start + SEASON_CAP_WEEKS * 7 * DAY)).history).toHaveLength(1); // the cap closes it
});

it('estimates the finish at your pace: the slowest pattern: its games to go at its games a week', () => {
  const base = games(60, 0, () => []);
  const s = { start: START, end: START + SEASON_CAP_WEEKS * 7 * DAY, tags: ['missed_fork' as const] };
  // 8 games in the season, one every 7 days: a game a week over the last 8 weeks, 12 to go
  const during = Array.from({ length: 8 }, (_, i) => ({ gameId: `w${i}`, ply: 1, date: START + DAY + i * 7 * DAY, phase: 'middlegame', bad: false,
    available: ['missed_fork'], missed: [] }) as OpportunityRow);
  const now = START + DAY + 7 * 7 * DAY;
  const opps = [...base, ...during];
  // 68 games with it since the first, 120 days ago: 12 to go take about three weeks
  const at = seasonFinish(s, seasonResults(s, opps).results, opps, now);
  expect(at && 'at' in at && (at.at - now) / (7 * DAY)).toBeCloseTo(12 / (68 / (120 / 7)));
  // no game with it in the last 26 weeks: no estimate
  expect(seasonFinish(s, seasonResults(s, opps).results, opps, now + 60 * 7 * DAY)).toBeUndefined();
  // no pattern with a baseline (an unjudged season not closed yet): no estimate, not "done today"
  const early = { ...s, start: -DAY };
  expect(seasonResults(early, opps).results[0].before.available).toBe(0);
  expect(seasonFinish(early, seasonResults(early, opps).results, opps, now)).toBeUndefined();
});

it('V15: a far finish reads in your games, one past the cap as the cap, never a date at the cap', () => {
  const now = 400 * DAY, s = { start: now - 10 * DAY, end: now + 20 * 7 * DAY, tags: ['missed_fork' as const] };
  // a game a week for the last 26 weeks, the fork in every other one: half a game with it a week (the first game, a
  // year back, puts the pace over the whole 26 weeks)
  const opps = Array.from({ length: 27 }, (_, i) => ({ ...games(1, now - (i < 26 ? i * 7 : 365) * DAY, () => [])[0], gameId: `w${i}`,
    available: i % 2 ? ['hung_piece'] : ['missed_fork'] }) as OpportunityRow);
  const at = (after: number) => [{ tag: 'missed_fork' as const, before: { missed: 10, available: 30 }, after: { missed: 0, available: after } }];
  expect(seasonFinish(s, at(16), opps, now)).toEqual({ at: now + 8 * 7 * DAY }); // 4 to go: 8 weeks
  expect(seasonFinish(s, at(12), opps, now)).toEqual({ mine: 16 }); // 8 to go: 16 weeks, over three months: 16 of your games
  expect(seasonFinish(s, at(8), opps, now)).toEqual({ cap: true }); // 12 to go: 24 weeks, past its end in 20
});

it('V15: offers no season the pace cannot finish within the cap', () => {
  // the same games, one every 10 days: 18 in the last 26 weeks, too few to reach 20 with the fork before the cap
  const slow = games(60, 0, fork50).map((o, i) => ({ ...o, date: i * 10 * DAY }));
  expect(seasonCandidates(slow, 600 * DAY)).toEqual(['missed_fork']);
  expect(proposeSeason(slow, 600 * DAY)).toBeNull();
  // one every 7 days: 26 in the last 26 weeks, enough
  expect(proposeSeason(slow.map((o, i) => ({ ...o, date: i * 7 * DAY })), 420 * DAY)?.tags).toEqual(['missed_fork']);
});

it('V15: a season closed at the cap reads as ended: so many of 20 games, no verdict', async () => {
  const opps = games(60, 0, fork50);
  const s = proposeSeason(opps, START)!;
  await startSeason(s);
  const { history } = await loadSeasons([...opps, ...games(14, START + DAY, () => [])], s.end);
  expect(history[0].results[0]).toMatchObject({ after: { available: 14 }, improved: undefined });
  expect(outcome(history[0].results[0])).toBe('short');
  expect(outcome({ ...history[0].results[0], improved: true })).toBe('improved');
  expect(outcome({ ...history[0].results[0], before: { missed: 0, available: 5 } })).toBe('nobase');
});
