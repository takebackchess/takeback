import { db } from '@/lib/db';
import type { Tag } from '@/lib/analysis/tags';
import { gameRates, leaks, selection, type Rate } from '@/lib/rates';
import { datedGames, look, MIN_GAMES, pace, provenDrop, RECENT_GAMES, toGoAt, windows } from '@/lib/skills';
import type { OpportunityRow } from '@/lib/types';

// A training season: your next SEASON_NEED games with each of your two worst patterns, picked from your last
// RECENT_GAMES games of the selection half (lib/rates.ts selection). Counted in games, not weeks, because the verdict
// needs games: a player with a few games a month would end a fixed six weeks with too few to judge. Each pattern's
// baseline is its last RECENT_GAMES games with a chance before the season starts, from the measurement half only, so
// the bad luck that picked it isn't in it; the result is its first SEASON_NEED games during the season, judged once by
// the ledger's test (lib/skills.ts provenDrop, against the other patterns' drift over the same weeks): one look, so
// games after them change nothing. The badge records that, nothing else. A season whose
// patterns rarely come up still ends, unfinished, SEASON_CAP_WEEKS after it began.
export const SEASON_NEED = MIN_GAMES; // games with a chance at each pattern during the season: what the test needs
export const SEASON_CAP_WEEKS = 26;
export const SEASON_TAGS = 2;
export const SEASON_GAMES = 20; // analysed games before a season is offered
export const SEASON_LEAK_GAMES = 10; // games with a chance at a pattern before a season is offered on it
const WEEK = 7 * 24 * 3600 * 1000;

// a season stored before results were counted per game also has a per-move `baseline`; it is no longer read. `end`:
// the cap (start + SEASON_CAP_WEEKS), or once closed, when it closed. One from when seasons ran six weeks has an
// earlier end: loadSeasons moves it out to the cap.
// split: picked on the selection half with a measurement-half baseline (lib/rates.ts measured). A season started
// before the split (no flag) keeps the baseline it was offered with, all games, so it isn't closed unjudged midway.
export type Season = { start: number; end: number; tags: Tag[]; split?: true };
export type SeasonResult = { tag: Tag; before: Rate; after: Rate; improved?: boolean /* undefined: too few games on a side to say */ };
// unjudged: no pattern had MIN_GAMES earlier games with a chance, so it closed without a badge (a season offered
// before proposeSeason checked that). A season closed before results were counted per game still carries `baseline`.
export type DoneSeason = Season & { results: SeasonResult[]; games: number; unjudged?: true };

export const gamesIn = (opps: OpportunityRow[]) => new Set(opps.map((o) => o.gameId)).size;

/** The last `n` games' opportunities before `t`. */
function lastGames(opps: OpportunityRow[], t: number, n: number) {
  const dates = new Map<string, number>();
  for (const o of opps) if (o.date < t) dates.set(o.gameId, Math.max(dates.get(o.gameId) ?? -Infinity, o.date));
  const keep = new Set([...dates].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id));
  return opps.filter((o) => keep.has(o.gameId));
}

/**
 * The leaks a season could be on: the worst of the last RECENT_GAMES games of the selection half, per game, each with
 * a chance in SEASON_LEAK_GAMES of them and a baseline seasonResults can judge (MIN_GAMES earlier games with a chance
 * in the measurement half); none under SEASON_GAMES analysed games: there isn't enough to go on.
 */
export function seasonCandidates(opps: OpportunityRow[], now: number): Tag[] {
  if (gamesIn(lastGames(opps, now, SEASON_GAMES)) < SEASON_GAMES) return [];
  const last = lastGames(selection(opps), now, RECENT_GAMES), games = datedGames(opps);
  return leaks(gameRates(last), SEASON_LEAK_GAMES).filter((t) => windows(games, t, now, now).earlier.available >= MIN_GAMES);
}

/** V15: whether `tag` comes up in SEASON_NEED games before the cap at your pace (lib/skills.ts pace): a season that
 *  can't would end at the cap without a verdict on it. */
export const reachable = (games: OpportunityRow[], tag: Tag, now: number) => pace(games, tag, now).week * SEASON_CAP_WEEKS >= SEASON_NEED;

/** The worst SEASON_TAGS candidates (seasonCandidates) your pace can reach (reachable); null without one. */
export function proposeSeason(opps: OpportunityRow[], now: number): Season | null {
  const games = datedGames(opps), tags = seasonCandidates(opps, now).filter((t) => reachable(games, t, now)).slice(0, SEASON_TAGS);
  return tags.length ? { start: now, end: now + SEASON_CAP_WEEKS * WEEK, tags, split: true } : null;
}

/**
 * The season so far: each pattern's baseline against its first SEASON_NEED games since it started (`after`), judged
 * like the ledger. The control leaves out the season's patterns and the others being trained (`trained`,
 * lib/skills.ts trainingStarts).
 */
export function seasonResults(s: Season, opps: OpportunityRow[], trained: Iterable<Tag> = []): { results: SeasonResult[]; games: number } {
  const games = datedGames(opps), out = new Set([...s.tags, ...trained]);
  const results = s.tags.map((tag) => {
    const before = windows(games, tag, s.start, s.start, s.end, !!s.split).earlier;
    const { rate: after, control: drift } = look(games, tag, out, s.start, SEASON_NEED, s.start, s.end, !!s.split);
    const improved = before.available < MIN_GAMES || after.available < SEASON_NEED ? undefined : provenDrop(before, after, drift);
    return { tag, before, after, improved };
  });
  return { results, games: gamesIn(opps.filter((o) => o.date >= s.start && o.date < s.end)) };
}

// the patterns a season can judge: those with a baseline
const judged = (results: SeasonResult[]) => results.filter((r) => r.before.available >= MIN_GAMES);

/** How far the season is: games with a chance at its slowest judged pattern, up to SEASON_NEED (0 without one). */
export const seasonCount = (results: SeasonResult[]) => {
  const j = judged(results);
  return j.length ? Math.min(SEASON_NEED, ...j.map((r) => r.after.available)) : 0;
};

/** What a pattern's result says: its verdict (improved, flat), no baseline (nobase), or short: under SEASON_NEED games,
 *  so no verdict yet, or once the season ended, none. */
export const outcome = (r: SeasonResult) =>
  r.improved !== undefined ? (r.improved ? 'improved' : 'flat') : r.before.available < MIN_GAMES ? 'nobase' : 'short';

/** Done: every pattern it can judge has SEASON_NEED games in it (and there is one). */
const finished = (results: SeasonResult[]) => judged(results).length > 0 && seasonCount(results) >= SEASON_NEED;

/** When a running season will likely be done: `at`, a date; `mine`, about that many of your games, where a date would
 *  be far off or rest on few games (lib/skills.ts toGoAt); `cap`, not before its cap at your pace, so it ends there
 *  without a verdict on its slowest pattern. */
export type Finish = { at: number } | { mine: number } | { cap: true };

/**
 * When the season will likely be done at your pace (lib/skills.ts pace): the slowest judged pattern's games to go at
 * its games a week. undefined: one of them didn't come up in the pace's weeks, or none can be judged (an unjudged
 * season not closed yet), so no estimate.
 */
export function seasonFinish(s: Season, results: SeasonResult[], opps: OpportunityRow[], now: number): Finish | undefined {
  const games = datedGames(opps), j = judged(results);
  if (!j.length) return undefined;
  let weeks = 0, mine = 0, dated = true;
  for (const r of j) {
    if (r.after.available >= SEASON_NEED) continue;
    const to = toGoAt(SEASON_NEED - r.after.available, pace(games, r.tag, now));
    if (!to) return undefined;
    weeks = Math.max(weeks, to.weeks);
    mine = Math.max(mine, to.mine);
    dated &&= to.dated;
  }
  return now + weeks * WEEK > s.end ? { cap: true } : dated ? { at: now + weeks * WEEK } : { mine };
}

export const isSeason = (v: unknown): v is Season => !!v && typeof v === 'object' && typeof (v as Season).start === 'number'
  && typeof (v as Season).end === 'number' && Array.isArray((v as Season).tags);

/**
 * The current season and the finished ones. A season is closed here, with its result frozen, once each pattern it can
 * judge has SEASON_NEED games in it, or at its cap; so is one none of whose patterns has a baseline (offered under an
 * older rule): it can never be judged, so it ends now, unjudged. A running six-week season keeps its start and runs
 * on to the same rule.
 */
export async function loadSeasons(opps: OpportunityRow[], now = Date.now(), trained: Iterable<Tag> = []): Promise<{ current: Season | null; history: DoneSeason[] }> {
  // read, close and write in one transaction, so two tabs (or a double effect) can't close a season twice
  return db.transaction('rw', db.settings, async () => {
    const cur = (await db.settings.get('season'))?.value;
    const raw = (await db.settings.get('seasonHistory'))?.value;
    let history = Array.isArray(raw) ? (raw as DoneSeason[]).filter(isSeason) : [];
    let current = isSeason(cur) ? cur : null;
    if (current && current.end < current.start + SEASON_CAP_WEEKS * WEEK) {
      current = { ...current, end: current.start + SEASON_CAP_WEEKS * WEEK };
      await db.settings.put({ key: 'season', value: current });
    }
    const res = current && seasonResults(current, opps, trained);
    // a read with too few games (a database still filling) is no reason to end a season for good
    const unjudged = !!res && gamesIn(opps) >= SEASON_GAMES && res.results.every((r) => r.before.available < MIN_GAMES);
    if (current && res && (now >= current.end || unjudged || finished(res.results))) {
      const ended: DoneSeason = { ...current, ...res, end: Math.min(now, current.end), ...(unjudged ? { unjudged: true as const } : {}) };
      if (!history.some((h) => h.start === ended.start)) history = [ended, ...history];
      await db.settings.put({ key: 'seasonHistory', value: history });
      await db.settings.put({ key: 'season', value: null }); // a tombstone: sync keeps this device's row, so a deleted one would come back
      current = null;
    }
    return { current, history };
  });
}

export const startSeason = (s: Season) => db.settings.put({ key: 'season', value: s });
/** Stops the season without a badge. */
export const stopSeason = () => db.settings.put({ key: 'season', value: null }); // a tombstone, see loadSeasons
